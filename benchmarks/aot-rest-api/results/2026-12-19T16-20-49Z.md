# Native AOT: C# (.NET 11) vs. Go vs. Bun – REST-API + Postgres

Ergebnis vom 2026-12-19T16:20:49Z – Median über 3 Läufe. **Fett** = bester Wert, (×n) = Faktor zum besten.

## Umgebung

| | |
|---|---|
| CPU | Intel(R) Xeon(R) Processor @ 2.30GHz (4 Kerne) |
| RAM Host | 15.7 GiB |
| Kernel | 6.18.44-fc-v3140 |
| Docker | 29.9.3 |
| Limits App-Container | 2 CPU, 512m |

## Übersicht

| Metrik | C# .NET 11 AOT | Go 1.27 | Bun 1.5 (compile) |
|---|---:|---:|---:|
| Image-Größe (entpackt) | 39.2 MiB (×1.82) | **21.6 MiB** | 156.8 MiB (×7.26) |
| Image-Größe (gzip, ≈ Pull) | 17.4 MiB (×2.60) | **6.7 MiB** | 77.4 MiB (×11.57) |
| RAM idle | 18.4 MiB (×5.42) | **3.4 MiB** | 10.6 MiB (×3.13) |
| RAM Peak unter Last | 61.3 MiB (×2.92) | **21.0 MiB** | 33.7 MiB (×1.60) |
| RAM nach Last | 30.7 MiB (×1.72) | **17.9 MiB** | 19.8 MiB (×1.11) |
| Startzeit (Start → /health 200) | 180 ms (×1.32) | **136 ms** | 168 ms (×1.24) |
| Build-Zeit (no-cache) | 60.8 s (×7.88) | 19.6 s (×2.54) | **7.7 s** |

## Last-Szenarien

### GET /items/{id} (zufällig)

| Metrik | C# .NET 11 AOT | Go 1.27 | Bun 1.5 (compile) |
|---|---:|---:|---:|
| Requests/s | 13.459 (×1.50) | **20.202** | 20.087 (×1.01) |
| Latenz p50 | 4.41 ms (×1.59) | **2.78 ms** | 2.98 ms (×1.07) |
| Latenz p99 | 10 ms (×1.51) | 9.07 ms (×1.31) | **6.92 ms** |
| RAM Peak | 42.4 MiB (×2.35) | **18.0 MiB** | 20.5 MiB (×1.14) |
| RAM Ø | 42.0 MiB (×2.42) | **17.4 MiB** | 20.1 MiB (×1.15) |
| CPU-Kerne Ø | 1.37 | 1.31 | 0.99 |
| Erwartete Antworten | **100.0 %** | **100.0 %** | **100.0 %** |

### GET /items?limit=50 (Liste)

| Metrik | C# .NET 11 AOT | Go 1.27 | Bun 1.5 (compile) |
|---|---:|---:|---:|
| Requests/s | **8.773** | 7.754 (×1.13) | 5.869 (×1.49) |
| Latenz p50 | **6.92 ms** | 7.66 ms (×1.11) | 11 ms (×1.52) |
| Latenz p99 | **15 ms** | 19 ms (×1.33) | 20 ms (×1.39) |
| RAM Peak | 61.3 MiB (×2.92) | **21.0 MiB** | 31.4 MiB (×1.49) |
| RAM Ø | 38.1 MiB (×1.91) | **20.0 MiB** | 29.5 MiB (×1.48) |
| CPU-Kerne Ø | 1.49 | 1.44 | 1.03 |
| Erwartete Antworten | **100.0 %** | **100.0 %** | **100.0 %** |

### POST /items (Validierungsfehler → 400)

| Metrik | C# .NET 11 AOT | Go 1.27 | Bun 1.5 (compile) |
|---|---:|---:|---:|
| Requests/s | **49.561** | 48.576 (×1.02) | 36.335 (×1.36) |
| Latenz p50 | 1.07 ms (×1.22) | **0.88 ms** | 1.54 ms (×1.75) |
| Latenz p99 | 5.04 ms (×1.20) | 7.21 ms (×1.72) | **4.20 ms** |
| RAM Peak | 36.3 MiB (×1.83) | **19.9 MiB** | 33.7 MiB (×1.69) |
| RAM Ø | 25.9 MiB (×1.70) | **15.2 MiB** | 32.8 MiB (×2.15) |
| CPU-Kerne Ø | 1.89 | 1.78 | 1.02 |
| Erwartete Antworten | **100.0 %** | **100.0 %** | **100.0 %** |

### GET /health (DB-Ping)

| Metrik | C# .NET 11 AOT | Go 1.27 | Bun 1.5 (compile) |
|---|---:|---:|---:|
| Requests/s | 19.786 (×1.64) | **32.498** | 20.096 (×1.62) |
| Latenz p50 | 2.97 ms (×1.74) | **1.71 ms** | 2.97 ms (×1.74) |
| Latenz p99 | 7.95 ms (×1.31) | 6.70 ms (×1.11) | **6.05 ms** |
| RAM Peak | 36.5 MiB (×1.96) | **18.6 MiB** | 24.8 MiB (×1.34) |
| RAM Ø | 30.7 MiB (×1.67) | **18.4 MiB** | 24.5 MiB (×1.33) |
| CPU-Kerne Ø | 1.53 | 1.49 | 0.98 |
| Erwartete Antworten | **100.0 %** | **100.0 %** | **100.0 %** |

