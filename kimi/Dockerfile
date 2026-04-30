# Stage 1: Builder
FROM golang:1.23-alpine AS builder

WORKDIR /app

# Install build dependencies (git for fetching modules)
RUN apk add --no-cache git

# Copy dependency files
COPY go.mod go.sum ./
RUN go mod download

# Copy source code
COPY . .

# Build the binary
# -o kimi-api: Output filename
# ./cmd/api: Main package path
RUN go build -o kimi-api ./cmd/api

# Stage 2: Runtime
FROM alpine:latest

WORKDIR /app

# Install runtime dependencies
# - redis: The in-container data store
# - bash: For the start script
# - ca-certificates: For HTTPS calls (AWS/OpenAI)
RUN apk add --no-cache redis bash ca-certificates

# Copy the binary from the builder stage
COPY --from=builder /app/kimi-api .

# Copy the startup script
COPY start.sh .

# Make the script executable
RUN chmod +x start.sh

# Expose the API port
EXPOSE 8082

# Set the entrypoint to the startup script
CMD ["./start.sh"]
