# Native AOT: C# (.NET 11) vs. Go vs. Bun 1.5

Ein typischer Microservice – identisch in allen Varianten – als native Einzel-Binary
im minimalen Container. Hauptfrage: **Wie groß ist das Image und wie viel RAM braucht
der Dienst – im Leerlauf und unter Last?**

➡️ **Ergebnisse:** [`results/latest.md`](results/latest.md)

```sh
bun run bench aot-rest-api --runs 3
```

## Szenario

REST-API über einer Postgres-Tabelle `items` (10 000 Seed-Zeilen, [`db/init.sql`](db/init.sql)):

| Endpunkt                    | Verhalten                                                              |
| --------------------------- | ---------------------------------------------------------------------- |
| `GET /health`               | DB-Ping, `200 Healthy` / `503 Unhealthy` (Plaintext)                   |
| `GET /items/{id}`           | Einzelner Datensatz, `404` wenn unbekannt                              |
| `GET /items?limit=&offset=` | Liste (1–500), `400` bei ungültigen Parametern                         |
| `POST /items`               | Validierung → `400`, Insert → `201` + `Location`, doppelte SKU → `409` |
| `GET /metrics`              | Prometheus-Metriken (HTTP-Requests + Runtime)                          |

Konfiguration per Umgebungsvariablen, strukturiertes JSON-Logging (kein Log pro Request),
Connection-Pool mit max. 32 Verbindungen.

## Abhängigkeiten

Bewusst ein „üblicher“ Stack pro Ökosystem, keine Mikro-Optimierungen:

| Aufgabe        | C# (.NET 11)                                                                       | Go 1.27                       | Bun 1.5                               |
| -------------- | ---------------------------------------------------------------------------------- | ----------------------------- | ------------------------------------- |
| HTTP / Routing | ASP.NET Core Minimal API (`CreateSlimBuilder`, Kestrel)                            | `net/http` + `go-chi/chi` v5  | Hono 5 auf `Bun.serve`                |
| JSON           | System.Text.Json (Source-Generator)                                                | `encoding/json`               | eingebaut (JSC)                       |
| Postgres       | Npgsql 11 + Dapper + Dapper.AOT                                                    | `jackc/pgx` v5 (`pgxpool`)    | `Bun.sql` (eingebauter Client + Pool) |
| Validierung    | `Microsoft.Extensions.Validation` (DataAnnotations, source-generated)              | `go-playground/validator` v10 | zod 4                                 |
| Konfiguration  | `Microsoft.Extensions.Configuration` (Env)                                         | `caarlos0/env` v11            | `process.env` + zod                   |
| Logging        | `Microsoft.Extensions.Logging` JSON-Console                                        | `log/slog` JSON-Handler       | pino 10                               |
| Health         | `Microsoft.Extensions.Diagnostics.HealthChecks` + `AspNetCore.HealthChecks.NpgSql` | eigener Handler (`pool.Ping`) | eigener Handler (`SELECT 1`)          |
| Metriken       | OpenTelemetry (AspNetCore + Runtime) + Prometheus-Exporter                         | `prometheus/client_golang`    | `prom-client`                         |

## Build & Image

|               | C#                                                                                     | Go                                          | Bun                                                                                        |
| ------------- | -------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Build-Image   | `mcr.microsoft.com/dotnet/sdk:11.0-alpine-aot`                                         | `golang:1.27-alpine`                        | `oven/bun:1.5-alpine`                                                                      |
| Kompilierung  | Native AOT: `PublishAot`, `InvariantGlobalization`, `StripSymbols`, Warnungen = Fehler | `CGO_ENABLED=0 -trimpath -ldflags="-s -w"`  | `bun build --compile --aot --trim --minify --target=bun-linux-x64-musl` (+ `tsc --noEmit`) |
| Runtime-Image | `mcr.microsoft.com/dotnet/runtime-deps:11.0-alpine` (musl, libstdc++, CA)              | `gcr.io/distroless/static-debian12:nonroot` | `alpine:3` + `libstdc++`, `libgcc`                                                         |
| User          | `$APP_UID` (non-root)                                                                  | `nonroot`                                   | UID 65532 (non-root)                                                                       |

**Bun AOT + Trim (beide experimentell in Bun 1.5):** `--aot` kompiliert den JS/TS-Code zur
Build-Zeit zu Maschinencode, `--trim` entfernt Bun- und Node-APIs, die der Code nie aufruft.
Die Binary enthält weiterhin den Kern der Bun-Runtime (JavaScriptCore, GC, HTTP-Server,
Postgres-Client), daher bleibt sie größer als bei C# und Go.

