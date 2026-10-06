# Muejam Studio: Deep Technical Architecture Audit & AI Search Integration Analysis

> **Audit Target:** Muejam Studio (`e:\linux\studio\studo`)  
> **Status:** Pre-Phase 3 Discovery & Architectural Audit  
> **Date:** September 2026  
> **Scope:** Complete architectural mapping covering Assets, Storage, Timeline, Project Persistence, GraphQL, Export, AI Services, and Semantic Search Integration.  
> **Constraint:** Pure discovery only. No architectural modifications or implementation code.

---

## 1. Executive Summary

Muejam Studio is a web-based, cloud-native timeline video/audio editing application built primarily with **Next.js 15.5.25 (App Router)** and **React 18**, leveraging a dual export architecture combining client-side **WebCodecs hardware acceleration** (`mp4-muxer`) and **FFmpeg WASM**, backed by **Wasabi S3-compatible Object Storage** and a **Hasura GraphQL engine** interfacing with PostgreSQL.

The primary purpose of this audit is to understand how Muejam Studio currently manages assets and timeline data in order to plan the seamless integration of **Phase 3 Semantic Image Search (SigLIP)** without introducing breaking changes, database migrations, or redundant abstractions.

### Key Audit Findings:
1. **Asset Identity & Decoupling:** Assets are uniquely identified in Hasura by `Voice_Studio.Asset.id` (UUID) with storage paths keyed by Wasabi S3 URLs (`studio-uploads/${projectId}/${uuid}.${ext}`). However, the **Timeline (`TimelineItem`) does NOT store database `assetId`s**. Instead, timeline clips identify media exclusively through their direct URL (`item.content` and `item.url`).
2. **Timeline Ingestion:** Assets move into the timeline via a standardized handler `handleAddAsset` in `StudioPageClient.tsx`. This dynamically creates a `TimelineItem`, assigns a client-side UUID, computes auto-fit scaling, binds it to an active visual layer, and registers it into the undo/redo history.
3. **Export Manifest Parity:** The export pipeline (`buildExportManifest` in `ExportManifest.ts`) maps visual and audio clips to synthetic, deduplicated input sources (`asset_1`, `asset_2`). It operates directly on source URLs, making any valid HTTPS or local Blob URL immediately compatible with the renderer without database registration.
4. **Desktop / Tauri & Python Status:** The repository `e:\linux\studio\studo` is a Next.js web application. Neither Tauri/Rust desktop wrappers nor a Python backend exist inside this repository. An external Python service (`muejam-ai-search` located at `d:\معجم\muejam-ai-search`) implements FastAPI and SigLIP.
5. **Phase 3 Integration Opportunity:** Semantic search can integrate cleanly at the UI level (`UploadsPanel.tsx` / `MediaPanel.tsx`) by querying the external Python service over HTTP. When a user selects a search result, it can be passed directly to `handleAddAsset` as `{ url, type, width, height }`, achieving zero-friction timeline insertion, instant preview caching via `/api/asset-proxy`, and flawless export rendering without database schema modifications.

---

## 2. Repository Structure

