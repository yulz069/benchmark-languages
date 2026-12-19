import { existsSync } from "node:fs";
import { join } from "node:path";

/** Ein Lastszenario, ausgeführt mit `oha`. */
export interface Scenario {
  name: string;
  /** Pfad relativ zur App, z. B. `/items/42`. Bei `randRegex` ein Regex für zufällige URLs. */
  path: string;
  method?: "GET" | "POST" | "PUT" | "DELETE";
  randRegex?: boolean;
  body?: string;
  contentType?: string;
  durationSec: number;
  concurrency: number;
  /** Statuscodes, die als „erwartet“ gelten (Default: 2xx). */
  expectStatus?: number[];
}

export interface Variant {
  /** Kurzname, auch Compose-Service-Name. */
  name: string;
  label: string;
  /** Build-Kontext relativ zum Benchmark-Ordner (enthält ein Dockerfile). */
  context: string;
  /** Image-Tag; muss mit `image:` des Compose-Services übereinstimmen. */
  image: string;
  buildArgs?: Record<string, string>;
}

export interface Manifest {
  title: string;
  description?: string;
  /** Compose-Datei relativ zum Benchmark-Ordner. */
  compose: string;
  /** Services, die vor jeder Variante (frisch) gestartet werden, z. B. Datenbanken. */
  infra: string[];
  /** Interner Port der Apps und Health-Endpunkt (Startzeit-Messung). */
  app: { port: number; healthPath: string; startupTimeoutSec: number };
  /** CPU-/RAM-Limits für die App-Container (als APP_CPUS/APP_MEMORY an Compose). */
  limits: { cpus: number; memory: string };
  idle: { settleSec: number; samples: number; intervalMs: number };
  sampling: { intervalMs: number };
  load: { image: string; warmup?: Scenario; scenarios: Scenario[] };
  variants: Variant[];
}

export interface Benchmark {
  id: string;
  dir: string;
  manifest: Manifest;
}

export const BENCHMARKS_DIR = join(import.meta.dir, "..", "benchmarks");

export async function loadBenchmark(id: string): Promise<Benchmark> {
  const dir = join(BENCHMARKS_DIR, id);
  const file = join(dir, "benchmark.json");
  if (!existsSync(file)) throw new Error(`Benchmark "${id}" nicht gefunden (${file})`);
  const manifest = (await Bun.file(file).json()) as Manifest;
  validate(manifest, id);
  return { id, dir, manifest };
}

export async function listBenchmarks(): Promise<string[]> {
  const ids: string[] = [];
  for await (const f of new Bun.Glob("*/benchmark.json").scan(BENCHMARKS_DIR)) {
    ids.push(f.split("/")[0] as string);
  }
  return ids.sort();
}

function validate(m: Manifest, id: string): void {
  const fail = (msg: string) => {
    throw new Error(`benchmark.json von "${id}": ${msg}`);
  };
  if (!m.title) fail("title fehlt");
  if (!m.compose) fail("compose fehlt");
  if (!Array.isArray(m.variants) || m.variants.length === 0) fail("variants leer");
  if (!m.load?.scenarios?.length) fail("load.scenarios leer");
  const names = new Set<string>();
  for (const v of m.variants) {
    if (!v.name || !v.image || !v.context) fail(`Variante unvollständig: ${JSON.stringify(v)}`);
    if (names.has(v.name)) fail(`Variante doppelt: ${v.name}`);
    names.add(v.name);
  }
  for (const s of m.load.scenarios) {
    if (!s.name || !s.path || !(s.durationSec > 0) || !(s.concurrency > 0)) {
      fail(`Szenario unvollständig: ${JSON.stringify(s)}`);
    }
  }
}