| Bun-Build                                 | Binary | Image entpackt | RAM idle | RAM Peak | GET /items/{id} | POST (Validierung) |
| ----------------------------------------- | -----: | -------------: | -------: | -------: | --------------: | -----------------: |
| `--compile --minify --bytecode` (vorher)  | 151 MB |        157 MiB | 10,6 MiB | 33,7 MiB |    20 087 req/s |       36 335 req/s |
| `--compile --aot --trim --minify` (jetzt) |  68 MB |         77 MiB |  5,6 MiB | 27,6 MiB |    16 197 req/s |       28 876 req/s |

Kompromiss: AOT + Trim halbiert Image und Idle-RAM, kostet aber ~20 % Durchsatz – der JIT
optimiert anhand des Laufzeitprofils besser als der AOT-Compiler zur Build-Zeit.

Was `--trim` nicht entfernen kann, zeigt `bun build … --explain=trim`. Hier blockieren u. a.
pinos Transport-/Worker-Code (dynamisches `require`) und zods JIT-Pfad (`new Function`).
Testweise ohne pino bzw. mit `--disallow-code-generation-from-strings` sinkt die Binary aber
nur um ~0,6 MB. Der Rest ist der nicht trimmbare Runtime-Kern, daher bleiben die Bibliotheken drin.

**.NET 12:** Zum Zeitpunkt der Erstellung gibt es noch keine .NET-12-Images auf MCR.
Umstellen, sobald verfügbar: in [`benchmark.json`](benchmark.json) `DOTNET_VERSION` auf `12.0`
setzen und in [`apps/csharp/App.csproj`](apps/csharp/App.csproj) `TargetFramework` auf `net12.0`.
Eine weitere Variante (z. B. `csharp12`) lässt sich parallel ergänzen, um 11 und 12 zu vergleichen.

## Ablauf je Variante und Lauf

1. Frisches Postgres (`docker compose down -v` → `up --wait postgres`).
2. App-Container starten (Limits: **2 CPU, 512 MB**), Startzeit bis `/health` = 200.
3. 5 s warten, RAM idle (Median aus 10 Samples).
4. Warmup 10 s, dann Szenarien mit `oha` (64 parallele Verbindungen):
   - `GET /items/{id}` mit zufälliger ID (1–9999), 20 s
   - `GET /items?limit=50&offset=100`, 20 s
   - `POST /items` mit ungültigem Body → Validierung (`400`), 20 s – reiner JSON-/Validierungs-Pfad
   - `GET /health` (DB-Ping), 10 s
5. RAM während der Last alle 200 ms, danach erneut RAM nach 5 s Ruhe.

## Einordnung & Fairness

- **Default-Einstellungen**: Alle Laufzeiten laufen ohne Tuning. .NET nutzt in Containern
  Server-GC mit DATAS (dynamische Heap-Anpassung), Go den Standard-GC (`GOGC=100`), Bun den
  JavaScriptCore-GC. Mit `DOTNET_gcServer=0`, `DOTNET_GCHeapHardLimit`, `GOMEMLIMIT` bzw.
  `bun --smol` lässt sich der RAM-Verbrauch jeweils deutlich verschieben – ein Ansatz für
  zusätzliche Varianten.
- **Prepared Statements**: pgx und `Bun.sql` nutzen standardmäßig vorbereitete Statements;
  Npgsql nur mit `Max Auto Prepare` im Connection-String. Das ist jeweils das Default-Verhalten.
- **Bun nutzt einen Kern**: JavaScript läuft single-threaded; ohne Clustering (mehrere Prozesse
  mit `reusePort`) nutzt die Bun-App nur ~1 der 2 erlaubten CPU-Kerne. Das ist der übliche
  Default – Durchsatzwerte von Bun sind daher „pro Prozess“ zu lesen.
- **Bun-Mapping**: `Bun.sql` liefert `BIGINT` als String; die Bun-App wandelt `id` und
  `priceCents` in Zahlen um, damit die JSON-Ausgabe mit C# und Go übereinstimmt.
- Lastgenerator, Postgres und App teilen sich den Host; die App ist auf 2 CPUs begrenzt,
  damit genug Rechenzeit für `oha` und Postgres bleibt. Absolute Requests/s sind daher
  hostabhängig – aussagekräftig ist der Vergleich der Varianten im selben Lauf.
- Antwortformate von Validierungsfehlern unterscheiden sich (ASP.NET `ProblemDetails` vs.
  eigenes JSON in Go und Bun), Statuscodes und Daten sind identisch.
