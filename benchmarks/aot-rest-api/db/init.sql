-- Gemeinsames Schema + Seed-Daten für alle Varianten.
CREATE TABLE items (
    id          BIGSERIAL PRIMARY KEY,
    sku         TEXT        NOT NULL UNIQUE,
    name        TEXT        NOT NULL,
    description TEXT        NOT NULL DEFAULT '',
    price_cents BIGINT      NOT NULL CHECK (price_cents >= 0),
    quantity    INTEGER     NOT NULL CHECK (quantity >= 0),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO items (sku, name, description, price_cents, quantity, created_at)
SELECT 'SKU-' || lpad(g::text, 6, '0'),
       'Item ' || g,
       'Beschreibung für Artikel ' || g || ' – ' || md5(g::text),
       (g * 137) % 100000,
       (g * 31) % 1000,
       timestamptz '2026-01-01 00:00:00+00' + (g || ' minutes')::interval
FROM generate_series(1, 10000) AS g;

ANALYZE items;
