#!/usr/bin/env bun
/**
 * Generischer Benchmark-Runner.
 *
 *   bun run bench --list
 *   bun run bench <benchmark> [--variants a,b] [--runs N] [--skip-build] [--cached-build]
 *                             [--duration-scale 0.25] [--no-save]
 */
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import {
  Compose,
  buildImage,
  compressedImageSize,
  dockerVersion,
  imageUncompressedSize,
} from "./docker";
import { listBenchmarks, loadBenchmark } from "./manifest";
import { type RunResult, runVariant } from "./measure";
import {
  type BenchmarkResult,
  type VariantResult,
  aggregate,
  hostEnvironment,
  renderMarkdown,
} from "./report";

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    list: { type: "boolean", default: false },
    variants: { type: "string" },
    runs: { type: "string", default: "1" },
    "skip-build": { type: "boolean", default: false },
    "cached-build": { type: "boolean", default: false },
    "duration-scale": { type: "string", default: "1" },
    "no-save": { type: "boolean", default: false },
  },
});

if (values.list || positionals.length === 0) {
  const ids = await listBenchmarks();
  console.log("Verfügbare Benchmarks:");
  for (const id of ids) {
    const b = await loadBenchmark(id);
    console.log(`  ${id.padEnd(28)} ${b.manifest.title}`);
  }
  if (!values.list) console.log("\nAufruf: bun run bench <benchmark> [--runs N] [--variants a,b]");
  process.exit(0);
}

const id = positionals[0] as string;
const bench = await loadBenchmark(id);
const m = bench.manifest;
const runs = Math.max(1, Number(values.runs));
const scale = Number(values["duration-scale"]);
if (scale !== 1) {
  for (const s of [m.load.warmup, ...m.load.scenarios]) {
    if (s) s.durationSec = Math.max(1, Math.round(s.durationSec * scale));
  }
}
const selected = values.variants?.split(",").map((s) => s.trim());
const variants = selected ? m.variants.filter((v) => selected.includes(v.name)) : m.variants;
if (variants.length === 0) throw new Error(`Keine Variante passt zu: ${values.variants}`);

const compose = new Compose(`bench-${id}`, m.compose, bench.dir, {
  APP_CPUS: String(m.limits.cpus),
  APP_MEMORY: m.limits.memory,
});

const log = (scope: string) => (msg: string) =>
  console.log(`[${new Date().toISOString().slice(11, 19)}] ${scope.padEnd(10)} ${msg}`);

// 1) Build + Image-Größen
const built = new Map<string, number | null>();
for (const v of variants) {
  const l = log(v.name);
  if (values["skip-build"]) {
    built.set(v.name, null);
    continue;
  }
  l(`build ${v.image}${values["cached-build"] ? "" : " (--no-cache)"} …`);
  const secs = await buildImage({
    context: join(bench.dir, v.context),
    image: v.image,
    args: v.buildArgs,
    noCache: !values["cached-build"],
  });
  built.set(v.name, values["cached-build"] ? null : secs);
  l(`build fertig in ${secs.toFixed(1)} s`);
}

// 2) Läufe – Varianten pro Lauf abwechselnd, damit Drift beide gleich trifft.
const runResults = new Map<string, RunResult[]>(variants.map((v) => [v.name, []]));
for (let r = 1; r <= runs; r++) {
  for (const v of variants) {
    const l = log(v.name);
    l(`Lauf ${r}/${runs}`);
    runResults.get(v.name)?.push(await runVariant(compose, m, v, l));
  }
}

// 3) Ergebnis
const variantResults: VariantResult[] = [];
for (const v of variants) {
  const results = runResults.get(v.name) ?? [];
  variantResults.push({
    name: v.name,
    label: v.label,
    image: v.image,
    imageSizeBytes: await imageUncompressedSize(v.image),
    imageGzipBytes: await compressedImageSize(v.image),
    buildSec: built.get(v.name) ?? null,
    runs: results,
    summary: aggregate(results),
  });
}

const timestamp = new Date().toISOString().replace(/\.\d+Z$/, "Z");
const result: BenchmarkResult = {
  benchmark: id,
  title: m.title,
  timestamp,
  environment: hostEnvironment(await dockerVersion(), m.limits, runs),
  variants: variantResults,
};
const md = renderMarkdown(result);
console.log(`\n${md}`);

if (!values["no-save"]) {
  const dir = join(bench.dir, "results");
  await mkdir(dir, { recursive: true });
  const stem = timestamp.replace(/[:]/g, "-");
  await Bun.write(join(dir, `${stem}.json`), `${JSON.stringify(result, null, 2)}\n`);
  await Bun.write(join(dir, `${stem}.md`), md);
  await Bun.write(join(dir, "latest.md"), md);
  console.log(
    `\nGespeichert: ${join("benchmarks", id, "results", `${stem}.{json,md}`)} + latest.md`,
  );
}
