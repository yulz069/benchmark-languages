import { gzipSync } from "bun";

/** Führt einen Befehl aus und liefert stdout; wirft bei Exit-Code != 0. */
export async function sh(
  cmd: string[],
  opts: { cwd?: string; env?: Record<string, string>; quiet?: boolean } = {},
): Promise<string> {
  const proc = Bun.spawn(cmd, {
    cwd: opts.cwd,
    env: { ...process.env, ...opts.env },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) {
    throw new Error(`Befehl fehlgeschlagen (${code}): ${cmd.join(" ")}\n${err || out}`);
  }
  return out;
}

// ---------- Docker Engine API (für schnelles Stats-Sampling) ----------

const socketPath = (() => {
  const host = process.env.DOCKER_HOST;
  if (host?.startsWith("unix://")) return host.slice("unix://".length);
  return "/var/run/docker.sock";
})();

async function api<T>(path: string, method = "GET"): Promise<T> {
  const res = await fetch(`http://localhost${path}`, { unix: socketPath, method });
  if (!res.ok) throw new Error(`Docker API ${path}: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Startet einen Container direkt über die Engine-API (ohne CLI-Overhead). */
export async function startContainer(id: string): Promise<void> {
  await api<void>(`/containers/${id}/start`, "POST");
}

interface StatsResponse {
  read: string;
  memory_stats: { usage?: number; stats?: Record<string, number> };
  cpu_stats: { cpu_usage: { total_usage: number } };
}

export interface StatSample {
  /** Zeitpunkt in ms (Date.now()). */
  t: number;
  /** Speicher wie `docker stats` (usage − inactive_file), Bytes. */
  memBytes: number;
  /** Kumulierte CPU-Zeit in ns. */
  cpuNs: number;
}

export async function statSample(containerId: string): Promise<StatSample> {
  const s = await api<StatsResponse>(`/containers/${containerId}/stats?stream=false&one-shot=true`);
  const usage = s.memory_stats.usage ?? 0;
  const st = s.memory_stats.stats ?? {};
  // cgroup v2: inactive_file, cgroup v1: total_inactive_file – identisch zur docker-CLI.
  const inactive = st.inactive_file ?? st.total_inactive_file ?? 0;
  return {
    t: Date.now(),
    memBytes: Math.max(0, usage - (inactive < usage ? inactive : 0)),
    cpuNs: s.cpu_stats.cpu_usage.total_usage,
  };
}

/** Sammelt fortlaufend Stats-Samples, bis `stop()` aufgerufen wird. */
export function startSampler(containerId: string, intervalMs: number) {
  const samples: StatSample[] = [];
  let running = true;
  const loop = (async () => {
    while (running) {
      const started = Date.now();
      try {
        samples.push(await statSample(containerId));
      } catch {
        // Container evtl. beendet – Sampling endet still, Lücke ist im Ergebnis sichtbar.
      }
      await Bun.sleep(Math.max(0, intervalMs - (Date.now() - started)));
    }
  })();
  return {
    async stop(): Promise<StatSample[]> {
      running = false;
      await loop;
      return samples;
    },
  };
}

interface ContainerInspect {
  Id: string;
  State: { StartedAt: string; Running: boolean; OOMKilled: boolean; ExitCode: number };
  NetworkSettings: { Ports: Record<string, { HostIp: string; HostPort: string }[] | null> };
}

export function inspectContainer(id: string): Promise<ContainerInspect> {
  return api<ContainerInspect>(`/containers/${id}/json`);
}

/**
 * Entpackte Image-Größe = Summe der Layer-Größen aus der Image-History.
 * (`docker image inspect` → `Size` enthält beim containerd-Image-Store zusätzlich die
 * komprimierten Blobs und ist daher als Vergleichswert ungeeignet.)
 */
export async function imageUncompressedSize(name: string): Promise<number> {
  const history = await api<{ Size: number }[]>(`/images/${encodeURIComponent(name)}/history`);
  return history.reduce((sum, layer) => sum + layer.Size, 0);
}

export async function dockerVersion(): Promise<string> {
  const v = await api<{ Version: string }>("/version");
  return v.Version;
}

/** Größe des Images als gzip-komprimiertes `docker save`-Archiv (≈ Registry-/Pull-Größe). */
export async function compressedImageSize(image: string): Promise<number> {
  const proc = Bun.spawn(["docker", "save", image], { stdout: "pipe", stderr: "pipe" });
  const tar = new Uint8Array(await new Response(proc.stdout).arrayBuffer());
  if ((await proc.exited) !== 0) throw new Error(`docker save ${image} fehlgeschlagen`);
  return gzipSync(tar, { level: 6 }).byteLength;
}

// ---------- Build ----------

/**
 * Optionale Build-Umgebung für Proxys/Firmennetze:
 * - HTTPS_PROXY gesetzt → `--network host` + Proxy als Build-Arg
 * - BENCH_EXTRA_CA=<pfad> → CA-Bundle als BuildKit-Secret `extra_ca`
 */
function buildEnvArgs(): string[] {
  const args: string[] = [];
  const proxy = process.env.HTTPS_PROXY ?? process.env.https_proxy;
  if (proxy) args.push("--network", "host", "--build-arg", `HTTPS_PROXY=${proxy}`);
  const ca = process.env.BENCH_EXTRA_CA;
  if (ca) args.push("--secret", `id=extra_ca,src=${ca}`);
  return args;
}

export async function buildImage(opts: {
  context: string;
  image: string;
  args?: Record<string, string>;
  noCache: boolean;
}): Promise<number> {
  const cmd = ["docker", "build", "-t", opts.image, ...buildEnvArgs()];
  if (opts.noCache) cmd.push("--no-cache");
  for (const [k, v] of Object.entries(opts.args ?? {})) cmd.push("--build-arg", `${k}=${v}`);
  cmd.push(opts.context);
  const start = performance.now();
  await sh(cmd);
  return (performance.now() - start) / 1000;
}

// ---------- Compose ----------

export class Compose {
  constructor(
    private readonly project: string,
    private readonly file: string,
    private readonly cwd: string,
    private readonly env: Record<string, string>,
  ) {}

  private run(args: string[]): Promise<string> {
    return sh(["docker", "compose", "-p", this.project, "-f", this.file, ...args], {
      cwd: this.cwd,
      env: this.env,
    });
  }

  get network(): string {
    return `${this.project}_default`;
  }

  down = () => this.run(["down", "-v", "--remove-orphans", "-t", "5"]);
  upWait = (services: string[]) => this.run(["up", "-d", "--wait", "--no-build", ...services]);
  create = (service: string) => this.run(["create", "--no-build", service]);

  async containerId(service: string): Promise<string> {
    const id = (await this.run(["ps", "-a", "-q", service])).trim();
    if (!id) throw new Error(`Kein Container für Service ${service}`);
    return id;
  }
}
