# ==========================================
# Stage 1: Rust Builder (WASM Compilation)
# ==========================================
FROM rust:slim-bookworm AS rust-builder
WORKDIR /app

# Install curl to download wasm-pack and build dependencies to prevent compilation hangs
RUN apt-get update && apt-get install -y curl build-essential pkg-config libssl-dev && rm -rf /var/lib/apt/lists/*

# Install wasm-pack (follow redirects and verify binary so failed downloads are never cached)
ENV PATH="/root/.cargo/bin:${PATH}"
RUN curl -fsSL https://drager.github.io/wasm-pack/installer/init.sh | sh \
    && wasm-pack --version

# Copy Rust Source
COPY media-engine ./media-engine

# Build WASM
WORKDIR /app/media-engine
RUN wasm-pack build --target web --out-dir ../public/wasm --release

# ==========================================
# Stage 2: Node.js Builder (Next.js Build)
# ==========================================
FROM node:20-slim AS builder
WORKDIR /app

# Install CA certs
RUN apt-get update && apt-get install -y ca-certificates && update-ca-certificates && rm -rf /var/lib/apt/lists/*

# Install Dependencies
COPY package.json package-lock.json ./
RUN npm config set fetch-retries 10 \
    && npm config set fetch-retry-mintimeout 20000 \
    && npm config set fetch-retry-maxtimeout 180000 \
    && npm config set fetch-timeout 300000 \
    && npm config set maxsockets 5
RUN --mount=type=cache,target=/root/.npm \
    npm install --no-audit --no-fund || \
    npm install --no-audit --no-fund

# Copy Source Code
COPY . .

# Copy Built WASM from Rust Stage
COPY --from=rust-builder /app/public/wasm ./public/wasm

# Build Arguments
ARG NEXT_PUBLIC_HASURA_GRAPHQL_URL
ARG NEXT_PUBLIC_BASE_URL
ARG NEXT_PUBLIC_POSTHOG_KEY
ARG NEXT_PUBLIC_POSTHOG_HOST
ARG NEXT_PUBLIC_WEBSITE_IS_FREE
ARG NEXT_PUBLIC_AWS_S3_BUCKET_NAME
ARG NEXT_PUBLIC_AWS_REGION
ARG NEXT_PUBLIC_AWS_S3_ENDPOINT

ENV NEXT_PUBLIC_HASURA_GRAPHQL_URL=$NEXT_PUBLIC_HASURA_GRAPHQL_URL
ENV NEXT_PUBLIC_BASE_URL=$NEXT_PUBLIC_BASE_URL
ENV NEXT_PUBLIC_POSTHOG_KEY=$NEXT_PUBLIC_POSTHOG_KEY
ENV NEXT_PUBLIC_POSTHOG_HOST=$NEXT_PUBLIC_POSTHOG_HOST
ENV NEXT_PUBLIC_WEBSITE_IS_FREE=$NEXT_PUBLIC_WEBSITE_IS_FREE
ENV NEXT_PUBLIC_AWS_S3_BUCKET_NAME=$NEXT_PUBLIC_AWS_S3_BUCKET_NAME
ENV NEXT_PUBLIC_AWS_REGION=$NEXT_PUBLIC_AWS_REGION
ENV NEXT_PUBLIC_AWS_S3_ENDPOINT=$NEXT_PUBLIC_AWS_S3_ENDPOINT

ENV NEXT_TELEMETRY_DISABLED=1

# Copy FFmpeg UMD WASM from node_modules (not committed to git, must be copied at build time)
RUN mkdir -p ./public/ffmpeg/st && \
    cp node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.js ./public/ffmpeg/st/ffmpeg-core-umd.js && \
    cp node_modules/@ffmpeg/core/dist/umd/ffmpeg-core.wasm ./public/ffmpeg/st/ffmpeg-core-umd.wasm

# Build Next.js app
RUN npm run build

# ==========================================
# Stage 3: Production Runner
# ==========================================
FROM node:20-slim AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

# Install FFmpeg (Required for audio processing) and CA certs
RUN apt-get update && apt-get install -y ffmpeg ca-certificates && update-ca-certificates && rm -rf /var/lib/apt/lists/*

# Setup User
RUN groupadd --system --gid 1001 nodejs
RUN useradd --system --uid 1001 nextjs

# Copy Public Assets
# Copy Public Assets
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

# Copy Standalone Build
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

# Set Permissions
USER nextjs

EXPOSE 3000

CMD ["node", "server.js"]