```
e:\linux\studio\studo/
├── docs/                                # Technical documentation
│   └── architecture/                   # Architecture specs (composition-engine.md, audit)
├── media-engine/                        # Standalone Rust WebAssembly audio engine
│   ├── Cargo.toml                      # wasm-bindgen, symphonia, serde
│   └── src/                            # Audio decoding & playback in WASM
├── video_to_text/                       # Go-based distributed transcription microservice
│   ├── cmd/                            # Go entrypoints (gateway, splitter, transcriber)
│   ├── internal/worker/                # FFmpeg chunk splitter & Whisper CLI worker
│   ├── Dockerfile                      # Multi-stage container with whisper.cpp & ffmpeg
│   ├── supervisord.conf                # Worker process supervisor
│   └── README-video-to-text.md         # Video-to-text microservice architecture
├── public/                              # Static public assets and fonts
├── src/
│   ├── app/                            # Next.js 15 App Router pages & API routes
│   │   ├── api/
│   │   │   ├── asset-proxy/route.ts    # Streaming CORS & byte-range S3 proxy
│   │   │   ├── project/
│   │   │   │   ├── upload-asset/       # Wasabi S3 upload & Hasura Asset insert
│   │   │   │   ├── manage-assets/      # Asset deletion (S3 + Hasura DB)
│   │   │   │   ├── save-timeline/      # Visual timeline persistence (blocks_json)
│   │   │   │   └── route.ts            # Project CRUD operations
│   │   │   ├── tts/generate-segment/   # Voice synthesis dispatcher
│   │   │   └── upload/route.ts         # Generic upload endpoint
│   │   ├── layout.tsx                  # Root layout
│   │   └── page.tsx                    # Studio dashboard / home
│   ├── components/                     # React UI components
│   │   ├── studio/
│   │   │   ├── StudioPageClient.tsx    # Master Studio Orchestrator & State Hub (~4600 lines)
│   │   │   ├── DynamicPanel.tsx        # Tool panel switch (Media, Audio, Text, etc.)
│   │   │   ├── ExportModal.tsx         # WebCodecs / FFmpeg export dialog
│   │   │   ├── PreviewPlayer.tsx       # Canvas & video/audio preview player
│   │   │   ├── Timeline.tsx            # Multi-track draggable timeline interface
│   │   │   ├── hooks/
│   │   │   │   └── useAssetBuffer.ts   # In-memory LRU Blob cache for remote media
│   │   │   └── panels/
│   │   │       ├── UploadsPanel.tsx    # Asset management, upload & timeline dispatcher
│   │   │       ├── MediaPanel.tsx      # Media selector wrapper
│   │   │       ├── GenericGridPanel.tsx# Reusable media grid viewer
│   │   │       └── TranscriptPanel.tsx # Whisper subtitle viewer & timeline sync
│   ├── lib/
│   │   ├── composition/                # WebCodecs accelerated composition engine
│   │   │   ├── webcodecs-exporter.ts   # Hardware H.264 / AAC encoding via WebCodecs
│   │   │   ├── mp4-muxer.ts            # Fast MP4 muxing in browser
│   │   │   └── export-renderer.ts      # Multi-layer canvas rasterizer
│   │   ├── export/
│   │   │   └── ExportManifest.ts       # Definitive timeline-to-renderer export manifest
│   │   ├── ffmpeg-video.ts             # Fallback client-side FFmpeg WASM renderer
│   │   ├── graphql.ts                  # Hasura GraphQL client, queries, and mutations
│   │   ├── project-auth.ts             # User authorization and IDOR verification
│   │   ├── project-file.ts             # .muejam project zip import / export
│   │   ├── timeline-adapters.ts        # Flatten / Structure transforms between DB & UI
│   │   └── types.ts                    # Core TypeScript definitions
│   └── server/
│       └── ai/                         # Server-side AI planner, director & assistant
│           ├── core/                   # AI WorkflowEngine, PlannerSDK, ContextEngine
│           └── director/               # AI video scriptwriting & block planning
├── package.json                        # Next.js 15, React 18, @aws-sdk/client-s3, ffmpeg
└── next.config.js                      # Webpack & WASM build configuration
```

---

## 3. Current Architecture

```mermaid
graph TB
    subgraph Browser["Browser Client (Desktop / Web)"]
        UI["StudioPageClient.tsx (Master State Hub)"]
        TL["Timeline.tsx & Multi-Track Engine"]
        AP["UploadsPanel.tsx & MediaPanel.tsx"]
        AB["useAssetBuffer (LRU Blob Cache)"]
        EX_WC["WebCodecs Exporter (mp4-muxer)"]
        EX_FF["FFmpeg WASM Exporter"]
        RUST_WASM["media-engine (Rust Symphonia WASM)"]
    end

    subgraph NextServer["Next.js 15 Backend (Node.js App Router)"]
        API_UP["/api/project/upload-asset"]
        API_MA["/api/project/manage-assets"]
        API_ST["/api/project/save-timeline"]
        API_PX["/api/asset-proxy (CORS / Range Streamer)"]
        AI_DIR["src/server/ai (AI Director & Planner)"]
    end

    subgraph CloudInfra["Cloud Infrastructure"]
        HASURA["Hasura GraphQL Engine (PostgreSQL)"]
        WASABI["Wasabi S3 Object Storage (voicestudio)"]
        REDIS["Redis Message Broker (queue:splitter)"]
        GO_WORKER["video_to_text Microservice (whisper.cpp)"]
        ELEVEN["ElevenLabs API (TTS)"]
    end

    UI --> AP
    UI --> TL
    TL --> AB
    AP --> API_UP
    AP --> API_MA
    UI --> API_ST
    AB --> API_PX
    API_PX --> WASABI
    API_UP --> WASABI
    API_UP --> HASURA
    API_MA --> WASABI
    API_MA --> HASURA
    API_ST --> HASURA
    UI --> EX_WC
    UI --> EX_FF
    EX_WC --> API_PX
    EX_FF --> API_PX
    GO_WORKER --> REDIS
    GO_WORKER --> WASABI
```

---

## 4. Asset Architecture

### TypeScript Interfaces
The asset data model is defined across two main locations: server-side Hasura mapping and client-side UI models.

#### 1. Client Asset Model (`src/components/studio/panels/UploadsPanel.tsx:L16-L27`)
```typescript
interface Asset {
    clientId: string;           // Stable client-side UUID for React keys & optimism
    id?: string;                // Hasura DB UUID (Voice_Studio.Asset.id)
    url: string;                // Server URL/Key or Local Blob URL
    name: string;               // Display file name
    type: string;               // MIME type ('image/jpeg', 'video/mp4', 'audio/mpeg')
    size?: number;              // File size in bytes
    created_at?: string;        // ISO timestamp
    status: 'uploading' | 'pending' | 'ready' | 'error';
    localUrl?: string;          // Optimistic local Blob URL for immediate playback
    uploadLoadedBytes?: number; // Real-time upload progress tracking
}
```

