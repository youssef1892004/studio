# Video-to-Text Transcription Service

## 1. Project Overview

The **Video-to-Text Transcription Service** is a high-performance, distributed system designed to transcribe large video and audio files into text. It leverages OpenAI's Whisper model (via `whisper.cpp`) to provide accurate, multi-language transcription. The system is architected for scalability, fault tolerance, and efficient processing of long-duration media by splitting content into manageable segments.

### Key Capabilities
- **Distributed Processing**: Decomposes large files into smaller chunks for parallel processing.
- **High Performance**: Uses `whisper.cpp` for optimized, hardware-accelerated inference.
- **Resilience**: Implements retry logic, dead letter queues (DLQ), and graceful failure handling.
- **Scalability**: Worker-based architecture allows independent scaling of splitters and transcribers.
- **Observability**: Prometheus metrics, structured logging (Zap), and health checks.

## 2. Architecture Overview

The system follows a **Microservices-based Worker Pattern**, orchestrated by Redis and deployed as a cohesive unit (Monolith-in-Container) for simplified deployment, though components are logically decoupled.

### System Interaction Flow
1.  **Ingest**: Client submits a job via the **Gateway**.
2.  **Queue**: Job is validated and pushed to the `queue:splitter` in Redis.
3.  **Split**: **Splitter Worker** picks up the job, downloads media from S3, splits it into 5-minute chunks using FFmpeg, and enqueues tasks to `queue:transcriber`.
4.  **Transcribe**: **Transcriber Workers** process chunks in parallel using the Whisper CLI, generating JSON transcripts.
5.  **Aggregate**: Once all chunks are processed, the **Aggregator** merges the results, uploads the final JSON to S3, and triggers webhooks.

### Data Flow Diagram
```mermaid
graph LR
    Client[Client] -->|POST /internal/ingest| Gateway[Gateway API]
    Gateway -->|RPUSH| Redis[Redis Queue]
    Redis -->|BLPOP| Splitter[Splitter Worker]
    Splitter -->|Download| S3_Source[S3 Source]
    Splitter -->|Split & Enqueue| Redis
    Redis -->|BLPOP| Transcriber[Transcriber Worker]
    Transcriber -->|Exec| Whisper[Whisper CLI]
    Transcriber -->|JSON| LocalDisk[Ephemeral Disk]
    Transcriber -->|Check Completion| Redis
    Transcriber -->|Trigger| Aggregator[Aggregator]
    Aggregator -->|Merge| LocalDisk
    Aggregator -->|Upload| S3_Dest[S3 Destination]
    Aggregator -->|Callback| Webhook[External Webhook]
```

## 3. System Components

### Gateway (`cmd/gateway`)
- **Purpose**: Entry point for internal services to submit transcription jobs.
- **Key Responsibilities**:
    - Validates Input (S3 Key format).
    - Creates Job Manifest in Redis.
    - Exposes Prometheus Metrics (`/metrics`) and Health Check (`/health`).
- **Endpoints**: `POST /internal/ingest`

### Splitter Worker (`cmd/splitter`, `internal/worker/splitter.go`)
- **Purpose**: Prepares media for parallel transcription.
- **Key Responsibilities**:
    - Monitors `queue:splitter`.
    - Streams media from S3.
    - Uses **FFmpeg** to split audio/video into fixed-duration segments (default: 300s).
    - Stores segment metadata in Redis.
    - Enqueues individual segment tasks to `queue:transcriber`.

### Transcriber Worker (`cmd/transcriber`, `internal/worker/transcriber.go`)
- **Purpose**: Core inference engine.
- **Key Responsibilities**:
    - Monitors `queue:transcriber`.
    - Wrapper around `whisper-main` (C++ binary).
    - Parses Whisper's JSON output.
    - Handles retries and pushes failed tasks to `queue:dlq`.
    - Triggers Aggregation upon job completion.

### Aggregator (`internal/aggregator`)
- **Purpose**: Result compilation and finalization.
- **Key Responsibilities**:
    - Validates all segments are present.
    - Merges segment JSONs into a single transcript.
    - Uploads result to S3 (`transcripts/{job_id}.json`).
    - Sends completion callbacks (Kimi AI Webhook) and cleanup requests (Upload Service).

