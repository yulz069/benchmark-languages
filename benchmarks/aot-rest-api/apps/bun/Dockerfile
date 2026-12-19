# syntax=docker/dockerfile:1
ARG BUN_VERSION=1.5

FROM oven/bun:${BUN_VERSION}-alpine AS build
WORKDIR /src
# Optionales Firmen-/Proxy-CA (vom Runner per `--secret id=extra_ca` übergeben).
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then cat /run/secrets/extra_ca >> /etc/ssl/certs/ca-certificates.crt; fi
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/ca-certificates.crt
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
# --aot: JS/TS zur Build-Zeit zu Maschinencode (experimentell)
# --trim: ungenutzte Bun-/Node-APIs aus der Binary entfernen (experimentell)
RUN bunx tsc --noEmit \
    && bun build --compile --aot --trim --minify --target=bun-linux-x64-musl src/index.ts --outfile /out/app

# Alpine + libstdc++/libgcc: Laufzeitabhängigkeiten der musl-Bun-Binary (analog zu .NET runtime-deps).
FROM alpine:3
RUN apk add --no-cache libstdc++ libgcc ca-certificates \
    && adduser -D -u 65532 app
WORKDIR /app
COPY --from=build /out/app ./app
USER 65532
EXPOSE 8080
ENTRYPOINT ["./app"]
