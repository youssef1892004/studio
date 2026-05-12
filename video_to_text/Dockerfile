# Stage 1: Builder
FROM golang:1.24-bookworm AS builder

# Install build dependencies
RUN apt-get update && apt-get install -y \
    cmake \
    g++ \
    git \
    make \
    curl \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /build

# 1. Build whisper.cpp
# Clone repo
RUN git clone https://github.com/ggerganov/whisper.cpp.git
WORKDIR /build/whisper.cpp
# Build main example (whisper-cli)
# CMake
RUN cmake -B build && cmake --build build --config Release
# Copy the built binary to a known location
# Copy the built binary. Recent versions use 'whisper-cli', older use 'main'.
# The error "binary 'whisper-main' is deprecated" suggests the 'main' target might be the deprecated one or we named it poorly.
# We will try to copy 'whisper-cli' first, which is the new standard.
RUN cp build/bin/whisper-cli /build/whisper-main || cp build/bin/main /build/whisper-main

# 2. Download Whisper Model (Medium for better multi-language/Arabic support)
WORKDIR /build
RUN curl -L https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-medium.bin -o model.bin

# 2.5 Gather all shared libraries to a single directory
# This handles variations in where cmake puts libwhisper.so, libggml.so, etc.
RUN mkdir -p /build/libs && \
    find /build/whisper.cpp -name "*.so*" -exec cp {} /build/libs/ \; || true

# 3. Build Go Applications
WORKDIR /app
# Copy go.mod/sum first to cache deps
COPY go.mod go.sum ./
RUN go mod download

# Copy source code
COPY . .

# Build binaries
RUN go build -o /build/gateway ./cmd/gateway
RUN go build -o /build/splitter ./cmd/splitter
RUN go build -o /build/transcriber ./cmd/transcriber

# Stage 2: Runtime
FROM debian:bookworm-slim

# Install runtime dependencies
# redis-server: for caching/queue
# ffmpeg: for splitter
# supervisor: to run multiple processes
# ca-certificates: for HTTPS (S3)
RUN apt-get update && apt-get install -y \
    redis-server \
    ffmpeg \
    supervisor \
    ca-certificates \
    libgomp1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy binaries and model from builder
COPY --from=builder /build/whisper-main /app/whisper-main

# Copy consolidated shared libraries
COPY --from=builder /build/libs/* /usr/lib/

COPY --from=builder /build/model.bin /app/model.bin
COPY --from=builder /build/gateway /app/gateway
COPY --from=builder /build/splitter /app/splitter
COPY --from=builder /build/transcriber /app/transcriber

# Copy supervisord config
COPY supervisord.conf /etc/supervisor/conf.d/supervisord.conf

# Create directory for output and logs
RUN mkdir -p /app/transcriptions /var/log/supervisor

# Expose Gateway Port
EXPOSE 8080

# Environment variables with sensible defaults & Baked-in Secrets (User Request)
# REDIS_URL will be set to localhost by supervisord config
ENV PORT=8080
ENV WHISPER_CLI_PATH=/app/whisper-main
ENV WHISPER_MODEL_PATH=/app/model.bin
ENV OUTPUT_DIR=/app/transcriptions
ENV MAX_CONCURRENCY=1

# Baked-in Credentials
# Runtime Environment variables should be passed at runtime via --env-file
ENV ENVIRONMENT=prod

# Start Supervisor
CMD ["/usr/bin/supervisord"]