#### 2. Database Asset Representation (`Voice_Studio.Asset`)
- `id`: UUID (Primary Key)
- `project_id`: UUID (Foreign Key to `Voice_Studio.projects`)
- `image_url`: JSONB array (e.g., `["https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/{projectId}/{uuid}.jpg"]`)
- `video_url`: JSONB array (e.g., `["https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/{projectId}/{uuid}.mp4"]`)
- `voice_url`: JSONB array (e.g., `["https://s3.eu-south-1.wasabisys.com/voicestudio/studio-uploads/{projectId}/{uuid}.mp3"]`)
- `created_at`: TIMESTAMPTZ

### Complete Asset Lifecycle

```mermaid
sequenceDiagram
    autonumber
    actor User
    participant UP as UploadsPanel.tsx
    participant Route as /api/project/upload-asset
    participant S3 as Wasabi S3 Storage
    participant Hasura as Hasura (Voice_Studio_Asset)
    participant Studio as StudioPageClient.tsx
    participant TL as Timeline (videoTrackItems)
    participant Exp as ExportManifest.ts
    participant Proxy as /api/asset-proxy

    User->>UP: Selects file (drag/file input)
    UP->>UP: Generates local Blob URL & optimistic Asset
    UP->>Route: POST (base64/formData, projectId, fileName, fileType)
    Route->>Route: Validate MIME & Size limits (Project Ownership check)
    Route->>S3: PutObjectCommand (studio-uploads/{projectId}/{uuid}.{ext})
    Route->>Hasura: insert_Voice_Studio_Asset(objects: {project_id, ...url})
    Hasura-->>Route: Returning { id, project_id, image_url, ... }
    Route-->>UP: 200 OK { success: true, asset: { id, url, name, type } }
    UP->>UP: Promotes Asset status to 'ready'
    User->>UP: Clicks '+' (Add to Timeline)
    UP->>Studio: handleAddAsset({ url, type, width, height })
    Studio->>TL: Generates TimelineItem (id: uuid, content: url, url: url)
    TL-->>User: Canvas & Timeline display asset
    User->>Studio: Initiates Export
    Studio->>Exp: buildExportManifest(timelineItems)
    Exp->>Exp: getAssetId(item.url) -> synthetic 'asset_N'
    Exp->>Proxy: Fetch asset stream for frame rendering
    Proxy->>S3: GetObject (Byte-range stream)
    Proxy-->>Exp: Video/Image Buffer
    Exp-->>User: Final Rendered Video Output
```

---

## 5. Asset Storage

| Storage Category | Physical / Logical Location | Serving Mechanism | Authoritative Source |
| :--- | :--- | :--- | :--- |
| **Original Media** | Wasabi S3 (`voicestudio` bucket, region `eu-south-1`) under `studio-uploads/${projectId}/${uuid}.${ext}` | Direct HTTPS / `/api/asset-proxy` | Wasabi S3 Object Storage |
| **Thumbnails** | Generated dynamically in browser via `<canvas>` or video seek frame | Browser memory / DOM | Transient (Client-only) |
| **Proxies / Fast View** | Bounded in-memory LRU Cache (`useAssetBuffer.ts`, capacity: 20 items) | Local `blob:` URLs via `URL.createObjectURL` | Client Memory (`globalBlobCache`) |
| **Temporary Uploads** | Ephemeral browser memory / File API | Local `blob:` URLs | Transient (Client-only) |
| **Archived Project Media** | Packed into `.muejam` zip archive inside `assets/` subfolder | Base64 / ArrayBuffer via `jszip` | `.muejam` File Container |

### Detailed Storage Questions Answered:
1. **Where does the original media physically live?**  
   Wasabi S3 European datacenter (`https://s3.eu-south-1.wasabisys.com/voicestudio/...`), accessed via AWS SDK S3 client with credentials in server environment variables.
2. **Where does the app store thumbnails?**  
   Thumbnails are **not** persisted to S3 or PostgreSQL. They are rendered client-side on-demand using CSS object-fit, video frame extraction, or SVG icons.
3. **Where does it store proxies?**  
   There are no persistent low-res video proxies on S3. Instead, `src/components/studio/hooks/useAssetBuffer.ts` fetches media on-demand through `/api/asset-proxy` and stores up to 20 items as local browser `blob:` URLs.
4. **Is media downloaded locally?**  
   During normal playback, media streams remotely over HTTPS. When editing, scrubbing, or exporting, `useAssetBuffer` downloads the media buffer into browser memory.
5. **Which service is authoritative for asset metadata?**  
   Hasura GraphQL table `Voice_Studio.Asset` is authoritative for the project's library assets. However, for clips placed on the timeline, the `blocks_json` JSONB column inside `Voice_Studio.projects` is authoritative.

---

## 6. GraphQL / Database Architecture

