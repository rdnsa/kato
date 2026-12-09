# syntax=docker/dockerfile:1.7
# Multi-arch image for the KATO API (linux/amd64 and linux/arm64 for Oracle Ampere).
# Build: docker buildx build --platform linux/arm64,linux/amd64 -t ghcr.io/<owner>/kato-api:<tag> backend

FROM rust:1.100-slim-trixie AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates ./crates
COPY migrations ./migrations
RUN --mount=type=cache,target=/usr/local/cargo/registry \
    --mount=type=cache,target=/src/target \
    cargo build --release --locked -p kato-api \
    && cp target/release/kato-api /kato-api

FROM debian:trixie-slim
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --system --uid 10001 --home-dir /nonexistent --shell /usr/sbin/nologin kato \
    && mkdir -p /data/photos && chown -R kato /data
COPY --from=build /kato-api /usr/local/bin/kato-api
USER kato
ENV BIND_ADDR=0.0.0.0:8080 PHOTO_DIR=/data/photos
EXPOSE 8080
VOLUME ["/data"]
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
    CMD curl -fsS http://127.0.0.1:8080/api/health || exit 1
ENTRYPOINT ["/usr/local/bin/kato-api"]
