// Bun-Variante des AOT-Benchmarks: REST-API + Postgres, kompiliert mit `bun build --compile`.
// Abhängigkeiten: Hono (Router), Bun.sql (Postgres + Pool), zod (Validierung),
// pino (JSON-Logging), prom-client (Metriken).
import { SQL } from "bun";
import { Hono } from "hono";
import { routePath } from "hono/route";
import pino from "pino";
import { Histogram, collectDefaultMetrics, register } from "prom-client";
import { z } from "zod";

const log = pino();

const env = z
  .object({
    PORT: z.coerce.number().int().default(8080),
    DATABASE_URL: z.string().min(1),
    DB_MAX_CONNS: z.coerce.number().int().default(32),
  })
  .parse(process.env);

const sql = new SQL({ url: env.DATABASE_URL, max: env.DB_MAX_CONNS });

const createItem = z.object({
  sku: z.string().min(3).max(32),
  name: z.string().min(1).max(100),
  description: z.string().max(1000).default(""),
  priceCents: z.number().int().nonnegative(),
  quantity: z.number().int().min(0).max(1_000_000),
});

const COLUMNS = sql.unsafe(
  `id, sku, name, description, price_cents AS "priceCents", quantity, created_at AS "createdAt"`,
);

interface ItemRow {
  id: string;
  sku: string;
  name: string;
  description: string;
  priceCents: string;
  quantity: number;
  createdAt: Date;
}

// Bun.sql liefert BIGINT als String (verlustfrei) – für dieselbe JSON-Ausgabe wie C#/Go
// in Number umwandeln (alle Werte hier < 2^53).
const toItem = (r: ItemRow) => ({ ...r, id: Number(r.id), priceCents: Number(r.priceCents) });

collectDefaultMetrics();
const requestDuration = new Histogram({
  name: "http_server_request_duration_seconds",
  help: "Dauer der HTTP-Requests.",
  labelNames: ["method", "route", "status"],
});

const app = new Hono();

app.use(async (c, next) => {
  const start = performance.now();
  await next();
  requestDuration
    .labels(c.req.method, routePath(c, -1), String(c.res.status))
    .observe((performance.now() - start) / 1000);
});

app.onError((err, c) => {
  log.error({ err }, "request failed");
  return c.json({ error: "internal error" }, 500);
});

app.get("/health", async (c) => {
  try {
    await sql`SELECT 1`;
    return c.text("Healthy");
  } catch {
    return c.text("Unhealthy", 503);
  }
});

app.get("/metrics", async (c) =>
  c.text(await register.metrics(), 200, { "Content-Type": register.contentType }),
);

app.get("/items/:id{[0-9]+}", async (c) => {
  const id = Number(c.req.param("id"));
  const [row]: ItemRow[] = await sql`SELECT ${COLUMNS} FROM items WHERE id = ${id}`;
  return row ? c.json(toItem(row)) : c.json({ error: "item not found" }, 404);
});

app.get("/items", async (c) => {
  const limit = Number(c.req.query("limit") ?? 50);
  const offset = Number(c.req.query("offset") ?? 0);
  if (
    !Number.isInteger(limit) ||
    !Number.isInteger(offset) ||
    limit < 1 ||
    limit > 500 ||
    offset < 0
  ) {
    return c.json({ error: "limit must be 1..500, offset >= 0" }, 400);
  }
  const rows: ItemRow[] =
    await sql`SELECT ${COLUMNS} FROM items ORDER BY id LIMIT ${limit} OFFSET ${offset}`;
  return c.json(rows.map(toItem));
});

app.post("/items", async (c) => {
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ error: "invalid json" }, 400);
  }
  const parsed = createItem.safeParse(body);
  if (!parsed.success) {
    return c.json(
      { title: "validation failed", errors: z.flattenError(parsed.error).fieldErrors },
      400,
    );
  }
  const i = parsed.data;
  try {
    const [row]: ItemRow[] = await sql`
      INSERT INTO items (sku, name, description, price_cents, quantity)
      VALUES (${i.sku}, ${i.name}, ${i.description}, ${i.priceCents}, ${i.quantity})
      RETURNING ${COLUMNS}`;
    const item = toItem(row as ItemRow);
    c.header("Location", `/items/${item.id}`);
    return c.json(item, 201);
  } catch (err) {
    if ((err as { errno?: string }).errno === "23505") {
      return c.json({ error: "sku already exists" }, 409);
    }
    throw err;
  }
});

const server = Bun.serve({ port: env.PORT, fetch: app.fetch });
log.info({ port: server.port }, "listening");

const shutdown = async () => {
  await server.stop();
  await sql.close();
  process.exit(0);
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