### GraphQL Configuration
- **Client Configuration:** Defined in `src/lib/graphql.ts` using `fetchGraphQL` and `SubscriptionClient`.
- **Endpoint:** `NEXT_PUBLIC_HASURA_GRAPHQL_URL` (client) or `HASURA_GRAPHQL_URL` (server).
- **Authentication:** Admin secret (`x-hasura-admin-secret`) on server-side Next.js API routes; Bearer JWT (`Authorization: Bearer <token>`) with Hasura claims on client-side requests.

### Existing Relevant Tables

#### 1. `Voice_Studio.Asset`
- **Fields:** `id` (uuid, PK), `project_id` (uuid), `image_url` (jsonb), `video_url` (jsonb), `voice_url` (jsonb), `created_at` (timestamptz).
- **Operations:**
  - `GET_ASSETS` (`src/lib/graphql.ts:L415`): Queries all assets for a given project ID.
  - `InsertAssetV2` (`src/app/api/project/upload-asset/route.ts:L127`): Inserts a newly uploaded asset with its S3 URL.
  - `DeleteAsset` (`src/app/api/project/manage-assets/route.ts:L128`): Deletes an asset record by primary key UUID.

#### 2. `Voice_Studio.projects`
- **Fields:** `id` (uuid, PK), `name` (text), `description` (text), `crated_at` (timestamptz), `user_id` (uuid), `blocks_json` (jsonb), `image_url` (jsonb).
- **Operations:**
  - `GetProjectById` (`src/lib/graphql.ts:L373`): Fetches project metadata and the `blocks_json` timeline payload.
  - `UPDATE_PROJECT_BLOCKS` (`src/lib/graphql.ts:L345`): Updates the `blocks_json` column with serialized timeline layers and clips.
  - `InsertProjects` (`src/lib/graphql.ts:L311`): Creates a new project.

#### 3. `Voice_Studio.blocks`
- **Fields:** `id` (uuid, PK), `project_id` (uuid), `block_index` (text/integer), `content` (jsonb/text), `s3_url` (text), `voice` (text), `provider` (text), `created_at` (timestamptz).
- **Operations:**
  - Used for scriptwriting / voice synthesis cards (StudioBlocks) and subscribed to via WebSocket (`subscribeToBlocks`).

#### 4. `Voice_Studio.voice_generations`
- **Fields:** `id` (uuid), `user_id` (uuid), `project_id` (uuid), `voice_id` (text), `audio_url` (text), `duration_secs` (float), `created_at` (timestamptz).
- **Purpose:** Logs ElevenLabs and custom TTS generations.

---

## 7. Timeline Architecture

The timeline engine underwent an architectural refactoring from flat tracks (V1) to a structured, layer-based model (V2).

### Timeline Data Models (`src/lib/types.ts`)

#### `TimelineItem` (The Clip Data Model)
```typescript
export interface TimelineItem {
  id: string;                     // Client-side UUID for the clip instance
  type: 'video' | 'image' | 'text' | 'audio' | 'scene' | 'voice' | 'effect' | 'music';
  layerIndex?: number;            // Row index (0 = bottom layer, 1, 2, ...)
  layerId?: string;               // UUID of the parent TimelineLayer
  start: number;                  // Timeline start time in seconds
  duration: number;               // Clip duration in seconds
  content: string;                // Text string, or media URL
  url?: string;                   // Explicit media URL used by PreviewPlayer and Exporter
  audioUrl?: string;              // Media URL for audio/voice clips
  transform?: {                   // Position, scale, and canvas sizing
    x: number;                    // Percentage (0-100)
    y: number;                    // Percentage (0-100)
    scale: number;                // Multiplier (1 = 100%)
    rotation: number;             // Degrees
    baseWidthPercent?: number;
    baseHeightPercent?: number;
  };
  opacity?: number;               // 0 to 1
  hidden?: boolean;
  locked?: boolean;
  volume?: number;                // 0 to 1
  playbackRate?: number;          // 0.25 to 4
  mediaStartOffset?: number;      // Trimming offset from media start (seconds)
  sourceDuration?: number;        // Original media length (limits stretching)
  adjustments?: VideoAdjustments; // Brightness, contrast, saturation
  crop?: CropRect;                // Cropping rectangle percentages
  transcript?: string;            // AI transcript text
  transcriptSegments?: { text: string; start: number; end: number }[];
}
```

#### `TimelineLayer` (The Layer Data Model)
```typescript
export interface TimelineLayer {
  id: string;                     // UUID e.g. "layer-0-abc12345"
  type: 'visual' | 'audio' | 'text';
  order: number;                  // 0-indexed (Bottom to Top)
  name?: string;                  // e.g. "Layer 1", "Subtitles", "Audio 1"
  isLocked: boolean;
  isVisible: boolean;
  clips: TimelineItem[];          // Clips residing on this layer
}
```

#### `ProjectDataV2` (The Structured Container)
```typescript
export interface ProjectDataV2 {
  version: 2;
  kind: "projectData";
  layers: TimelineLayer[];
  settings?: {
    activePresetId?: string;      // e.g. 'tiktok' (9:16), 'youtube' (16:9)
  };
}
```

