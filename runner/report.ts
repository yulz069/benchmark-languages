import { cpus, release, totalmem } from "node:os";
import type { RunResult } from "./measure";
import { MiB, median } from "./stats";

export interface VariantResult {
  name: string;
  label: string;
  image: string;
  imageSizeBytes: number;
  imageGzipBytes: number;
  buildSec: number | null;
  runs: RunResult[];
  summary: RunResult;
}

export interface Environment {
  cpuModel: string;
  cpuCores: number;
  memTotalBytes: number;
  kernel: string;
  docker: string;
  appLimits: { cpus: number; memory: string };
  runs: number;
}

export interface BenchmarkResult {
  benchmark: string;
  title: string;
  timestamp: string;
  environment: Environment;
  variants: VariantResult[];
}

export function hostEnvironment(
  docker: string,
  appLimits: Environment["appLimits"],
  runs: number,
): Environment {
  return {
    cpuModel: cpus()[0]?.model ?? "unbekannt",
    cpuCores: cpus().length,
    memTotalBytes: totalmem(),
    kernel: release(),
    docker,
    appLimits,
    runs,
  };
}

/** Median über mehrere Läufe – rekursiv über identisch aufgebaute Objekte. */
export function aggregate<T>(runs: T[]): T {
  const first = runs[0];
  if (typeof first === "number") return median(runs as number[]) as T;
  if (typeof first === "boolean") return runs.some(Boolean) as T;
  if (Array.isArray(first)) {
    return first.map((_, i) => aggregate(runs.map((r) => (r as unknown[])[i]))) as T;
  }
  if (first && typeof first === "object") {
    const keys = new Set(runs.flatMap((r) => Object.keys(r as object)));
    const out: Record<string, unknown> = {};
    for (const k of keys) {
      out[k] = aggregate(
        runs.map((r) => (r as Record<string, unknown>)[k]).filter((x) => x !== undefined),
      );
    }
    return out as T;
  }
  return first as T;
}

// ---------- Markdown ----------

interface Row {
  label: string;
  values: number[];
  fmt: (n: number) => string;
  /** null = neutral, keine Wertung (z. B. CPU-Nutzung bei unterschiedlichem Durchsatz). */
  lowerIsBetter: boolean | null;
}

const mib = (n: number) => `${(n / MiB).toFixed(1)} MiB`;
const ms = (n: number) => `${n.toFixed(n < 10 ? 2 : 0)} ms`;
const sec = (n: number) => `${n.toFixed(1)} s`;
const num = (n: number) => n.toLocaleString("de-DE", { maximumFractionDigits: 0 });
const cores = (n: number) => n.toFixed(2);
const pct = (n: number) => `${(n * 100).toFixed(1)} %`;

function renderRows(variants: VariantResult[], rows: Row[]): string {
  const header = `| Metrik | ${variants.map((v) => v.label).join(" | ")} |`;
  const sep = `|---|${variants.map(() => "---:").join("|")}|`;
  const lines = rows.map((r) => {
    const valid = r.values.filter((x) => Number.isFinite(x) && x > 0);
    const best =
      valid.length && r.lowerIsBetter !== null
        ? r.lowerIsBetter
          ? Math.min(...valid)
          : Math.max(...valid)
        : Number.NaN;
    const cells = r.values.map((x) => {
      if (!Number.isFinite(x)) return "–";
      if (!Number.isFinite(best)) return r.fmt(x);
      if (x === best) return `**${r.fmt(x)}**`;
      const factor = r.lowerIsBetter ? x / best : best / x;
      return Number.isFinite(factor) && variants.length > 1
        ? `${r.fmt(x)} (×${factor.toFixed(2)})`
        : r.fmt(x);
    });
    return `| ${r.label} | ${cells.join(" | ")} |`;
  });
  return [header, sep, ...lines].join("\n");
}

