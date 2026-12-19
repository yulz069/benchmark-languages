# syntax=docker/dockerfile:1
ARG DOTNET_VERSION=11.0

FROM mcr.microsoft.com/dotnet/sdk:${DOTNET_VERSION}-alpine-aot AS build
WORKDIR /src
# Optionales Firmen-/Proxy-CA (vom Runner per `--secret id=extra_ca` übergeben).
RUN --mount=type=secret,id=extra_ca,required=false \
    if [ -f /run/secrets/extra_ca ]; then cat /run/secrets/extra_ca >> /etc/ssl/certs/ca-certificates.crt; fi
COPY App.csproj ./
RUN dotnet restore -r linux-musl-x64
COPY . .
RUN dotnet publish -c Release -r linux-musl-x64 --no-restore -o /out \
    && rm -f /out/*.dbg /out/*.pdb

# runtime-deps (alpine): nur musl, libstdc++, CA-Zertifikate – keine .NET-Runtime nötig.
FROM mcr.microsoft.com/dotnet/runtime-deps:${DOTNET_VERSION}-alpine
WORKDIR /app
COPY --from=build /out/app ./app
USER $APP_UID
EXPOSE 8080
ENTRYPOINT ["./app"]