---

## 8. Asset ↔ Timeline Relationship

### Identity Verification
The relationship between an Asset and a Timeline clip is **loosely coupled via URLs**.

```typescript
// Proof from StudioPageClient.tsx (L2999-L3021)
const newItem: TimelineItem = {
  id: newItemId,           // Fresh UUID for clip instance
  type: assetType,         // 'image' | 'video'
  start: currentTime,
  duration: defaultDur,
  content: file.url,       // Direct S3 or Blob URL
  url: file.url,           // Direct S3 or Blob URL
  layerId,
  layerIndex,
  transform: { x: 50, y: 50, scale: autoFitScale, rotation: 0, width: ASSET_W, height: ASSET_H },
  opacity: 1,
  visible: true,
  sourceDuration: isVideo ? defaultDur : undefined,
  volume: isVideo ? 1 : undefined,
};
```

### Architectural Facts:
1. **`assetId` is NOT stored in `TimelineItem`**: The clip does not record the database UUID of `Voice_Studio.Asset`.
2. **Direct URL Resolution**: Both `content` and `url` store the remote S3 URL (or local `blob:` URL during session editing).
3. **No Central Registry Lookup**: The preview canvas and the export engine do not query a database registry to resolve media bytes; they immediately stream from `clip.url` or `clip.content`.
4. **Duplicate Use**: The same asset URL can be inserted multiple times into different clips at different timeline positions, trims, scales, and crop windows without conflicting with the asset library.

---

## 9. Project Persistence

```mermaid
graph LR
    subgraph UI_State["React State (Memory)"]
        ITEMS["videoTrackItems: TimelineItem[]"]
        LAYERS["layersState: TimelineLayer[]"]
    end

    subgraph Adapter["Adapter (timeline-adapters.ts)"]
        STRUCT["structureTimelineData()"]
        FLAT["flattenTimelineData()"]
    end

    subgraph Storage["Persistence Targets"]
        API["POST /api/project/save-timeline"]
        HASURA["Voice_Studio.projects.blocks_json"]
        ZIP[".muejam Zip (project.json + assets/)"]
    end

    ITEMS --> STRUCT
    LAYERS --> STRUCT
    STRUCT --> API
    API --> HASURA
    STRUCT --> ZIP
    HASURA --> FLAT
    ZIP --> FLAT
    FLAT --> ITEMS
    FLAT --> LAYERS
```

### Save / Load Mechanisms

#### 1. Cloud Save (`/api/project/save-timeline`)
- Triggered automatically via debounced autosave (`StudioPageClient.tsx:L2055`) whenever `videoTrackItems` changes.
- Calls `structureTimelineData(videoTrackItems, manualLayerCount, activePresetId, layersState)` which groups clips by layer and produces a `ProjectDataV2` JSON object.
- Updates the `blocks_json` JSONB column of `Voice_Studio.projects` via `UPDATE_PROJECT_BLOCKS`.

#### 2. Cloud Reload
- When navigating to `/studio/[id]`, `getProjectById(projectId)` loads the project row.
- `StudioPageClient.tsx:L1393` inspects `project.blocks_json`.
- If `blocks_json.kind === 'projectData'`, it calls `flattenTimelineData(projectDataV2)`, restoring the flat clip list while maintaining exact layer ordering and restoring the preset aspect ratio.

#### 3. Standalone Archive (`.muejam` file in `src/lib/project-file.ts`)
- `createMuejamFile()`: Iterates through all clips and voice cards, downloads all remote S3 and Blob media via `fetchBlob()`, writes them into an `assets/` subfolder inside a ZIP container, replaces remote URLs with local relative paths (`assets/video-0-1234.mp4`), and writes `project.json`.
- `parseMuejamFile()`: Opens the ZIP archive, unpacks `assets/` into client-side `blob:` URLs, replaces relative paths with the newly created blob URLs, and loads the project into the timeline.

---

## 10. Existing AI Systems

| AI System | Implementation Location | Provider / Model | Purpose | Input / Output | Execution |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Voice Synthesis (TTS)** | `src/app/api/tts/generate-segment`, `VoiceHistoryService.ts` | ElevenLabs & Ghaymah | Text-to-speech audio generation | Text string → MP3 Audio on S3 | Cloud API |
| **Distributed Transcription** | `video_to_text/` microservice (`cmd/gateway`, `internal/worker/splitter.go`) | OpenAI Whisper (`whisper.cpp`) | Long-form video & audio transcription | S3 Media URL → JSON segments with timestamps | Local Go Microservice + FFmpeg |
| **In-Browser Transcription** | `src/lib/transcriber.worker.ts` | `@huggingface/transformers` (`xenova/whisper-tiny`) | Client-side zero-latency speech transcription | Audio Buffer → Web Worker text tokens | Client In-Browser (WASM/ONNX) |
| **AI Director & Planner** | `src/server/ai/core/`, `src/server/ai/director/` | LLM (OpenAI / Claude API) | Video scripting, scene breakdown, prompt planning | Natural Language Prompts → Structured Blocks | Cloud API |

