# benchmark-languages

Sammlung reproduzierbarer Benchmarks, die Sprachen, Runtimes und Frameworks unter realistischen
Bedingungen vergleichen. Jeder Benchmark läuft vollständig in Docker; ein gemeinsamer Runner
(Bun + TypeScript) baut die Varianten, misst und schreibt Ergebnisse als JSON + Markdown.

## Benchmarks

| Benchmark                                  | Beschreibung                                                                               | Ergebnis                                            |
| ------------------------------------------ | ------------------------------------------------------------------------------------------ | --------------------------------------------------- |
| [`aot-rest-api`](benchmarks/aot-rest-api/) | Native AOT: C# (.NET 11) vs. Go vs. Bun 1.5 – REST-API + Postgres, Fokus Image-Größe & RAM | [latest](benchmarks/aot-rest-api/results/latest.md) |

## Voraussetzungen

- Docker (mit Compose v2 und BuildKit)
- [Bun](https://bun.sh) ≥ 1.4

```sh
bun install
bun run bench --list                       # verfügbare Benchmarks
bun run bench aot-rest-api             # Build (no-cache) + 1 Lauf
bun run bench aot-rest-api --runs 3    # Median über 3 Läufe
```

| Option                 | Bedeutung                                               |
| ---------------------- | ------------------------------------------------------- |
| `--runs N`             | N Läufe pro Variante (abwechselnd), Ergebnis = Median   |
| `--variants a,b`       | nur bestimmte Varianten                                 |
| `--skip-build`         | vorhandene Images nutzen (keine Build-Zeit)             |
| `--cached-build`       | mit Docker-Cache bauen (Build-Zeit wird nicht gewertet) |
| `--duration-scale 0.2` | Lastdauer skalieren (Schnelltest)                       |
| `--no-save`            | Ergebnis nur ausgeben                                   |

Hinter einem Proxy/Firmen-CA: `HTTPS_PROXY` wird automatisch an den Build durchgereicht
(`--network host`), ein zusätzliches CA-Bundle per `BENCH_EXTRA_CA=/pfad/ca.crt` als BuildKit-Secret.

## Entwicklung

```sh
bun run fmt     # Biome-Formatter
bun run check   # TypeScript-Typecheck + Biome-Lint
```

## Struktur & Konventionen

```
runner/                     generischer Runner (keine benchmark-spezifische Logik)
  cli.ts                    CLI, Ablaufsteuerung
  manifest.ts               Schema von benchmark.json
  docker.ts                 Build, Compose, Docker-Engine-API (Stats-Sampling)
  measure.ts                Startzeit, RAM idle/Last, Lasttest (oha)
  report.ts                 Aggregation (Median) + Markdown
benchmarks/<id>/
  benchmark.json            Varianten, Limits, Lastszenarien
  compose.yml               Infrastruktur (z. B. DB) + ein Service pro Variante
  apps/<variante>/          Quellcode + Dockerfile je Variante
  results/                  <timestamp>.json, <timestamp>.md, latest.md
  README.md                 Szenario, Abhängigkeiten, Methodik, Interpretation
```

**Neuen Benchmark anlegen:** Ordner unter `benchmarks/` mit `benchmark.json`, `compose.yml` und
`apps/<variante>/Dockerfile`. Regeln:

1. Compose-Service-Name = `variants[].name`, `image:` = `variants[].image`.
2. Apps hören auf `app.port` und bieten `app.healthPath` (für die Startzeit-Messung).
3. Infrastruktur-Services in `infra` brauchen einen Healthcheck; sie werden pro Lauf frisch gestartet.
4. App-Services nutzen `cpus: ${APP_CPUS}` / `mem_limit: ${APP_MEMORY}` (setzt der Runner aus `limits`).
5. Alle Varianten implementieren fachlich exakt dasselbe (gleiche Statuscodes, gleiche Daten).

## Was gemessen wird

| Metrik               | Methode                                                                                                                                                                                                                             |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Image-Größe entpackt | Summe der Layer-Größen (`/images/<name>/history`)                                                                                                                                                                                   |
| Image-Größe gzip     | `docker save \| gzip` (≈ Download-Größe aus der Registry)                                                                                                                                                                           |
| Build-Zeit           | `docker build --no-cache` (Basis-Images bereits lokal)                                                                                                                                                                              |
| Startzeit            | Container `StartedAt` → erste `200` auf dem Health-Endpunkt (5-ms-Polling). Enthält einen festen Docker-Anteil für Netz/Port-Setup (~120 ms auf dem Referenz-Host), der für alle Varianten gleich ist – relevant ist die Differenz. |
| RAM                  | Docker-Engine-API, `usage − inactive_file` (= Wert von `docker stats`)                                                                                                                                                              |
| RAM idle / nach Last | Median aus mehreren Samples nach Wartezeit                                                                                                                                                                                          |
| RAM unter Last       | Peak/Ø aus Samples alle 200 ms während der Szenarien                                                                                                                                                                                |
| Durchsatz/Latenz     | [oha](https://github.com/hatoo/oha) im selben Docker-Netz, feste Dauer + Concurrency                                                                                                                                                |
| CPU                  | kumulierte CPU-Zeit des Containers / Wandzeit (= genutzte Kerne)                                                                                                                                                                    |
