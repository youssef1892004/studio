# Upload API Service

A high-performance, streaming upload service designed to ingest large video files (up to 5GB) with minimal memory footprint. Built with Go, this service streams data directly to S3-compatible storage and triggers downstream processing via the Transcript API.

## 1. Project Overview

The **Upload API** serves as the ingestion gateway for the video processing pipeline. It solves the problem of handling massive file uploads reliably without exhausting server memory.

**Key Capabilities:**
*   **Streaming Uploads:** Pipes incoming multipart streams directly to object storage (S3/Wasabi) using `io.Reader`, avoiding full-file buffering in RAM.
*   **Content Validation:** Strictly enforces file types (MP4, MOV) via magic number inspection (first 512 bytes), not just file extensions.
*   **Robust Architecture:** Implements graceful shutdowns to allow in-flight uploads to complete during deployments.
*   **Security:** Rate limiting, correlation IDs, and internal secret protection for administrative actions.

## 2. Architecture Overview

### Architectural Style
The service follows a **Clean Architecture** pattern in Go, separating concerns into:
*   **Handler Layer (`internal/handler`)**: HTTP transport logic.
*   **Service/Business Logic**: Embedded within handlers and clients.
*   **Storage Layer (`internal/storage`)**: S3 implementation.
*   **Client Layer (`internal/client`)**: Communication with external Transcript API.

### Request Lifecycle (`POST /upload`)
1.  **Request Arrival**: Request hits `middleware` (Correlation ID -> Rate Limiter).
2.  **Validation**: Header checks and multipart boundary parsing.
3.  **Stream Inspection**: The first 512 bytes are read to verify the file signature (Magic Numbers).
4.  **Re-Stitching**: The header buffer is stitched back with the remaining stream using `io.MultiReader`.
5.  **Streaming & Counting**: The data is streamed to S3 via `internal/storage`, wrapped in a `SizeReader` to track bytes in real-time.
6.  **Triggering**: Upon successful upload, the service calls the **Transcript API** (`POST /internal/ingest`) to start processing.
7.  **Response**: Returns 201 Created with the File ID and S3 URL.

### Data Flow Diagram
```mermaid
sequenceDiagram
    participant User
    participant UploadAPI
    participant S3 as Object Storage
    participant TranscriptAPI

    User->>UploadAPI: POST /upload (Multipart MP4)
    UploadAPI->>UploadAPI: Validate Magic Bytes
    UploadAPI->>S3: Stream PutObject (Multipart)
    S3-->>UploadAPI: 200 OK (S3 URL)
    UploadAPI->>TranscriptAPI: POST /internal/ingest (Metadata)
    TranscriptAPI-->>UploadAPI: 200 OK
    UploadAPI-->>User: 201 Created (ID, URL)
```

## 3. System Components

### 3.1. Upload Handler (`internal/handler/upload.go`)
*   **Purpose**: Manages the upload lifecycle.
*   **Key Logic**:
    *   Uses `http.MaxBytesReader` to enforce the global 5GB limit.
    *   Iterates multipart parts to find the `file` field.
    *   Generates a UUID-based key: `uploads/{uuid}.mp4`.
    *   Calculates throughput (MB/s) for logging.

### 3.2. Delete Handler (`internal/handler/delete.go`)
*   **Purpose**: Allows administrative deletion of files.
*   **Security**: Protected by `RequireInternalSecret` middleware.
*   **Route**: `DELETE /files/{key...}` (Uses Go 1.23 wildcard matching).

### 3.3. Storage Service (`internal/storage/s3.go`)
*   **Purpose**: Wraps AWS SDK v2.
*   **Configuration**:
    *   Uses `manager.Uploader` for concurrent multipart uploads.
    *   Optimized part size (20MB) and concurrency (5) for large files.
    *   Supports custom endpoints (e.g., Wasabi) via `AWS_ENDPOINT`.

### 3.4. Middleware (`internal/middleware`)
*   **Rate Limiter**: Token bucket algorithm (10 req/sec, burst 20).
*   **Correlation ID**: Injects `X-Request-ID` into context and logs.
*   **Auth**: Validates `X-Internal-Secret` for protected routes.

## 4. Infrastructure & Deployment

### Runtime Requirements
*   **Go**: 1.23+
*   **Object Storage**: S3 or compatible (Wasabi, MinIO).
*   **Network**: Outbound access to S3 and Transcript API.

