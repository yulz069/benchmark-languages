# Native AOT: C# (.NET 11) vs. Go vs. Bun – REST-API + Postgres

Ergebnis vom 2026-12-19T17:14:53Z – Median über 3 Läufe. **Fett** = bester Wert, (×n) = Faktor zum besten.

## Umgebung

| | |
|---|---|
| CPU | Intel(R) Xeon(R) Processor @ 2.30GHz (4 Kerne) |
| RAM Host | 15.7 GiB |
| Kernel | 6.18.44-fc-v3140 |
| Docker | 29.9.3 |
| Limits App-Container | 2 CPU, 512m |

## Übersicht

| Metrik | C# .NET 11 AOT | Go 1.27 | Bun 1.5 (AOT + trim) |
|---|---:|---:|---:|
| Image-Größe (entpackt) | 39.2 MiB (×1.82) | **21.6 MiB** | 77.3 MiB (×3.58) |
| Image-Größe (gzip, ≈ Pull) | 17.4 MiB (×2.60) | **6.7 MiB** | 33.7 MiB (×5.04) |
| RAM idle | 18.4 MiB (×5.39) | **3.4 MiB** | 5.6 MiB (×1.64) |
| RAM Peak unter Last | 62.2 MiB (×2.97) | **20.9 MiB** | 27.6 MiB (×1.32) |
| RAM nach Last | 26.8 MiB (×3.92) | 17.7 MiB (×2.58) | **6.9 MiB** |
| Startzeit (Start → /health 200) | 239 ms (×1.91) | **125 ms** | 154 ms (×1.23) |
| Build-Zeit (no-cache) | 63.6 s (×8.66) | 23.3 s (×3.17) | **7.3 s** |

## Last-Szenarien

### GET /items/{id} (zufällig)

| Metrik | C# .NET 11 AOT | Go 1.27 | Bun 1.5 (AOT + trim) |
|---|---:|---:|---:|
| Requests/s | 11.611 (×1.80) | **20.869** | 16.197 (×1.29) |
| Latenz p50 | 5.09 ms (×1.90) | **2.68 ms** | 3.26 ms (×1.22) |
| Latenz p99 | 12 ms (×1.39) | **8.66 ms** | 8.99 ms (×1.04) |
| RAM Peak | 42.6 MiB (×2.46) | 17.9 MiB (×1.04) | **17.3 MiB** |
| RAM Ø | 42.3 MiB (×2.59) | 17.2 MiB (×1.06) | **16.3 MiB** |
| CPU-Kerne Ø | 1.37 | 1.32 | 0.96 |
| Erwartete Antworten | **100.0 %** | **100.0 %** | **100.0 %** |

### GET /items?limit=50 (Liste)

| Metrik | C# .NET 11 AOT | Go 1.27 | Bun 1.5 (AOT + trim) |
|---|---:|---:|---:|
| Requests/s | **7.961** | 7.627 (×1.04) | 5.792 (×1.37) |
| Latenz p50 | **7.64 ms** | 7.87 ms (×1.03) | 11 ms (×1.38) |
| Latenz p99 | **16 ms** | 19 ms (×1.19) | 22 ms (×1.36) |
| RAM Peak | 62.2 MiB (×2.97) | **20.9 MiB** | 27.6 MiB (×1.32) |
| RAM Ø | 38.4 MiB (×1.94) | **19.8 MiB** | 26.5 MiB (×1.34) |
| CPU-Kerne Ø | 1.49 | 1.49 | 0.93 |
| Erwartete Antworten | **100.0 %** | **100.0 %** | **100.0 %** |

### POST /items (Validierungsfehler → 400)

| Metrik | C# .NET 11 AOT | Go 1.27 | Bun 1.5 (AOT + trim) |
|---|---:|---:|---:|
| Requests/s | **49.422** | 45.231 (×1.09) | 28.876 (×1.71) |
| Latenz p50 | 1.07 ms (×1.11) | **0.97 ms** | 2.08 ms (×2.15) |
| Latenz p99 | 5.01 ms (×1.13) | 7.17 ms (×1.61) | **4.44 ms** |
| RAM Peak | 36.0 MiB (×1.82) | **19.8 MiB** | 23.0 MiB (×1.16) |
| RAM Ø | 25.4 MiB (×1.64) | **15.4 MiB** | 18.2 MiB (×1.18) |
| CPU-Kerne Ø | 1.89 | 1.80 | 0.97 |
| Erwartete Antworten | **100.0 %** | **100.0 %** | **100.0 %** |

### GET /health (DB-Ping)

| Metrik | C# .NET 11 AOT | Go 1.27 | Bun 1.5 (AOT + trim) |
|---|---:|---:|---:|
| Requests/s | 17.772 (×1.78) | **31.623** | 19.473 (×1.62) |
| Latenz p50 | 3.27 ms (×1.87) | **1.75 ms** | 3.14 ms (×1.79) |
| Latenz p99 | 9.03 ms (×1.57) | 6.67 ms (×1.16) | **5.74 ms** |
| RAM Peak | 36.1 MiB (×2.17) | 18.6 MiB (×1.12) | **16.7 MiB** |
| RAM Ø | 27.8 MiB (×1.75) | 18.3 MiB (×1.15) | **15.9 MiB** |
| CPU-Kerne Ø | 1.55 | 1.50 | 0.95 |
| Erwartete Antworten | **100.0 %** | **100.0 %** | **100.0 %** |