---

## 11. Job System / Background Processing

### Existing Job Architectures

#### 1. Distributed Transcription Queue (`video_to_text/`)
- **Queue Engine:** Redis (`queue:splitter` and `queue:transcriber`).
- **Orchestration:** Monolith-in-container supervised via `supervisord.conf`.
- **Workflow:** Gateway validates S3 key → Splitter downloads media and chunks it into 300s pieces using FFmpeg → Transcriber workers execute `whisper.cpp` in parallel → Aggregator combines JSON and fires webhook.

#### 2. Client-Side Video Export Tasks
- **Engine:** `WebCodecsAcceleratedExporter` or `FFmpegVideoRenderer`.
- **Concurrency:** Single-threaded sequential frame processing in browser.
- **Progress Tracking:** Reported via percentage callback to `ExportModal.tsx`.

### Semantic Search Job Fit
Extracting SigLIP image embeddings is an asynchronous, I/O- and compute-heavy operation.
- **For Batch Catalog Indexing:** Follows the exact pattern established by `video_to_text`: a background worker monitors a queue/database, fetches unindexed images from Wasabi S3, feeds them to the SigLIP vision encoder, and writes embedding vectors to the vector database.
- **For Real-Time Search Querying:** Synchronous REST request (`POST /v1/search { query, top_k }`) directly to the Python service returning results in <50ms.

---

## 12. Tauri Architecture

### Investigation Result: **UNKNOWN / NOT FOUND in `e:\linux\studio\studo`**

Detailed repository inspection reveals:
1. `package.json` contains no Tauri packages (`@tauri-apps/api`, `@tauri-apps/cli`).
2. There is no `src-tauri` directory, `tauri.conf.json`, or Rust application wrapper.
3. The project is a pure Next.js 15 web application designed to run in standard modern desktop browsers (Chrome, Edge, Firefox) supporting WebCodecs and WebAssembly.

*(Note: If a Tauri wrapper exists in a separate repository or future phase, standard IPC communication with local Python AI services is performed over `localhost HTTP` or `sidecar process stdio`.)*

---

## 13. Local Python Backend

### Investigation Result: **UNKNOWN / NOT FOUND in `e:\linux\studio\studo`**

Inside `e:\linux\studio\studo`, backend logic is executed exclusively in **Node.js (Next.js API routes)**, **Rust (compiled to WASM in `media-engine/`)**, and **Go (in `video_to_text/`)**.

However, the user's active environment contains an external Python project:
- **Location:** `d:\معجم\muejam-ai-search`
- **Stack:** Python, FastAPI (`app.py`), PyTorch, Hugging Face Transformers (SigLIP), and Hybrid RRF benchmarking (`benchmark_hybrid_rrf.py`).
- **Suitability:** This external Python backend is already structured specifically to host the SigLIP image embedding model, vector indexing, and hybrid text/image search.

---

## 14. Cloud Architecture

```mermaid
graph TB
    subgraph ClientLayer["Desktop Web Client"]
        BrowserApp["Next.js React Client (StudioPageClient)"]
    end

    subgraph ServiceLayer["Application & API Server"]
        NextServer["Next.js Server (/api/project/*, /api/asset-proxy)"]
        PyBackend["Python AI Search Service (localhost:8000 / FastAPI)"]
    end

    subgraph CloudLayer["Cloud Services"]
        HasuraEngine["Hasura GraphQL Engine (Managed PostgreSQL)"]
        WasabiS3["Wasabi Object Storage (s3.eu-south-1.wasabisys.com)"]
        ThirdPartyAI["ElevenLabs API (TTS Voices)"]
    end

    BrowserApp <-->|HTTP / REST| NextServer
    BrowserApp <-->|HTTP / REST| PyBackend
    NextServer <-->|GraphQL Admin Secret| HasuraEngine
    NextServer <-->|AWS S3 SDK| WasabiS3
    NextServer <-->|REST API| ThirdPartyAI
    BrowserApp <-->|Streaming Proxy| WasabiS3
```

---

## 15. Network Flows

### 1. Upload Flow
`Client (UploadsPanel)` → `POST /api/upload` or `/api/project/upload-asset` (HTTP JSON/Multipart) → `Next.js Route` → `PutObjectCommand` (S3 API) → `Wasabi S3` → `insert_Voice_Studio_Asset` (GraphQL) → `Hasura` → `200 OK with S3 URL`.

### 2. Asset Streaming & Playback Flow
`PreviewPlayer / HTMLVideoElement` → `GET /api/asset-proxy?url=<s3Url>` (HTTP with Range headers) → `Next.js Asset Proxy` → `GetObjectCommand` (S3 API) → `Wasabi S3` → Streams 206 Partial Content with CORS headers back to browser.

### 3. Timeline Save Flow
`StudioPageClient (Autosave)` → `POST /api/project/save-timeline` (HTTP JSON) → `verifyProjectOwnership` → `UPDATE_PROJECT_BLOCKS` (GraphQL with Admin Secret) → `Hasura PostgreSQL`.