### Environment Variables
| Variable | Description | Required | Example |
| :--- | :--- | :---: | :--- |
| `PORT` | Server listening port | Yes | `8080` |
| `ENV` | Environment name (dev/prod) | No | `dev` |
| `AWS_REGION` | AWS Region | Yes | `us-east-1` |
| `AWS_BUCKET` | S3 Bucket Name | Yes | `my-video-bucket` |
| `AWS_ACCESS_KEY_ID` | AWS Credentials | Yes | `AKIA...` |
| `AWS_SECRET_ACCESS_KEY` | AWS Credentials | Yes | `...` |
| `AWS_ENDPOINT` | Custom S3 Endpoint (for Wasabi) | No | `https://s3.wasabisys.com` |
| `TRANSCRIPT_API_URL` | URL of the Transcript Service | Yes | `http://transcript-api:8000` |
| `INTERNAL_API_SECRET` | Secret for inter-service auth | Yes | `super-secret-key` |
| `SHUTDOWN_TIMEOUT` | Grace period for active uploads | No | `10m` |

### Docker Setup
The project uses a **multi-stage build** to produce a minimal, secure image.
1.  **Builder**: `golang:1.23-alpine` compiles the binary with `CGO_ENABLED=0` and `-ldflags="-s -w"` (strips symbols).
2.  **Runner**: `scratch` (empty image).
    *   Copies CA certificates for SSL.
    *   Copies the binary.
    *   Resulting image size is extremely small (~15MB).

**Building & Running:**
```bash
docker build -t upload-api .
docker run -p 8080:8080 --env-file .env upload-api
```

## 5. API Documentation

### 5.1. Upload Video
**Endpoint**: `POST /upload`
**Content-Type**: `multipart/form-data`

**Parameters:**
*   `file`: The video file (MP4 or MOV).

**Success Response (201 Created):**
```json
{
  "id": "uploads/550e8400-e29b-41d4-a716-446655440000.mp4",
  "url": "https://s3.wasabisys.com/bucket/uploads/...",
  "size": 10485760,
  "duration": "10.5s" // Upload duration, not video length
}
```

### 5.2. Delete File (Admin)
**Endpoint**: `DELETE /files/{key...}`
**Headers**:
*   `X-Internal-Secret`: `<INTERNAL_API_SECRET>`

**Success Response (204 No Content)**

### 5.3. Health Check
**Endpoint**: `GET /health`
**Success Response (200 OK)**

## 6. Observability & Monitoring

### Logging
*   **Structured Logs**: The application logs key events to stdout.
*   **Golden Signals**: Upload success logs include:
    *   Request ID (`X-Request-ID`)
    *   File Key
    *   Size (Bytes)
    *   Duration
    *   Throughput (MB/s)

**Example:**
```text
UPLOAD SUCCESS: uploads/abc.mp4 | RequestID: 123 | Size: 50MB | Time: 2s | Speed: 25.00 MB/s
```

### Metrics
*   **Rate Limiting**: Tracks requests per IP in memory.
*   **Performance**: Logs file upload throughput.

## 7. Design Decisions & Tradeoffs

### Streaming vs. buffering
*   **Decision**: We allow uploads up to 5GB.
*   **Tradeoff**: Buffering 5GB in memory is impossible for concurrent users.
*   **Solution**: We use `io.Pipe` and `io.Reader` wrapper interfaces (`SizeReader`) to pass the data through to the S3 SDK's `Manager`, which handles multipart chunking automatically. RAM usage remains constant regardless of file size (bound by buffer size, ~32KB + S3 Part buffers).

### Magic Number Validation
*   **Decision**: We do not trust file extensions.
*   **Implementation**: We eagerly read the first 512 bytes of the stream.
*   **Complexity**: This breaks the stream. We must use `io.MultiReader` to stitch the header bytes back onto the front of the stream before passing it to S3, ensuring the file is not corrupted.

### Graceful Shutdown
*   **Decision**: Videos take time to upload.
*   **Implementation**: `signal.Notify` and `context.WithTimeout`.
*   **Behavior**: When receiving SIGTERM, the server stops accepting *new* connections but waits (up to configured `SHUTDOWN_TIMEOUT`) for active uploads to finish.

## 8. Testing Strategy

*   **Unit Tests**: Located in `internal/handler/upload_test.go` and `middleware_test.go`.
*   **Manual Testing**: `cmd/test-upload` and `cmd/test-client` contain utilities to simulate client behavior.
