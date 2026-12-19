import {
  type Compose,
  inspectContainer,
  type StatSample,
  startSampler,
  statSample,
  sh,
  startContainer,
} from "./docker";
import type { Manifest, Scenario, Variant } from "./manifest";
import { max, mean, median } from "./stats";

export interface ScenarioResult {
  name: string;
  requests: number;
  rps: number;
  latencyMs: { p50: number; p90: number; p99: number; max: number };
  successRate: number;
  /** Anteil der Antworten mit erwartetem Statuscode. */
  expectedRate: number;
  statusCodes: Record<string, number>;
  memPeakBytes: number;
  memAvgBytes: number;
  /** Ø genutzte CPU-Kerne während des Szenarios. */
  cpuCoresAvg: number;
}

export interface RunResult {
  startupMs: number;
  memIdleBytes: number;
  memPeakBytes: number;
  memAfterLoadBytes: number;
  scenarios: ScenarioResult[];
  oomKilled: boolean;
}

/**
 * Startet den Container über die Engine-API und pollt den Health-Endpunkt (5 ms).
 * Startzeit = erste 200-Antwort − `State.StartedAt` (beides Host-Uhr).
 */
async function measureStartup(containerId: string, m: Manifest): Promise<number> {
  await startContainer(containerId);
  const deadline = Date.now() + m.app.startupTimeoutSec * 1000;
  let url = "";
  let okAt = 0;
  while (Date.now() < deadline) {
    if (!url) {
      const binding = (await inspectContainer(containerId)).NetworkSettings.Ports[
        `${m.app.port}/tcp`
      ]?.[0];
      if (binding) url = `http://127.0.0.1:${binding.HostPort}${m.app.healthPath}`;
    }
    if (url) {
      try {
        const res = await fetch(url, { signal: AbortSignal.timeout(500) });
        if (res.ok) {
          okAt = Date.now();
          break;
        }
      } catch {
        // noch nicht bereit
      }
    }
    await Bun.sleep(5);
  }
  if (!okAt)
    throw new Error(`${containerId}: Health nach ${m.app.startupTimeoutSec}s nicht bereit`);
  const info = await inspectContainer(containerId);
  return okAt - Date.parse(info.State.StartedAt);
}

async function sampleIdle(containerId: string, m: Manifest): Promise<number> {
  await Bun.sleep(m.idle.settleSec * 1000);
  const values: number[] = [];
  for (let i = 0; i < m.idle.samples; i++) {
    values.push((await statSample(containerId)).memBytes);
    await Bun.sleep(m.idle.intervalMs);
  }
  return median(values);
}

interface OhaResult {
  summary: { successRate: number; requestsPerSec: number; total: number };
  latencyPercentiles: Record<string, number | null>;
  statusCodeDistribution?: Record<string, number>;
  summaryExtra?: unknown;
}

async function runOha(network: string, host: string, m: Manifest, s: Scenario): Promise<OhaResult> {
  const url = `http://${host}:${m.app.port}${s.path}`;
  const cmd = [
    "docker",
    "run",
    "--rm",
    "--network",
    network,
    m.load.image,
    "--no-tui",
    "--output-format",
    "json",
    "-z",
    `${s.durationSec}s`,
    "-c",
    String(s.concurrency),
    "-m",
    s.method ?? "GET",
  ];
  if (s.body !== undefined) cmd.push("-d", s.body);
  if (s.contentType) cmd.push("-T", s.contentType);
  if (s.randRegex) cmd.push("--rand-regex-url");
  cmd.push(url);
  return JSON.parse(await sh(cmd)) as OhaResult;
}

function cpuCores(samples: StatSample[]): number {
  const first = samples[0];
  const last = samples[samples.length - 1];
  if (!first || !last || last.t === first.t) return Number.NaN;
  return (last.cpuNs - first.cpuNs) / 1e6 / (last.t - first.t);
}

function toScenarioResult(s: Scenario, oha: OhaResult, samples: StatSample[]): ScenarioResult {
  const codes = oha.statusCodeDistribution ?? {};
  const total = Object.values(codes).reduce((a, b) => a + b, 0);
  const isExpected = (code: number) =>
    s.expectStatus ? s.expectStatus.includes(code) : code >= 200 && code < 300;
  const expected = Object.entries(codes)
    .filter(([c]) => isExpected(Number(c)))
    .reduce((a, [, n]) => a + n, 0);
  const p = (k: string) => (oha.latencyPercentiles[k] ?? Number.NaN) * 1000;
  const mem = samples.map((x) => x.memBytes);
  return {
    name: s.name,
    requests: total,
    rps: oha.summary.requestsPerSec,
    latencyMs: { p50: p("p50"), p90: p("p90"), p99: p("p99"), max: p("p99.99") },
    successRate: oha.summary.successRate,
    expectedRate: total ? expected / total : 0,
    statusCodes: codes,
    memPeakBytes: max(mem),
    memAvgBytes: mean(mem),
    cpuCoresAvg: cpuCores(samples),
  };
}

/** Ein vollständiger Durchlauf einer Variante mit frischer Infrastruktur. */
export async function runVariant(
  compose: Compose,
  m: Manifest,
  v: Variant,
  log: (msg: string) => void,
): Promise<RunResult> {
  await compose.down();
  try {
    if (m.infra.length) {
      log(`infra starten: ${m.infra.join(", ")}`);
      await compose.upWait(m.infra);
    }
    await compose.create(v.name);
    const id = await compose.containerId(v.name);

    const startupMs = await measureStartup(id, m);
    log(`Startzeit ${startupMs.toFixed(0)} ms`);

    const memIdleBytes = await sampleIdle(id, m);
    log(`RAM idle ${(memIdleBytes / 1024 / 1024).toFixed(1)} MiB`);

    const allSamples: StatSample[] = [];
    if (m.load.warmup) {
      log(`Warmup ${m.load.warmup.durationSec}s`);
      const sampler = startSampler(id, m.sampling.intervalMs);
      await runOha(compose.network, v.name, m, m.load.warmup);
      allSamples.push(...(await sampler.stop()));
    }

    const scenarios: ScenarioResult[] = [];
    for (const s of m.load.scenarios) {
      const sampler = startSampler(id, m.sampling.intervalMs);
      const oha = await runOha(compose.network, v.name, m, s);
      const samples = await sampler.stop();
      allSamples.push(...samples);
      const r = toScenarioResult(s, oha, samples);
      scenarios.push(r);
      log(
        `${s.name}: ${r.rps.toFixed(0)} req/s, p99 ${r.latencyMs.p99.toFixed(2)} ms, ` +
          `RAM peak ${(r.memPeakBytes / 1024 / 1024).toFixed(1)} MiB, erwartet ${(r.expectedRate * 100).toFixed(1)} %`,
      );
    }

    const memAfterLoadBytes = await sampleIdle(id, m);
    const info = await inspectContainer(id);
    return {
      startupMs,
      memIdleBytes,
      memPeakBytes: max(allSamples.map((x) => x.memBytes)),
      memAfterLoadBytes,
      scenarios,
      oomKilled: info.State.OOMKilled,
    };
  } finally {
    await compose.down().catch(() => {});
  }
}