### 4. Export Flow
`ExportModal.tsx` → `buildExportManifest(timelineItems)` → `WebCodecsExporter` → Fetches frame buffers via `/api/asset-proxy` → Decodes video via WebCodecs `VideoDecoder` → Draws frames to OffscreenCanvas → Encodes H.264 packets via `VideoEncoder` → Muxes into MP4 via `mp4-muxer` → Triggers client-side browser download.

---

## 16. Security Model

1. **S3 Credentials:** `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`, and `AWS_S3_BUCKET_NAME` reside **exclusively on the server**. The browser client never touches raw S3 credentials.
2. **Hasura Authentication:** Server routes use `HASURA_ADMIN_SECRET`. Client operations use JWT tokens (`token` in `localStorage` or `document.cookie`) which decode Hasura claims (`x-hasura-role`, `x-hasura-user-id`).
3. **IDOR Prevention:** All project modification routes (`/api/project/upload-asset`, `/api/project/manage-assets`, `/api/project/save-timeline`) enforce `verifyProjectOwnership(request, projectId)` from `src/lib/project-auth.ts`, ensuring users cannot read or delete assets belonging to other projects.
4. **Path Traversal Guards:** Asset deletion in `/api/project/manage-assets/route.ts:L112` strictly verifies that S3 keys do not contain `..` and must begin with `studio-uploads/`.
5. **SSRF Guard:** `src/lib/ssrf-guard.ts` validates external URLs passed to server fetch routines.

---

## 17. Export Pipeline

The export pipeline is governed by `src/lib/export/ExportManifest.ts`:

```mermaid
graph LR
    TL[Timeline Items] --> Manifest[buildExportManifest()]
    Manifest --> VideoTracks[ExportVideoTrack[]]
    Manifest --> AudioTracks[ExportAudioTrack[]]
    Manifest --> SyntheticAssets["assets: { asset_1: { source: URL } }"]
    SyntheticAssets --> Exporter["WebCodecsExporter / FFmpeg WASM"]
    VideoTracks --> Exporter
    AudioTracks --> Exporter
    Exporter --> MP4[Final MP4 Output File]
```

### Critical Asset Resolution Finding:
During export, `ExportManifest.ts` calls:
```typescript
const sourceUrl = item.url || item.audioUrl || '';
const assetId = getAssetId(sourceUrl); // Deduplicates to 'asset_1', 'asset_2'
```
Because the export pipeline relies **strictly on `sourceUrl`**, any valid, accessible media URL (whether from Wasabi S3 or an authorized public media server) will be resolved, downloaded through `/api/asset-proxy`, and rendered without requiring any changes to the core export engine.

---

## 18. AI Integration Points

Existing touchpoints for AI features:
1. **TTS Voice Blocks:** Integrated via `src/components/studio/panels/AudioPanel.tsx` and `StudioBlock` cards.
2. **Transcription Subtitles:** Integrated via `src/components/studio/panels/TranscriptPanel.tsx`, which converts Whisper segments into visual subtitle clips (`TimelineItem` of `type: 'text'`) using `handleAddTranscriptVideo`.
3. **AI Director:** Integrated via `src/server/ai/director/` to generate script scenes and layout timelines.

---

## 19. Semantic Search Integration Point

```mermaid
graph TB
    subgraph UI["Studio UI Panels"]
        SearchPanel["AI Semantic Search Tab (UploadsPanel / MediaPanel)"]
        Grid["GenericGridPanel.tsx (Results Display)"]
    end

    subgraph SearchClient["Frontend Client Service"]
        SearchAPI["semanticSearchService.ts (fetch /v1/search)"]
    end

    subgraph LocalPyService["External Python Service (muejam-ai-search)"]
        FastAPI["FastAPI App (app.py :8000)"]
        SigLIP["SigLIP Text & Vision Model (google/siglip-base)"]
        VecDB["Vector Store (LanceDB / FAISS / Qdrant)"]
    end

    subgraph TimelineIngest["Timeline Ingestion Pipeline"]
        Handler["handleAddAsset({ url, type: 'image/jpeg', width, height })"]
        TLState["videoTrackItems (TimelineItem)"]
        Buffer["useAssetBuffer (Cached Blob)"]
    end

    SearchPanel -->|1. User enters Arabic/English query| SearchAPI
    SearchAPI -->|2. HTTP POST /v1/search| FastAPI
    FastAPI -->|3. Text Embedding| SigLIP
    SigLIP -->|4. Vector Similarity Query| VecDB
    VecDB -->>FastAPI: Top-K Image Metadata & URLs
    FastAPI -->>SearchAPI: JSON [{ id, url, name, score, width, height }]
    SearchAPI -->>Grid: Render thumbnail cards
    Grid -->|5. User clicks '+'| Handler
    Handler -->|6. Auto-fit scale & layer assignment| TLState
    TLState --> Buffer
```

