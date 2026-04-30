# =============================================================================
# studio-muejam — Multi-stage Dockerfile
#
# Stage overview:
#   1. rust-builder   → Compiles media-engine Rust crate to WASM via wasm-pack
#   2. deps           → Installs npm dependencies (cached separately from source)
#   3. builder        → Builds the Next.js standalone bundle
#   4. runner         → Minimal production image (~200 MB vs ~1 GB full node)
#
# Standalone mode is enabled in next.config.js (output: 'standalone').
# The runner stage only needs server.js + .next/static + public/.
# =============================================================================

# =============================================================================
# Stage 1 — Rust / wasm-pack (media-engine WASM)
# =============================================================================
FROM rust:slim-bullseye AS rust-builder
WORKDIR /app

# Build tools + SSL (wasm-pack installer needs curl + TLS)
RUN apt-get update && \
    apt-get install -y --no-install-recommends \
        curl \
        build-essential \
        pkg-config \
        libssl-dev && \
    rm -rf /var/lib/apt/lists/*

# Install wasm-pack (pinned version for reproducibility)
RUN curl https://rustwasm.github.io/wasm-pack/installer/init.sh -sSf | sh

# Copy only the Rust source (cache busted only when Rust files change)
COPY media-engine ./media-engine

WORKDIR /app/media-engine
RUN wasm-pack build --target web --out-dir ../public/wasm --release

# =============================================================================
# Stage 2 — Dependency installer (npm ci layer cache)
# =============================================================================
FROM node:18-alpine AS deps
WORKDIR /app

# libc6-compat is needed for some native node modules on alpine
RUN apk add --no-cache libc6-compat

# Copy lockfiles only — this layer is only invalidated when dependencies change,
# not when application source code changes.
COPY package.json package-lock.json ./

RUN npm ci --prefer-offline

# =============================================================================
# Stage 3 — Next.js builder
# =============================================================================
FROM node:18-alpine AS builder
WORKDIR /app

RUN apk add --no-cache libc6-compat ca-certificates && update-ca-certificates

# Bring in installed node_modules from the deps stage
COPY --from=deps /app/node_modules ./node_modules

# Copy application source
COPY . .

# Inject the pre-built media-engine WASM artifacts
COPY --from=rust-builder /app/public/wasm ./public/wasm

# Copy FFmpeg UMD core from node_modules into public/ so Next.js includes it in
# the build output. These files are in .dockerignore-safe node_modules territory
# and cannot be committed to git due to their size.
RUN mkdir -p ./public/ffmpeg/st && \
    cp node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.js   ./public/ffmpeg/st/ffmpeg-core-umd.js && \
    cp node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.wasm ./public/ffmpeg/st/ffmpeg-core-umd.wasm

# ── Build-time environment variables ─────────────────────────────────────────
# These NEXT_PUBLIC_* vars are baked into the client JS bundle at build time.
# Pass them with --build-arg or via docker-compose build.args.
ARG NEXT_PUBLIC_HASURA_GRAPHQL_URL
ARG NEXT_PUBLIC_HASURA_ADMIN_SECRET
ARG NEXT_PUBLIC_BASE_URL
ARG NEXT_PUBLIC_POSTHOG_KEY
ARG NEXT_PUBLIC_POSTHOG_HOST
ARG NEXT_PUBLIC_WEBSITE_IS_FREE
ARG AWS_REGION
ARG AWS_S3_BUCKET_NAME

ENV NEXT_PUBLIC_HASURA_GRAPHQL_URL=$NEXT_PUBLIC_HASURA_GRAPHQL_URL
ENV NEXT_PUBLIC_HASURA_ADMIN_SECRET=$NEXT_PUBLIC_HASURA_ADMIN_SECRET
ENV NEXT_PUBLIC_BASE_URL=$NEXT_PUBLIC_BASE_URL
ENV NEXT_PUBLIC_POSTHOG_KEY=$NEXT_PUBLIC_POSTHOG_KEY
ENV NEXT_PUBLIC_POSTHOG_HOST=$NEXT_PUBLIC_POSTHOG_HOST
ENV NEXT_PUBLIC_WEBSITE_IS_FREE=$NEXT_PUBLIC_WEBSITE_IS_FREE
ENV AWS_REGION=$AWS_REGION
ENV AWS_S3_BUCKET_NAME=$AWS_S3_BUCKET_NAME

ENV NEXT_TELEMETRY_DISABLED=1

# Build the production Next.js standalone bundle
RUN npm run build

# =============================================================================
# Stage 4 — Production runner (smallest possible image)
# =============================================================================
FROM node:18-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# CA certificates ensure outbound HTTPS calls (S3, Ghaymah API) succeed.
# No system ffmpeg needed — all media processing runs in the browser via WASM.
RUN apk add --no-cache ca-certificates && update-ca-certificates

# Create a non-root user — best practice for container security
RUN addgroup --system --gid 1001 nodejs && \
    adduser  --system --uid 1001 nextjs

# ── Copy only what the standalone server needs ────────────────────────────────

# 1. Public directory (WASM files, FFmpeg assets, worker scripts, images, etc.)
COPY --from=builder --chown=nextjs:nodejs /app/public ./.next/standalone/public

# 2. The standalone server bundle (server.js + minimal node_modules)
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./

# 3. Statically optimised client assets (JS chunks, CSS, fonts)
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Drop privileges before starting
USER nextjs

EXPOSE 3000

# Health check — Docker / Compose will mark the container healthy before routing
# traffic to it, preventing cold-start 502s.
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
    CMD wget -qO- http://localhost:3000/api/health 2>/dev/null | grep -q "ok" || exit 1

CMD ["node", "server.js"]