# Stage 1: Builder
FROM golang:1.23-alpine AS builder

# Install SSL ca-certificates (essential for S3/Wasabi HTTPS)
RUN apk update && apk add --no-cache ca-certificates git

WORKDIR /app

# Copy go mod and sum files
COPY go.mod go.sum ./
RUN go mod download

# Copy source code
COPY . .

# Build the binary
# CGO_ENABLED=0: Disable CGO for static binaries (required for scratch)
# -ldflags="-s -w": Strip DWARF and symbol table to reduce binary size
RUN CGO_ENABLED=0 GOOS=linux go build -ldflags="-s -w" -o api-server ./cmd/api

# Stage 2: Runner (Distroless/Scratch)
FROM scratch

# Copy SSL certificates from builder
COPY --from=builder /etc/ssl/certs/ca-certificates.crt /etc/ssl/certs/

# Copy the binary from builder
COPY --from=builder /app/api-server /api-server

# Copy .env file for configuration (injected)
COPY .env .env

# Expose the application port
EXPOSE 8080

# Command to run the binary
CMD ["/api-server"]