export function renderMarkdown(res: BenchmarkResult): string {
  const vs = res.variants;
  const e = res.environment;
  const pick = (f: (v: VariantResult) => number) => vs.map(f);

  const overview: Row[] = [
    {
      label: "Image-Größe (entpackt)",
      values: pick((v) => v.imageSizeBytes),
      fmt: mib,
      lowerIsBetter: true,
    },
    {
      label: "Image-Größe (gzip, ≈ Pull)",
      values: pick((v) => v.imageGzipBytes),
      fmt: mib,
      lowerIsBetter: true,
    },
    {
      label: "RAM idle",
      values: pick((v) => v.summary.memIdleBytes),
      fmt: mib,
      lowerIsBetter: true,
    },
    {
      label: "RAM Peak unter Last",
      values: pick((v) => v.summary.memPeakBytes),
      fmt: mib,
      lowerIsBetter: true,
    },
    {
      label: "RAM nach Last",
      values: pick((v) => v.summary.memAfterLoadBytes),
      fmt: mib,
      lowerIsBetter: true,
    },
    {
      label: "Startzeit (Start → /health 200)",
      values: pick((v) => v.summary.startupMs),
      fmt: ms,
      lowerIsBetter: true,
    },
    {
      label: "Build-Zeit (no-cache)",
      values: pick((v) => v.buildSec ?? NaN),
      fmt: sec,
      lowerIsBetter: true,
    },
  ];

  const scenarioNames = vs[0]?.summary.scenarios.map((s) => s.name) ?? [];
  const scenarioTables = scenarioNames.map((name, i) => {
    const sc = (v: VariantResult) => v.summary.scenarios[i];
    const rows: Row[] = [
      {
        label: "Requests/s",
        values: pick((v) => sc(v)?.rps ?? NaN),
        fmt: num,
        lowerIsBetter: false,
      },
      {
        label: "Latenz p50",
        values: pick((v) => sc(v)?.latencyMs.p50 ?? NaN),
        fmt: ms,
        lowerIsBetter: true,
      },
      {
        label: "Latenz p99",
        values: pick((v) => sc(v)?.latencyMs.p99 ?? NaN),
        fmt: ms,
        lowerIsBetter: true,
      },
      {
        label: "RAM Peak",
        values: pick((v) => sc(v)?.memPeakBytes ?? NaN),
        fmt: mib,
        lowerIsBetter: true,
      },
      {
        label: "RAM Ø",
        values: pick((v) => sc(v)?.memAvgBytes ?? NaN),
        fmt: mib,
        lowerIsBetter: true,
      },
      {
        label: "CPU-Kerne Ø",
        values: pick((v) => sc(v)?.cpuCoresAvg ?? NaN),
        fmt: cores,
        lowerIsBetter: null,
      },
      {
        label: "Erwartete Antworten",
        values: pick((v) => sc(v)?.expectedRate ?? NaN),
        fmt: pct,
        lowerIsBetter: false,
      },
    ];
    return `### ${name}\n\n${renderRows(vs, rows)}`;
  });

  const oom = vs.filter((v) => v.summary.oomKilled).map((v) => v.label);

  return [
    `# ${res.title}`,
    "",
    `Ergebnis vom ${res.timestamp} – Median über ${e.runs} ${e.runs === 1 ? "Lauf" : "Läufe"}. **Fett** = bester Wert, (×n) = Faktor zum besten.`,
    "",
    "## Umgebung",
    "",
    "| | |",
    "|---|---|",
    `| CPU | ${e.cpuModel} (${e.cpuCores} Kerne) |`,
    `| RAM Host | ${(e.memTotalBytes / 1024 ** 3).toFixed(1)} GiB |`,
    `| Kernel | ${e.kernel} |`,
    `| Docker | ${e.docker} |`,
    `| Limits App-Container | ${e.appLimits.cpus} CPU, ${e.appLimits.memory} |`,
    "",
    "## Übersicht",
    "",
    renderRows(vs, overview),
    "",
    "## Last-Szenarien",
    "",
    ...scenarioTables.flatMap((t) => [t, ""]),
    oom.length ? `> ⚠️ OOM-Kill: ${oom.join(", ")}\n` : "",
  ].join("\n");
}
