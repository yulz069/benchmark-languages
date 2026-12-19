# Native AOT: C# (.NET 11) vs. Go

Ein typischer Microservice – identisch in beiden Sprachen – als native, statisch gelinkte
Binary im minimalen Container. Hauptfrage: **Wie groß ist das Image und wie viel RAM braucht
der Dienst – im Leerlauf und unter Last?**

➡️ **Ergebnisse:** [`results/latest.md`](results/latest.md)

```sh
bun run bench aot-csharp-vs-go --runs 3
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

| Aufgabe        | C# (.NET 11)                                                                       | Go 1.27                       |
| -------------- | ---------------------------------------------------------------------------------- | ----------------------------- |
| HTTP / Routing | ASP.NET Core Minimal API (`CreateSlimBuilder`, Kestrel)                            | `net/http` + `go-chi/chi` v5  |
| JSON           | System.Text.Json (Source-Generator)                                                | `encoding/json`               |
| Postgres       | Npgsql 11 + Dapper + Dapper.AOT                                                    | `jackc/pgx` v5 (`pgxpool`)    |
| Validierung    | `Microsoft.Extensions.Validation` (DataAnnotations, source-generated)              | `go-playground/validator` v10 |
| Konfiguration  | `Microsoft.Extensions.Configuration` (Env)                                         | `caarlos0/env` v11            |
| Logging        | `Microsoft.Extensions.Logging` JSON-Console                                        | `log/slog` JSON-Handler       |
| Health         | `Microsoft.Extensions.Diagnostics.HealthChecks` + `AspNetCore.HealthChecks.NpgSql` | eigener Handler (`pool.Ping`) |
| Metriken       | OpenTelemetry (AspNetCore + Runtime) + Prometheus-Exporter                         | `prometheus/client_golang`    |

## Build & Image

|                | C#                                                                         | Go                                          |
| -------------- | -------------------------------------------------------------------------- | ------------------------------------------- |
| Build-Image    | `mcr.microsoft.com/dotnet/sdk:11.0-alpine-aot`                             | `golang:1.27-alpine`                        |
| Compiler-Flags | `PublishAot`, `InvariantGlobalization`, `StripSymbols`, Warnungen = Fehler | `CGO_ENABLED=0 -trimpath -ldflags="-s -w"`  |
| Runtime-Image  | `mcr.microsoft.com/dotnet/runtime-deps:11.0-alpine` (musl, libstdc++, CA)  | `gcr.io/distroless/static-debian12:nonroot` |
| User           | `$APP_UID` (non-root)                                                      | `nonroot`                                   |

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

- **Default-Einstellungen**: Beide Laufzeiten laufen ohne Tuning. .NET nutzt in Containern
  Server-GC mit DATAS (dynamische Heap-Anpassung), Go den Standard-GC (`GOGC=100`). Mit
  `DOTNET_gcServer=0`, `DOTNET_GCHeapHardLimit` bzw. `GOMEMLIMIT` lässt sich der RAM-Verbrauch
  jeweils deutlich verschieben – ein Ansatz für eine zusätzliche Variante.
- **Prepared Statements**: pgx cached Statements standardmäßig; Npgsql nur mit
  `Max Auto Prepare` im Connection-String. Beides ist das jeweilige Default-Verhalten.
- Lastgenerator, Postgres und App teilen sich den Host; die App ist auf 2 CPUs begrenzt,
  damit genug Rechenzeit für `oha` und Postgres bleibt. Absolute Requests/s sind daher
  hostabhängig – aussagekräftig ist der Vergleich der Varianten im selben Lauf.
- Antwortformate von Validierungsfehlern unterscheiden sich (ASP.NET `ProblemDetails` vs.
  eigenes JSON), Statuscodes und Daten sind identisch.
