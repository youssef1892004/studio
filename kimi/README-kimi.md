# Kimi API

## 1. Project Overview

**Kimi API** is a high-performance, asynchronous microservice designed for automated video transcription execution and AI-driven analysis. It serves as the intelligent core of a larger video processing pipeline, bridging the gap between raw media ingestion and actionable insights.

The system accepts transcription job requests, manages their lifecycle through a robust queuing system, interacts with third-party AI providers (OpenAI/Ghaymah) to analyze transcripts, and securely stores the results.

### Key Capabilities
- **Asynchronous Processing**: Decoupled ingestion and processing using a Redis-backed job queue.
- **AI Integration**: Seamless integration with OpenAI-compatible APIs (specifically Ghaymah) for transcript analysis.
- **Scalable Architecture**: Worker-pool pattern allowing horizontal scaling of processing power.
- **Cloud-Native Storage**: Native integration with AWS S3 for secure, scalable object storage.
- **Resilient State Management**: Real-time job status tracking and persistence via Redis.

---

## 2. Architecture Overview

Kimi API follows a **Service-Oriented Architecture (SOA)** with an **Event-Driven** core. It is designed as a modular monolith that can easily be decomposed into independent services if required.

### Architectural Patterns
- **Producer-Consumer**: The API acts as a producer, pushing jobs to a queue; the Worker acts as a consumer, processing them.
- **Shared State**: Redis is used as the single source of truth for job status and ephemeral queue data.
- **Stateless Compute**: The application containers are stateless, relying on external services (Redis, S3) for persistence.

### Request Lifecycle
1.  **Ingestion**: Client sends a `POST /internal/process` request with a Job ID and S3 Transcript URL.
2.  **Queueing**: The API validates the request, creates a Job record in Redis (`queued`), and pushes the Job ID to the `queue:kimi` list.
3.  **Processing**: A background worker pops the Job ID, updates status to `processing`.
4.  **Execution**:
    -   Downloads the transcript from S3.
    -   Sends the transcript to the AI provider (Ghaymah).
    -   Receives the analysis result.
    -   Uploads the result to S3.
5.  **Completion**: Worker updates Redis with status `done` and the S3 URL of the result.
6.  **Retrieval**: Client polls `GET /ai/status/{job_id}`. If done, the API generates a pre-signed S3 URL for secure access to the result.

### System Diagram

```mermaid
graph TD
    Client[Client Service] -->|POST /internal/process| API[Kimi API]
    Client -->|GET /ai/status| API
    
    subgraph "Kimi Service"
        API -->|Enqueue| Redis[(Redis)]
        Worker[Background Worker] -->|Dequeue| Redis
        Worker -->|Update Status| Redis
    end
    
    Worker -->|Download Transcript| S3[(AWS S3)]
    Worker -->|Analyze Text| AI[Ghaymah AI Platform]
    Worker -->|Upload Result| S3
```

---

## 3. System Components

The application is structured into clearly defined packages within `internal/`, enforcing separation of concerns.

### `cmd/api`
-   **Purpose**: Application entry point.
-   **Responsibilities**:
    -   Loads configuration.
    -   Initializes dependencies (Redis, S3, AI Client, Logger).
    -   Starts the Worker Pool.
    -   Configures the HTTP Router.
    -   Handles graceful shutdown.

### `internal/handler`
-   **Purpose**: HTTP Interface.
-   **Key Files**: `ingest.go`
-   **Responsibilities**:
    -   Validates incoming requests.
    -   Interacts with the Store to create/retrieve jobs.
    -   Generates pre-signed URLs for secure data access.

### `internal/worker`
-   **Purpose**: Background processing engine.
-   **Key Files**: `worker.go`
-   **Responsibilities**:
    -   Manages a pool of concurrent goroutines.
    -   Orchestrates the fetch-analyze-store workflow.
    -   Handles error states and retries (basic).

### `internal/store`
-   **Purpose**: Data persistence layer.
-   **Key Files**: `redis.go`
-   **Responsibilities**:
    -   Abstracts Redis operations.
    -   Manages Job serialization/deserialization.
    -   Handles atomic queue operations (`RPush`, `BLPop`).

### `internal/storage`
-   **Purpose**: Object storage abstraction.
-   **Key Files**: `s3.go`
-   **Responsibilities**:
    -   Manages S3 uploads and downloads.
    -   Generates Presigned URLs.
    -   Parses S3 URIs (supports `s3://` and `https://` schemes).

### `internal/ai`
-   **Purpose**: AI Service Adapter.
-   **Key Files**: `client.go`
-   **Responsibilities**:
    -   Wraps the OpenAI client library.
    -   Constructs prompts and context for the AI model.
    -   Parses AI responses.

---

## 4. Infrastructure & Deployment

### Dependencies
-   **Runtime**: Go 1.23+ (Alpine Linux in Docker)
-   **Database**: Redis 7+ (Persistence & Queue)
-   **Storage**: AWS S3 (or S3-compatible storage like MinIO/Wasabi)
-   **AI**: OpenAI-compatible API (Ghaymah)

### Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | HTTP Server Port | `8080` |
| `REDIS_URL` | Redis connection string | `localhost:6379` |
| `AWS_REGION` | AWS Region | `us-east-1` |
| `AWS_BUCKET` | S3 Bucket Name | - |
| `AWS_ACCESS_KEY` | AWS Access Key ID | - |
| `AWS_SECRET_KEY` | AWS Secret Access Key | - |
| `GHAYMAH_API_KEY` | API Key for AI Service | - |
| `GHAYMAH_BASE_URL` | Base URL for AI Service | `https://genai.ghaymah.systems` |
| `GHAYMAH_MODEL` | Model ID to use | `Kimi-K2-Instruct` |
| `WORKER_CONCURRENCY`| Number of concurrent workers | `3` |
| `DEBUG_MODE` | Enable detailed logging | `false` |

### Docker Setup
The project uses a multi-stage `Dockerfile` to optimize image size and security.
-   **Builder Stage**: Compiles the binary using `golang:1.23-alpine`.
-   **Runtime Stage**: Uses a minimal `alpine:latest` image, installs runtime deps (`ca-certificates`, `redis` client), and runs as a non-root user (recommended practice).

### CI/CD
*Currently configured for local development and manual deployment via `start.sh`.*

---

## 5. API Documentation

### 1. Submit Job
Initiates the AI analysis process for a transcription.

-   **Endpoint**: `POST /internal/process`
-   **Content-Type**: `application/json`

**Request Body:**
```json
{
  "job_id": "uuid-v4-string",
  "transcript_s3_url": "s3://my-bucket/transcripts/video-123.json"
}
```

**Responses:**
-   `200 OK`: Job successfully enqueued.
-   `400 Bad Request`: Missing ID or URL.
-   `500 Internal Server Error`: Redis failure.

### 2. Get Job Status
Polled by the client to check progress and retrieve results.

-   **Endpoint**: `GET /ai/status/{job_id}`
-   **Parameters**:
    -   `job_id`: The ID of the job to check.
    -   `debug`: (Optional) Set to `true` or `transcript` for debugging info.

**Response (Success):**
```json
{
  "job_id": "uuid-v4-string",
  "status": "done",
  "result_s3_url": "https://s3.amazonaws.com/...",
  "completed_at": "2023-10-27T10:00:00Z"
}
```

**Response (Processing):**
```json
{
  "job_id": "uuid-v4-string",
  "status": "processing"
}
```

---

## 6. Data Layer

### Redis Schema
Redis is used for both the queue and the state store.

-   **Job State**: `job:{job_id}`
    -   Type: `String` (JSON serialized `models.Job`)
    -   TTL: 24 Hours
-   **Work Queue**: `queue:kimi`
    -   Type: `List`
    -   Values: `job_id`

### Storage Lifecycle
1.  **Input**: Transcripts are read from S3.
2.  **Output**: AI results are written to `ai-results/{job_id}.json` in S3.
3.  **Access**: Pre-signed URLs share access securely without exposing bucket credentials.

---

## 7. Asynchronous & Background Processing

-   **Concurrency**: usage of Go channels and goroutines via `sync.WaitGroup`. Controlled by `WORKER_CONCURRENCY`.
-   **Blocking Queue**: Workers use `BLPop` to efficiently wait for new jobs without busy-waiting.
-   **Graceful Shutdown**: The system uses `context.Context` to signal workers to finish current tasks before shutting down.

---

## 8. Security Model

-   **Transport Security**: All external communication (AWS, AI Provider) happens over HTTPS.
-   **Access Control**:
    -   The API does not implement internal auth; it assumes it is running within a private network (VPC).
    -   External access to data is controlled via **AWS S3 Presigned URLs**, ensuring temporary, scoped access.
-   **Secrets**: All sensitive credentials are injected via Environment Variables; none are hardcoded.

---

## 9. Observability & Monitoring

-   **Logging**: High-performance structured logging using **Uber Zap**. Logs include context (job_id, worker_id) for easier debugging.
-   **Health Check**: Basic `/health` endpoint for load balancers.

---

## 10. Performance Characteristics

-   **Throughput**: Dependent on `WORKER_CONCURRENCY` and the latency of the external AI provider.
-   **Latency**: API response time for enqueueing is sub-millisecond (Redis RTT). processing time is dominantly I/O bound (S3 download + AI Inference).
-   **Safety**: The use of `BLPop` ensures fair distribution of work among workers.

---

## 11. Testing Strategy

*Current Status: No automated tests detected.*

**Recommended Strategy:**
-   **Unit Tests**: Mock `store` and `storage` interfaces to test `worker` logic.
-   **Integration Tests**: Run against a local Redis and MinIO container to verify the full flow.

---

## 12. Design Decisions & Tradeoffs

-   **Redis vs SQL**: Redis was chosen for speed and simplicity. The ephemeral nature of the job status (24h TTL) fits a cache/KV store better than a relational DB.
-   **S3 for Payloads**: Redis only stores references (URLs), while heavy data stays in S3. This keeps Redis memory usage constant regardless of transcript size.
-   **In-Memory Worker Pool**: Simpler than deploying a separate worker service, but couples scaling of API and Workers. If CPU load becomes an issue, the worker logic should be extracted to a separate service.