### Exact Architectural Path for Phase 3:
1. **Query Entry:** A dedicated search input or "AI Search" tab inside `src/components/studio/panels/UploadsPanel.tsx` or `MediaPanel.tsx`.
2. **Model Execution:** Runs in the Python service (`d:\معجم\muejam-ai-search\app.py`) via FastAPI, receiving text queries and generating SigLIP text embeddings.
3. **Image Embeddings & Vector Storage:** Precomputed and stored locally inside the Python service (using an embedded vector index like LanceDB or FAISS).
4. **Result Transformation:** Results return `{ url: string, name: string, type: 'image/jpeg', width: number, height: number }`.
5. **Timeline Ingestion:** On user selection, call the existing `onAddAsset` callback, triggering `handleAddAsset` in `StudioPageClient.tsx`.
6. **Preview & Export:** Automatically handled with zero modifications: `useAssetBuffer` buffers the image, and `ExportManifest.ts` renders it into the final video.

---

## 20. Risks / Constraints

1. **CORS and Canvas Tainting:** Remote images returned by search must either allow cross-origin requests (`Access-Control-Allow-Origin: *`) or be routed through `/api/asset-proxy`. Otherwise, drawing them to `<canvas>` during WebCodecs export will taint the canvas and throw `SecurityError`.
2. **No Persistent `assetId` on Timeline:** Do not attempt to join timeline clips with database records via `clip.assetId`. The system relies entirely on `clip.url`.
3. **Memory Limits in WebCodecs:** Adding large batches of high-resolution images (>4K) to the timeline will stress browser memory during export. Pre-resizing images or fetching optimized web variants is recommended.
4. **Hasura Schema Immutability:** No database schema alterations are needed for Phase 3 search to function. Modifying existing tables risks breaking production GraphQL subscriptions.

---

## 21. Unknowns / Missing Information

1. **Tauri Integration:** The current workspace has no desktop wrapper. If Tauri is to be introduced, it must be created as a new packaging layer around this Next.js web application.
2. **Catalog Scope:** Does semantic search operate across a fixed global stock library, or must it index user-uploaded assets per project? If user assets are indexed, an ingestion hook in `/api/project/upload-asset` will be required to notify the Python service.

---

## 22. Recommended Phase 3 Entry Point

1. **Frontend Integration:** Add a `SemanticSearchTab` to `src/components/studio/panels/MediaPanel.tsx` utilizing `GenericGridPanel.tsx`.
2. **Client Service:** Create `src/lib/services/semanticSearch.ts` that communicates with the Python FastAPI endpoint via `fetch()`.
3. **Timeline Dispatch:** Wire the item selection directly to `onAddAsset` (`handleAddAsset`), reusing the entire existing layer placement, canvas rendering, and export pipeline.

---

## Exact File Reference Table

| File Path | Component / Function / Symbol | Architectural Responsibility |
| :--- | :--- | :--- |
| `src/lib/types.ts` | `TimelineItem`, `TimelineLayer`, `ProjectDataV2` | Canonical data definitions for clips, layers, and project state |
| `src/app/api/project/upload-asset/route.ts` | `POST`, `InsertAssetV2` | Uploads media to Wasabi S3 and inserts record into `Voice_Studio_Asset` |
| `src/app/api/project/manage-assets/route.ts` | `POST`, `DeleteAsset` | Validates IDOR project ownership and deletes asset from S3 & Hasura |
| `src/app/api/project/save-timeline/route.ts` | `POST`, `UPDATE_PROJECT_BLOCKS` | Persists visual timeline layers into `Voice_Studio.projects.blocks_json` |
| `src/app/api/asset-proxy/route.ts` | `GET`, `s3Client.send(GetObjectCommand)` | Proxies S3 and external media with byte-range headers and CORS support |
| `src/components/studio/StudioPageClient.tsx` | `handleAddAsset`, `saveTimelineToDb` | Master orchestrator; receives new assets, assigns layers, handles autosave |
| `src/components/studio/panels/UploadsPanel.tsx` | `UploadsPanel`, `mapServerToAsset` | Renders asset library, handles uploads, and triggers `onAddAsset` |
| `src/components/studio/hooks/useAssetBuffer.ts` | `useAssetBuffer`, `ensureAssetBuffered` | Bounded LRU in-memory cache converting remote URLs to local Blob URLs |
| `src/lib/timeline-adapters.ts` | `structureTimelineData`, `flattenTimelineData` | Converts between flat UI `TimelineItem[]` and structured `ProjectDataV2` |
| `src/lib/export/ExportManifest.ts` | `buildExportManifest`, `getAssetId` | Translates timeline items into deduplicated renderer contracts |
| `src/lib/composition/webcodecs-exporter.ts` | `WebCodecsAcceleratedExporter` | Hardware-accelerated client-side video composition and export |
| `video_to_text/internal/worker/splitter.go` | `SplitterWorker` | Go microservice splitting long media via FFmpeg for distributed Whisper |
| `media-engine/Cargo.toml` | `media-engine` | Standalone Rust WASM module for client-side audio decoding via Symphonia |
