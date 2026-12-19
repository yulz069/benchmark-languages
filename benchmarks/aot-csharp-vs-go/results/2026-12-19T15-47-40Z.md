# Native AOT: C# (.NET 11) vs. Go – REST-API + Postgres

Ergebnis vom 2026-12-19T15:47:40Z – Median über 3 Läufe. **Fett** = bester Wert, (×n) = Faktor zum besten.

## Umgebung

| | |
|---|---|
| CPU | Intel(R) Xeon(R) Processor @ 2.30GHz (4 Kerne) |
| RAM Host | 15.7 GiB |
| Kernel | 6.18.44-fc-v3140 |
| Docker | 29.9.3 |
| Limits App-Container | 2 CPU, 512m |

## Übersicht

| Metrik | C# .NET 11 AOT | Go 1.27 |
|---|---:|---:|
| Image-Größe (entpackt) | 56.6 MiB (×2.00) | **28.3 MiB** |
| Image-Größe (gzip, ≈ Pull) | 17.4 MiB (×2.60) | **6.7 MiB** |
| RAM idle | 18.2 MiB (×5.32) | **3.4 MiB** |
| RAM Peak unter Last | 62.1 MiB (×2.95) | **21.1 MiB** |
| RAM nach Last | 30.1 MiB (×1.70) | **17.7 MiB** |
| Startzeit (Start → /health 200) | 208 ms (×1.52) | **137 ms** |
| Build-Zeit (no-cache) | 62.6 s (×2.80) | **22.3 s** |

## Last-Szenarien

### GET /items/{id} (zufällig)

| Metrik | C# .NET 11 AOT | Go 1.27 |
|---|---:|---:|
| Requests/s | 11.367 (×1.69) | **19.200** |
| Latenz p50 | 5.12 ms (×1.79) | **2.86 ms** |
| Latenz p99 | 14 ms (×1.36) | **9.98 ms** |
| RAM Peak | 42.5 MiB (×2.38) | **17.8 MiB** |
| RAM Ø | 42.2 MiB (×2.42) | **17.4 MiB** |
| CPU-Kerne Ø | 1.32 | 1.33 |
| Erwartete Antworten | **100.0 %** | **100.0 %** |

### GET /items?limit=50 (Liste)

| Metrik | C# .NET 11 AOT | Go 1.27 |
|---|---:|---:|
| Requests/s | **7.310** | 6.924 (×1.06) |
| Latenz p50 | **8.11 ms** | 8.62 ms (×1.06) |
| Latenz p99 | **19 ms** | 21 ms (×1.07) |
| RAM Peak | 62.1 MiB (×2.95) | **21.1 MiB** |
| RAM Ø | 41.0 MiB (×2.07) | **19.8 MiB** |
| CPU-Kerne Ø | 1.45 | 1.45 |
| Erwartete Antworten | **100.0 %** | **100.0 %** |

### POST /items (Validierungsfehler → 400)

| Metrik | C# .NET 11 AOT | Go 1.27 |
|---|---:|---:|
| Requests/s | **47.178** | 42.235 (×1.12) |
| Latenz p50 | 1.11 ms (×1.07) | **1.05 ms** |
| Latenz p99 | **5.36 ms** | 8.01 ms (×1.49) |
| RAM Peak | 41.8 MiB (×2.16) | **19.3 MiB** |
| RAM Ø | 28.5 MiB (×1.77) | **16.1 MiB** |
| CPU-Kerne Ø | 1.87 | 1.80 |
| Erwartete Antworten | **100.0 %** | **100.0 %** |

### GET /health (DB-Ping)

| Metrik | C# .NET 11 AOT | Go 1.27 |
|---|---:|---:|
| Requests/s | 17.377 (×1.67) | **29.059** |
| Latenz p50 | 3.39 ms (×1.82) | **1.86 ms** |
| Latenz p99 | 8.97 ms (×1.14) | **7.84 ms** |
| RAM Peak | 39.3 MiB (×2.14) | **18.4 MiB** |
| RAM Ø | 30.4 MiB (×1.67) | **18.2 MiB** |
| CPU-Kerne Ø | 1.52 | 1.50 |
| Erwartete Antworten | **100.0 %** | **100.0 %** |