## 4. Infrastructure & Deployment

### Runtime Requirements
- **OS**: Linux (Debian Bookworm based Docker image)
- **Dependencies**:
    - `ffmpeg`: For media splitting.
    - `redis-server`: For queue and state management.
    - `whisper-main`: Compiled binary from `whisper.cpp`.
    - `model.bin`: Whisper model weights (e.g., `ggml-medium.bin`).

### Docker Configuration
The `Dockerfile` employs a multi-stage build:
1.  **Builder**: Compiles `whisper.cpp` and Go binaries (`gateway`, `splitter`, `transcriber`).
2.  **Runtime**: Minimal Debian image with supervisor to manage processes.

### Environment Variables
| Variable | Description | Default / Example |
|----------|-------------|-------------------|
| `PORT` | Gateway Port | `8080` |
| `REDIS_URL` | Redis Connection String | `redis://127.0.0.1:6379/0` |
| `AWS_REGION` | AWS Region | `us-east-1` |
| `S3_BUCKET` | S3 Bucket for storage | `my-bucket` |
| `WHISPER_CLI_PATH` | Path to Whisper binary | `/app/whisper-main` |
| `WHISPER_MODEL_PATH` | Path to Model file | `/app/model.bin` |
| `INTERNAL_API_SECRET` | Secret for service-to-service auth | `secret123` |
| `KIMI_WEBHOOK_URL` | Callback URL for AI processing | `http://kimi-ai/webhook` |
| `UPLOAD_SERVICE_URL` | URL to clean up source files | `http://upload-service` |

## 5. API Documentation

### Ingest Endpoint
**URL**: `POST /internal/ingest`
**Auth**: Headers `X-Internal-Secret: <INTERNAL_API_SECRET>`

**Request Body**:
```json
{
  "id": "job_12345",
  "url": "uploads/video.mp4",
  "size": 10485760,
  "duration": "10m"
}
```

**Response**:
```json
{
  "job_id": "job_12345"
}
```

## 6. Data Layer (Redis)

Redis is used for both **Queueing** and **State Management**.

### Key Schema
- **Job Manifest** (`Hash`): `job:{id}`
    - `status`: `QUEUED` | `PROCESSING` | `COMPLETED` | `FAILED`
    - `total_segments`: Integer
    - `processed_segments`: Integer
    - `s3_key`: Source file path
- **Queues** (`List`):
    - `queue:splitter`: Job IDs waiting for split.
    - `queue:transcriber`: Segment tasks (`{"job_id": "...", "segment_index": 0, ...}`).
    - `queue:dlq`: Dead Letter Queue for failed tasks.

## 7. Asynchronous Processing

- **Concurrency**: Controlled via `MaxConcurrency` config (defaults to number of CPU cores).
- **Retry Strategy**: Transcriber retries 3 times with exponential backoff before moving to DLQ.
- **Idempotency**: Redis atomic increments ensure segment processing is tracked accurately. Completion check is safe to run multiple times.

## 8. Security

- **Authentication**: Internal API calls are protected by a shared secret (`INTERNAL_API_SECRET` via `X-Internal-Secret` header).
- **Input Validation**: Strict regex validation on S3 keys to prevent traversal attacks.
- **Isolation**: Docker container runs with non-privileged user (recommended for prod).

## 9. Observability

- **Logs**: JSON structured logging via `go.uber.org/zap`.
- **Metrics**: Prometheus exporter at `/metrics`. Tracks:
    - HTTP Request duration/status.
    - Queue lengths (via external exporters/custom metrics).
    - Worker processing time.

## 10. Performance & Optimization

- **Chunking**: Splitting files enables parallel transcription, significantly reducing wall-clock time for long videos.
- **Local Disk**: Intermediate chunks are stored on ephemeral disk (`/tmp` or similar) to avoid S3 round-trip latency during transcription.
- **Model Loading**: The Whisper model is loaded into memory for each CLI execution. *Note: Future optimization could involve a persistent server-mode for Whisper to avoid reload overhead.*

## 11. Testing

- **Unit Tests**: Go standard library testing. Run via `go test ./...`.
- **Integration Tests**: `test_api.ps1` script performs end-to-end ingest testing against a running instance.
