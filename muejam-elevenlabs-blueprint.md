# Muejam Studio — ElevenLabs TTS & Voice Cloning
## Principal Engineer Implementation Blueprint

**Classification:** Internal Engineering Document  
**Version:** 1.0.0  
**Status:** Ready for Implementation  

---

## Table of Contents

1. Executive Summary
2. Architecture Diagram (ASCII)
3. Part 1 — Product Design & UX Flow
4. Part 2 — System Architecture
5. Part 3 — Timeline Integration
6. Part 4 — Voice Cloning System
7. Part 5 — Job Queue System
8. Part 6 — Cost Optimization
9. Part 7 — Security Design
10. Part 8 — Future Roadmap
11. Database Schema
12. API Contract
13. Risk Analysis
14. 30-Day Implementation Plan
15. Technical Decision Record (TDR)

---

## 1. Executive Summary

Muejam Studio is integrating ElevenLabs to replace the broken creator workflow of juggling ChatGPT → ElevenLabs → CapCut. The integration is not "add a TTS button." It is the foundation of the Idea → Script → Voice → Edit → Publish pipeline that differentiates Muejam from every competing tool.

**Core Thesis:** Generated voice must feel like a first-class timeline citizen — not an import. A creator should be able to write a script, generate a voiceover, hear it previewed, and see it land on the timeline in under 10 seconds, without leaving the editor.

**Three non-negotiable architectural principles for this integration:**

1. **ElevenLabs is a vendor, not a dependency.** Every API call routes through an adapter interface. If ElevenLabs raises prices or goes down, swap to PlayHT or Cartesia in one file.

2. **Generated audio is Muejam's asset, not ElevenLabs'.** Audio is downloaded, stored in Muejam's CDN (Cloudflare R2), and served from there. This gives cost control, offline resilience, and asset permanence.

3. **The job system exists from day one, even if MVP uses polling.** The abstraction is free. Hardwiring async calls into React components is the source of the bugs already found in `StudioPageClient.tsx`.

**MVP Scope (Days 1–30):** ElevenLabs TTS from curated voice library + timeline insertion + basic asset management. No cloning, no queue worker — direct API call with UI polling.

**Growth Scope (Months 2–4):** Voice cloning, generation history, waveform visualization, Redis-backed job queue.

**Scale Scope (Month 5+):** Multi-speaker, translation, dubbing, script AI, per-project voice budgets.

---

## 2. Architecture Diagram (ASCII)

```
┌─────────────────────────────────────────────────────────────────────┐
│                         MUEJAM STUDIO FRONTEND                      │
│                                                                     │
│  ┌──────────────────┐    ┌────────────────────────────────────────┐ │
│  │  Timeline Editor │    │         Voice Studio Panel             │ │
│  │                  │    │  ┌──────────────┐  ┌────────────────┐  │ │
│  │  [Audio Layer]◄──┼────┼──│ScriptEditor  │  │VoiceSelector   │  │ │
│  │  [Video Layer]   │    │  └──────────────┘  └────────────────┘  │ │
│  │  [Text Layer]    │    │  ┌──────────────┐  ┌────────────────┐  │ │
│  │                  │    │  │AudioPreview  │  │GenerationHist. │  │ │
│  └──────────────────┘    │  └──────────────┘  └────────────────┘  │ │
│                          └────────────────────────────────────────┘ │
│                                                                     │
│  ┌───────────────────────────────────────────────────────────────┐  │
│  │                    Voice Library Page                         │  │
│  │   [My Clones]  [ElevenLabs Library]  [Favorites]             │  │
│  └───────────────────────────────────────────────────────────────┘  │
└───────────────────────────┬─────────────────────────────────────────┘
                            │ HTTPS (Next.js API Routes / tRPC)
                            ▼
┌─────────────────────────────────────────────────────────────────────┐
│                       NEXT.JS API LAYER                             │
│                                                                     │
│  /api/voice/generate      /api/voice/clone      /api/jobs/:id       │
│  /api/voice/library       /api/voice/assets     /api/voice/preview  │
│                                                                     │
│  ┌─────────────────┐  ┌──────────────────┐  ┌─────────────────────┐│
│  │  VoiceService   │  │VoiceCloneService │  │   JobService        ││
│  │  (orchestrator) │  │                  │  │  (BullMQ/polling)   ││
│  └────────┬────────┘  └────────┬─────────┘  └──────────┬──────────┘│
│           │                   │                        │            │
│  ┌────────▼────────────────────▼──────────────────────▼──────────┐ │
│  │              ElevenLabsAdapter (interface IVoiceProvider)      │ │
│  │   tts()  listVoices()  createClone()  deleteClone()  stream() │ │
│  └────────────────────────────┬───────────────────────────────────┘ │
│                               │                                     │
│  ┌────────────────────────────▼───────────────────────────────────┐ │
│  │                    AudioAssetService                           │ │
│  │    upload(buffer) → R2   getWaveform()   deleteAsset()        │ │
│  └────────────────────────────┬───────────────────────────────────┘ │
└───────────────────────────────┼─────────────────────────────────────┘
                                │
          ┌─────────────────────┼──────────────────────┐
          ▼                     ▼                      ▼
┌──────────────────┐  ┌─────────────────┐  ┌──────────────────────┐
│  ElevenLabs API  │  │ PostgreSQL (DB)  │  │  Cloudflare R2 (CDN) │
│  (vendor)        │  │ (Prisma ORM)     │  │  audio/waveforms     │
└──────────────────┘  └─────────────────┘  └──────────────────────┘
                                ▲
                      ┌─────────┴──────────┐
                      │   Redis (upstash)   │
                      │   Job Queue Cache   │
                      └────────────────────┘
```

---

## 3. Part 1 — Product Design & UX Flow

### 3.1 Where TTS Lives

**Decision: Collapsible right panel inside the editor, not a modal.**

Rationale:
- Modals block the timeline. A creator writing voiceover needs to see the timeline scrubhead position to know *where* the voice will land.
- A dedicated "Voice Studio" page breaks the editing flow. Creators do not want to navigate away to generate audio.
- A panel is persistent across timeline scrubbing and can show generation history without interrupting edits.

The panel has two sections stacked vertically:
1. **Script Editor** (top, ~60% of panel) — textarea with character count (ElevenLabs charges per char), SSML hints, and a pause-insertion tool.
2. **Voice Controls** (bottom, ~40% of panel) — voice selector dropdown, stability/similarity sliders, generate button, preview player, history pills.

### 3.2 Voice Library Page

A standalone `/voice-library` page accessible from the sidebar. It shows:
- **My Clones** — voice clones owned by the user
- **ElevenLabs Library** — curated pre-built voices (fetched from ElevenLabs API, cached 24h)
- **Favorites** — user-starred voices surfaced first in the panel dropdown

### 3.3 Core UX Flow

```
FLOW: Generate Voiceover and Insert to Timeline
═══════════════════════════════════════════════

1. Creator opens editor with project loaded
2. Creator clicks "Voice Studio" in right toolbar
   → Panel slides in (300ms ease-out)
   → Voice Studio Panel renders with last-used voice pre-selected

3. Creator types or pastes script text
   → Character count updates live (show cost estimate: "~0.3¢")
   → Paste from clipboard shortcut: Cmd+Shift+V

4. Creator selects voice from dropdown
   → Dropdown shows: [Favorites | My Clones | Library]
   → Each voice entry has a 3-second preview clip (pre-generated, cached)

5. Creator clicks "Generate"
   → Button shows spinner + "Generating..." label
   → Timeline scrubhead position is captured at click time (targetTimestamp)
   → API call: POST /api/voice/generate

6. Generation completes (~2–8s):
   → Audio preview player appears inline in panel (not a modal)
   → Creator hears the audio immediately (autoplay: true)
   → Duration shown: "4.2s"

7. Creator clicks "Add to Timeline"
   → Timeline item created at targetTimestamp on the dedicated Voice layer
   → Waveform rendered on the timeline item
   → Panel shows generation in history list (timestamp, voice name, text preview)

8. Creator regenerates if not satisfied:
   → Clicks "Regenerate" → new job, new asset
   → History shows both versions (v1, v2) as pills
   → Dragging an old version onto timeline replaces active item
```

### 3.4 Voice Regeneration & Version Model

Every generation is immutable. A "regenerate" creates a new `VoiceGeneration` record. The timeline item stores a `generationId` FK pointing to which version is currently active. The history pills in the panel show all past generations for the same `(text, voiceId)` pair within a project — creators can promote any past version to the active timeline item by clicking it.

This prevents the "accidental overwrite" problem and costs zero extra architecture.

### 3.5 Voice Asset Management

Voice assets have a two-state lifecycle:
- **Attached** — linked to a TimelineItem in any project. Never auto-deleted.
- **Orphaned** — generated but never added to timeline, or removed from all timelines. Deleted after 30 days via cron job.

Creators can view their asset library under `/voice-library → Generated Audio` for manual management.

---

## 4. Part 2 — System Architecture

### 4.1 Frontend Components

#### `VoiceStudioPanel`
**Location:** `components/editor/panels/VoiceStudioPanel.tsx`  
**Responsibility:** Top-level panel container. Manages open/close state. Owns the generation lifecycle state machine. Communicates with the timeline via the existing event bus or a dedicated `useVoiceTimeline` hook.

**State machine (useReducer):**
```
idle → generating → previewing → inserting → idle
             ↓                       ↓
           failed                 idle (after insert)
```
Never use `useState` chains for multi-step async. The stale closure bug already documented in `StudioPageClient.tsx` is exactly what happens when you do.

#### `VoiceScriptEditor`
**Location:** `components/editor/panels/VoiceScriptEditor.tsx`  
**Responsibility:** Controlled textarea with character counter, cost estimator, SSML tag insertion toolbar (pause, emphasis, break). Emits `onChange(text: string)`. No side effects.

**Props:**
```typescript
interface VoiceScriptEditorProps {
  value: string;
  onChange: (value: string) => void;
  maxChars?: number; // default 2500 per generation
  disabled?: boolean;
}
```

#### `VoiceSelector`
**Location:** `components/editor/panels/VoiceSelector.tsx`  
**Responsibility:** Dropdown for selecting a voice. Fetches voice list once per session (React Query with 10-min stale time). Shows preview audio on hover. Does not fetch voices itself — consumes `useVoiceLibrary()` hook.

#### `AudioPreviewPlayer`
**Location:** `components/editor/panels/AudioPreviewPlayer.tsx`  
**Responsibility:** A minimal HTML5 audio player (no third-party player library). Shows waveform thumbnail, play/pause, timestamp scrubber. Renders the audio blob from the generation result using an object URL (correctly cleaned up via `useEffect` return).

**Critical:** Revoke object URL on unmount. This is a memory leak source identical to the blob URL leak found in `Timeline.tsx`.

```typescript
useEffect(() => {
  const url = URL.createObjectURL(audioBlob);
  setAudioUrl(url);
  return () => URL.revokeObjectURL(url); // MUST revoke
}, [audioBlob]);
```

#### `GenerationHistoryList`
**Location:** `components/editor/panels/GenerationHistoryList.tsx`  
**Responsibility:** Renders pills for past generations of the current script. Clicking a pill previews that generation. Dragging a pill to the timeline replaces the active version. Uses `useProjectGenerations(projectId, scriptHash)`.

#### `VoiceCloneWizard`
**Location:** `components/voice/VoiceCloneWizard.tsx`  
**Responsibility:** 4-step modal wizard: Upload Samples → Record Consent → Name & Configure → Processing. Lives outside the editor panel to avoid panel-within-panel nesting.

**Steps:**
1. Upload 1–5 audio files (drag & drop). Each file validated client-side: duration ≥ 30s, ≤ 30 minutes total, WAV/MP3/M4A only, < 50 MB each.
2. Record a 10-second consent statement ("I consent to the use of my voice..."). Uses MediaRecorder API.
3. Name the voice, set description, preview submitted samples.
4. Processing state — polls `GET /api/voice/clone/:id/status` every 3s.

#### `VoiceLibraryPage`
**Location:** `app/voice-library/page.tsx`  
**Responsibility:** Full-page voice management. Tabs: My Clones | Library | Favorites. Each voice card shows: name, preview button, "Use in Editor" button, usage count, created date.

---

### 4.2 Backend Services

#### `VoiceService` (Orchestration Layer)
**Location:** `server/services/VoiceService.ts`

The single entry point for all voice operations from API routes. Validates authorization, checks rate limits, delegates to adapters, persists results.

```typescript
class VoiceService {
  constructor(
    private adapter: IVoiceProvider,
    private assetService: AudioAssetService,
    private db: PrismaClient,
    private jobService: JobService,
  ) {}

  async generateSpeech(input: GenerateSpeechInput, userId: string): Promise<GenerateSpeechResult>
  async listVoices(userId: string): Promise<Voice[]>
  async getGeneration(generationId: string, userId: string): Promise<VoiceGeneration>
  async getProjectGenerations(projectId: string, userId: string): Promise<VoiceGeneration[]>
  async deleteGeneration(generationId: string, userId: string): Promise<void>
}
```

#### `IVoiceProvider` (Interface — never call ElevenLabs directly outside this)
**Location:** `server/adapters/IVoiceProvider.ts`

```typescript
interface IVoiceProvider {
  generateSpeech(input: TTSInput): Promise<TTSOutput>
  listVoices(): Promise<ProviderVoice[]>
  getVoice(providerVoiceId: string): Promise<ProviderVoice>
  createClone(input: CloneInput): Promise<CloneOutput>
  deleteClone(providerCloneId: string): Promise<void>
  getCloneStatus(providerCloneId: string): Promise<CloneStatus>
}

interface TTSInput {
  text: string;
  providerVoiceId: string;
  settings: VoiceSettings;
  outputFormat: 'mp3_44100_128' | 'mp3_22050_32' | 'pcm_24000';
}

interface TTSOutput {
  audioBuffer: Buffer;
  durationMs: number;
  characterCount: number;
}
```

#### `ElevenLabsAdapter`
**Location:** `server/adapters/ElevenLabsAdapter.ts`

Implements `IVoiceProvider`. Single file. Owns all ElevenLabs HTTP calls. Uses `node-fetch` or native `fetch` in Node 18+. Never imported by anything except the DI container.

```typescript
class ElevenLabsAdapter implements IVoiceProvider {
  private readonly baseUrl = 'https://api.elevenlabs.io/v1';
  private readonly apiKey: string; // from process.env.ELEVENLABS_API_KEY

  async generateSpeech(input: TTSInput): Promise<TTSOutput> {
    const res = await fetch(
      `${this.baseUrl}/text-to-speech/${input.providerVoiceId}`,
      {
        method: 'POST',
        headers: {
          'xi-api-key': this.apiKey,
          'Content-Type': 'application/json',
          'Accept': 'audio/mpeg',
        },
        body: JSON.stringify({
          text: input.text,
          model_id: 'eleven_turbo_v2_5', // fastest, lowest latency
          voice_settings: {
            stability: input.settings.stability,
            similarity_boost: input.settings.similarityBoost,
            style: input.settings.style ?? 0,
            use_speaker_boost: true,
          },
          output_format: input.outputFormat,
        }),
      }
    );

    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new VoiceProviderError(res.status, err);
    }

    const audioBuffer = Buffer.from(await res.arrayBuffer());
    const durationMs = await estimateMp3Duration(audioBuffer); // local utility
    
    return { audioBuffer, durationMs, characterCount: input.text.length };
  }
}
```

**Error handling:** `VoiceProviderError` wraps ElevenLabs status codes. The VoiceService maps these to user-facing messages:
- 401 → "Voice service configuration error" (log: missing API key)
- 422 → "Script contains unsupported characters"  
- 429 → "Voice generation limit reached, try again in a moment"
- 500 → "Voice generation failed, retrying…"

#### `AudioAssetService`
**Location:** `server/services/AudioAssetService.ts`

Owns all interactions with Cloudflare R2 (or S3). Generates waveform peak data. Manages asset lifecycle.

```typescript
class AudioAssetService {
  async upload(buffer: Buffer, userId: string, meta: AudioMeta): Promise<AudioAsset>
  async getSignedUrl(assetId: string, userId: string): Promise<string>
  async generateWaveformPeaks(assetId: string): Promise<number[]>  // ffmpeg
  async markOrphaned(assetId: string): Promise<void>
  async deleteAsset(assetId: string): Promise<void>
  async cleanOrphaned(olderThanDays: number): Promise<number>  // cron target
}
```

Waveform peak generation uses `fluent-ffmpeg` to extract 200 amplitude data points:
```
ffmpeg -i input.mp3 -filter:a "aformat=channel_layouts=mono,asetnsamples=200" \
  -f data -codec:a pcm_s16le output.raw
```
Output stored in DB as `waveform_peaks: number[]` (200 values, -1.0 to 1.0). Never regenerated after first creation — immutable.

#### `VoiceCloneService`
**Location:** `server/services/VoiceCloneService.ts`

Handles the multi-step clone creation flow. Designed around the constraint that ElevenLabs clone creation is a long-running async operation (1–30 minutes depending on sample quality).

```typescript
class VoiceCloneService {
  async initClone(userId: string, name: string): Promise<VoiceClone>
  async addSample(cloneId: string, audioBuffer: Buffer, filename: string): Promise<CloneSample>
  async submitClone(cloneId: string, consentAudioBuffer: Buffer): Promise<void>
  async pollCloneStatus(cloneId: string): Promise<CloneStatus>
  async deleteClone(cloneId: string, userId: string): Promise<void>
}
```

#### `JobService`
**Location:** `server/services/JobService.ts`

MVP implementation: jobs stored in DB, polling-based. Growth implementation: BullMQ + Redis. The API contract is identical — callers never know which backend is active.

```typescript
interface IJobService {
  enqueue(type: JobType, input: JobInput, userId: string): Promise<Job>
  getJob(jobId: string, userId: string): Promise<Job>
  cancelJob(jobId: string, userId: string): Promise<void>
  // Internal:
  processJob(jobId: string): Promise<void>
}
```

---

## 5. Part 3 — Timeline Integration

This section is informed by the known architectural issues in `Timeline.tsx` (memory leaks, re-render storms, stale closures) and `StudioPageClient.tsx` (broken undo, broken context menu, infinite save loop risk).

### 5.1 Timeline Item Schema Extension

The existing `TimelineItem` type is extended with two new optional fields:

```typescript
interface TimelineItem {
  // === Existing fields ===
  id: string;
  layerId: string;
  type: 'video' | 'image' | 'audio' | 'text';
  startTime: number;    // ms from project start
  duration: number;     // ms
  src?: string;

  // === New fields (voice integration) ===
  sourceType?: 'uploaded' | 'generated' | 'recorded';  // undefined = legacy/uploaded
  generationId?: string;   // FK to VoiceGeneration.id (only when sourceType === 'generated')
  waveformPeaks?: number[]; // 200 values, -1.0 to 1.0 (preloaded for render performance)
}
```

**Why extend rather than subtype?** The existing timeline renders items polymorphically. Introducing a `VoiceTimelineItem` subtype would require type guards throughout the timeline render pipeline — a refactor risk. Extending with optional fields is backward compatible and passes through existing layers without modification.

### 5.2 Dedicated Voice Layer

Generated voice items land on a dedicated `voice` layer (layerId: `voice-{projectId}`). This layer is:
- Created automatically on first voice generation for a project
- Pinned below the video layer and above the music layer in the layer panel
- Rendered with a purple tint to distinguish from uploaded audio

Do not auto-place generated audio on the first available audio layer. Creators import music on audio layers. Mixing generated voice with background music on the same layer causes timeline conflict bugs.

### 5.3 Timeline Item Creation Flow

```typescript
// In VoiceStudioPanel, after generation completes:
async function insertToTimeline(generation: VoiceGeneration) {
  const voiceLayerId = await ensureVoiceLayer(projectId); // idempotent
  
  const item: TimelineItem = {
    id: crypto.randomUUID(),
    layerId: voiceLayerId,
    type: 'audio',
    startTime: capturedScrubheadPosition, // captured at "Generate" click time, NOT at insert time
    duration: generation.durationMs,
    src: generation.audioAsset.cdnUrl,
    sourceType: 'generated',
    generationId: generation.id,
    waveformPeaks: generation.audioAsset.waveformPeaks,
  };

  // Route through existing undo/redo system
  dispatch({ type: 'TIMELINE_ADD_ITEM', payload: item });
  // ^ This is the ONLY correct insertion path. Never mutate timeline state directly.
}
```

**Critical:** Capture `scrubheadPosition` at "Generate" click time, not at "Add to Timeline" click time. A creator will often move the playhead while waiting for generation. If position is captured late, the audio lands in the wrong place.

### 5.4 Undo/Redo Compatibility

Every timeline mutation routes through the existing dispatch/undo system. The voice panel must:
1. Never mutate `timelineItems` state directly
2. Use `dispatch({ type: 'TIMELINE_ADD_ITEM' })` and `dispatch({ type: 'TIMELINE_REMOVE_ITEM' })` for insert/remove
3. "Replace with regeneration" is implemented as: `TIMELINE_REMOVE_ITEM` (old) + `TIMELINE_ADD_ITEM` (new) as a single batched transaction — so undo reverses both atomically

If the existing undo system does not support batched transactions, do not work around it. Add `TIMELINE_BATCH` action support first:
```typescript
dispatch({
  type: 'TIMELINE_BATCH',
  payload: [
    { type: 'TIMELINE_REMOVE_ITEM', payload: { id: oldItemId } },
    { type: 'TIMELINE_ADD_ITEM', payload: newItem },
  ]
});
```

### 5.5 Waveform Rendering on Timeline Item

The `waveformPeaks` array (200 values) is pre-baked server-side and stored in the DB. On the timeline, the audio item renders its waveform by drawing the peaks on a `<canvas>` element sized to the item's pixel width.

```typescript
// WaveformCanvas.tsx
function WaveformCanvas({ peaks, width, height }: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !peaks.length) return;
    const ctx = canvas.getContext('2d');
    const step = width / peaks.length;
    
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = '#a855f7'; // voice layer purple
    
    peaks.forEach((peak, i) => {
      const barHeight = Math.abs(peak) * height;
      const x = i * step;
      const y = (height - barHeight) / 2;
      ctx.fillRect(x, y, Math.max(step - 1, 1), barHeight);
    });
  }, [peaks, width, height]);

  return <canvas ref={canvasRef} width={width} height={height} />;
}
```

This canvas draw runs once per resize. Do not run it inside a `useEffect` with no cleanup — add a `ResizeObserver` and clean it up:

```typescript
useEffect(() => {
  const observer = new ResizeObserver(() => drawWaveform());
  observer.observe(canvasRef.current);
  return () => observer.disconnect();
}, [peaks]);
```

### 5.6 Duration Handling

ElevenLabs does not return audio duration in the API response. Duration is computed from the audio buffer server-side using ffprobe before the asset is stored:

```
ffprobe -v error -show_entries format=duration -of json input.mp3
```

This gives millisecond-accurate duration. It is stored in `AudioAsset.durationMs` and propagated to the `TimelineItem.duration` field. Never estimate duration from character count — character-to-duration ratio varies by 3× across voices and speaking rates.

### 5.7 Replacement Flow (Regeneration → Timeline Update)

When a creator regenerates audio and wants to replace the timeline item:

```typescript
async function replaceTimelineItem(
  oldItemId: string,
  newGeneration: VoiceGeneration
) {
  // 1. Find the existing timeline item
  const oldItem = timelineItems.find(i => i.id === oldItemId);
  if (!oldItem) return;

  // 2. Mark old asset as potentially orphaned (if this was the only usage)
  await api.voice.assets.checkOrphan(oldItem.generationId);

  // 3. Construct new item preserving position and layer
  const newItem: TimelineItem = {
    ...oldItem,
    id: crypto.randomUUID(),        // NEW id
    generationId: newGeneration.id, // NEW generation
    src: newGeneration.audioAsset.cdnUrl,
    duration: newGeneration.durationMs, // May differ from old
    waveformPeaks: newGeneration.audioAsset.waveformPeaks,
  };

  // 4. Batch dispatch for atomic undo
  dispatch({
    type: 'TIMELINE_BATCH',
    payload: [
      { type: 'TIMELINE_REMOVE_ITEM', payload: { id: oldItemId } },
      { type: 'TIMELINE_ADD_ITEM', payload: newItem },
    ]
  });
}
```

---

## 6. Part 4 — Voice Cloning System

### 6.1 Legal Requirements (Non-Negotiable)

Voice cloning without explicit consent is illegal in multiple jurisdictions (EU AI Act, US state laws). Muejam must implement:

1. **Consent Recording:** User records a 10-second statement: *"I, [name], give consent to Muejam Studio to create and use a synthetic voice based on my recordings."* Stored permanently, even after clone deletion.

2. **ToS Acknowledgment:** Explicit checkbox: "I confirm these are recordings of my own voice or I have legal rights to clone this voice." Timestamp + user agent stored.

3. **Clone Deletion ≠ Consent Deletion:** When a clone is deleted, the ElevenLabs clone is removed, but `VoiceClone.consentAudioUrl` and the DB record remain indefinitely for legal audit.

4. **Third-party Voice Protection:** No celebrity/public figure voice cloning. Content moderation on sample uploads is outside MVP scope — add a report mechanism and human review queue.

### 6.2 Upload Requirements

| Requirement | Value | Enforcement |
|---|---|---|
| Min total duration | 30 seconds | Server-side ffprobe |
| Max total duration | 30 minutes | Server-side ffprobe |
| Min per-file duration | 5 seconds | Server-side |
| Accepted formats | WAV, MP3, M4A, FLAC | MIME + magic bytes |
| Max file size | 50 MB per file | Multipart upload limit |
| Max files | 25 | API input validation |
| Background noise | Not validated MVP | Future: SNR check |
| Sample rate | Any (ElevenLabs resamples) | No restriction |

### 6.3 Clone Creation Flow

```
State: DRAFT → SAMPLES_UPLOADED → CONSENT_RECORDED → SUBMITTED → PROCESSING → ACTIVE | FAILED
```

The clone record is created in `DRAFT` state immediately on wizard open. Samples are uploaded to R2 progressively (each file independently). This means:
- If the wizard is closed mid-upload, samples are not lost
- The wizard can resume from the last state on re-open
- Only `SUBMITTED` clones are sent to ElevenLabs

**ElevenLabs IVC (Instant Voice Cloning)** is used for MVP — results in ~60 seconds. ElevenLabs **PVC (Professional Voice Cloning)** is deferred to growth phase — requires more samples, 1–24h processing, but produces higher quality.

### 6.4 Clone Validation

After ElevenLabs creates the clone, a validation step generates a 5-second test phrase ("The quick brown fox jumps over the lazy dog") with the new voice. This test generation:
1. Verifies the clone is functional
2. Gives the creator a preview before using it in a project
3. Is stored as the voice's preview audio in the Voice Library

If the test generation fails, the clone is marked `FAILED` with a user-facing error. Common failure: insufficient audio quality (usually < 30s of actual speech after silence removal).

### 6.5 Clone Storage Architecture

```
R2 Bucket: muejam-voice-assets/
├── clones/{userId}/{cloneId}/
│   ├── samples/
│   │   ├── sample_0.mp3
│   │   └── sample_1.mp3
│   ├── consent.webm
│   └── preview.mp3
├── generations/{userId}/{generationId}/
│   ├── audio.mp3
│   └── waveform.json
└── temp/{userId}/
    └── uploads/          ← cleaned after 24h
```

### 6.6 Clone Permissions

```
VoiceClone.visibility: 'private' | 'shared' | 'public'
```
- `private` — only the owning user
- `shared` — users in the same workspace/team (future: team feature)
- `public` — appears in the Muejam community voice library (creator opts in)

Public clones earn credits when other creators use them (future revenue mechanic).

### 6.7 Clone Deletion

```typescript
async function deleteClone(cloneId: string, userId: string) {
  const clone = await db.voiceClone.findFirst({
    where: { id: cloneId, userId },
    include: { voice: true }
  });

  if (!clone) throw new NotFoundError();

  // 1. Remove from ElevenLabs (non-blocking failure — log and continue)
  await adapter.deleteClone(clone.voice.providerVoiceId).catch(logger.error);

  // 2. Delete sample audio from R2 (consent audio is NEVER deleted)
  await assetService.deleteSamples(cloneId);

  // 3. Mark voice as DELETED — do not hard-delete (preserves generation history)
  await db.voice.update({
    where: { id: clone.voiceId },
    data: { status: 'DELETED', deletedAt: new Date() }
  });

  // 4. Voice clone record: mark deleted, retain consent fields
  await db.voiceClone.update({
    where: { id: cloneId },
    data: { status: 'DELETED', deletedAt: new Date() }
    // consentAudioUrl NOT nulled — legal retention
  });
}
```

Past timeline items using this voice remain functional — their audio is in R2 and unaffected. The voice just disappears from the selector dropdown.

---

## 7. Part 5 — Job Queue System

### 7.1 Why Async from Day One

ElevenLabs TTS calls average 2–6 seconds (turbo model). Voice cloning averages 30–90 seconds. These are network I/O calls that must not block a Next.js API route thread.

The deeper reason for an async job system: **autosave compatibility**. The autosave system runs on a periodic interval. If a generation is in-flight and autosave fires, the project state must be consistent — the pending generation must be represented in the saved state, not lost mid-flight.

### 7.2 MVP: DB-Backed Jobs with Polling

No Redis, no BullMQ. Jobs are rows in `generation_jobs`. The API route:
1. Creates the job row with status `PENDING`
2. Triggers an async server function (Next.js background function or Vercel background job)
3. Returns the job ID to the client immediately (HTTP 202)
4. Client polls `GET /api/jobs/:id` every 2 seconds

```typescript
// MVP job processing — runs in background after route returns
async function processVoiceGenerationJob(jobId: string) {
  await db.generationJob.update({ where: { id: jobId }, data: { status: 'PROCESSING' } });

  try {
    const job = await db.generationJob.findUnique({ where: { id: jobId } });
    const input = job.input as VoiceGenerationJobInput;

    // 1. Check cache
    const cacheKey = hashGenerationInput(input);
    const cached = await db.voiceGeneration.findFirst({ where: { cacheKey } });
    if (cached) {
      await db.generationJob.update({
        where: { id: jobId },
        data: { status: 'COMPLETED', output: { generationId: cached.id } }
      });
      return;
    }

    // 2. Generate
    const ttsOutput = await elevenLabsAdapter.generateSpeech(input);

    // 3. Store asset
    const asset = await audioAssetService.upload(ttsOutput.audioBuffer, job.userId, {
      durationMs: ttsOutput.durationMs,
      characterCount: ttsOutput.characterCount,
    });

    // 4. Generate waveform
    await audioAssetService.generateWaveformPeaks(asset.id);

    // 5. Persist generation
    const generation = await db.voiceGeneration.create({ data: { ...input, cacheKey, audioAssetId: asset.id } });

    // 6. Complete job
    await db.generationJob.update({
      where: { id: jobId },
      data: { status: 'COMPLETED', output: { generationId: generation.id } }
    });
  } catch (err) {
    const retryCount = (await db.generationJob.findUnique({ where: { id: jobId } }))?.retries ?? 0;
    
    if (retryCount < 3) {
      await db.generationJob.update({
        where: { id: jobId },
        data: { status: 'PENDING', retries: retryCount + 1 }
      });
      // re-enqueue with exponential backoff
      setTimeout(() => processVoiceGenerationJob(jobId), 2 ** retryCount * 1000);
    } else {
      await db.generationJob.update({
        where: { id: jobId },
        data: { status: 'FAILED', errorMessage: String(err) }
      });
    }
  }
}
```

### 7.3 Growth: BullMQ + Redis

When daily generation volume exceeds ~500 (early growth), replace the setTimeout retry loop with BullMQ. The `IJobService` interface ensures zero changes to VoiceService, API routes, or frontend.

```typescript
// BullMQ implementation of IJobService
class BullMQJobService implements IJobService {
  private queue: Queue;

  constructor(redisConnection: Redis) {
    this.queue = new Queue('voice-generation', { connection: redisConnection });
  }

  async enqueue(type: JobType, input: JobInput, userId: string): Promise<Job> {
    const dbJob = await db.generationJob.create({ data: { type, input, userId, status: 'PENDING' } });
    await this.queue.add(type, { jobId: dbJob.id }, {
      attempts: 3,
      backoff: { type: 'exponential', delay: 1000 },
      removeOnComplete: false, // keep for audit
    });
    return dbJob;
  }
}
```

### 7.4 Job State Machine

```
PENDING ──► PROCESSING ──► COMPLETED
    │              │
    │         (error + retries < 3)
    │              ▼
    └──────── PENDING (retry)
                   │
            (retries exhausted)
                   ▼
               FAILED
PENDING ──► CANCELLED  (user-initiated)
```

### 7.5 Client-Side Polling

```typescript
// useJobPoller.ts
function useJobPoller(jobId: string | null) {
  const [job, setJob] = useState<Job | null>(null);

  useEffect(() => {
    if (!jobId) return;
    let active = true;
    let timeoutId: ReturnType<typeof setTimeout>;

    async function poll() {
      if (!active) return;
      const result = await api.jobs.get(jobId);
      setJob(result);

      if (result.status === 'PENDING' || result.status === 'PROCESSING') {
        timeoutId = setTimeout(poll, 2000); // 2s polling interval
      }
    }

    poll();
    return () => {
      active = false;
      clearTimeout(timeoutId); // CRITICAL: prevent the memory leak/infinite polling
      // This is exactly the bug found in StudioPageClient.tsx
    };
  }, [jobId]);

  return job;
}
```

### 7.6 Autosave Compatibility

The autosave system must be aware of in-flight generation jobs. Before saving, the project serializer checks for any `PENDING` or `PROCESSING` jobs associated with the project:

```typescript
// In autosave logic (wherever the existing autosave interval fires):
async function buildProjectSnapshot(projectId: string): Promise<ProjectSnapshot> {
  const pendingJobs = await db.generationJob.findMany({
    where: { projectId, status: { in: ['PENDING', 'PROCESSING'] } }
  });

  return {
    ...existingSnapshot,
    pendingVoiceJobs: pendingJobs.map(j => j.id), // Saved to snapshot
  };
}
```

On project load, pending jobs are resumed automatically — the client re-subscribes to polling for any `PENDING` job IDs in the loaded snapshot.

### 7.7 Cancellation

```typescript
async function cancelJob(jobId: string, userId: string): Promise<void> {
  const job = await db.generationJob.findFirst({ where: { id: jobId, userId } });
  if (!job) throw new NotFoundError();
  if (!['PENDING', 'PROCESSING'].includes(job.status)) return; // idempotent

  await db.generationJob.update({ where: { id: jobId }, data: { status: 'CANCELLED' } });

  // MVP: flag is checked at start of next poll cycle in processJob
  // BullMQ: await queue.remove(jobId) — graceful drain
}
```

---

## 8. Part 6 — Cost Optimization

### 8.1 ElevenLabs Pricing (as of 2025)

| Plan | Price | Characters/mo | Per 1k chars |
|---|---|---|---|
| Creator | $22/mo | 100,000 | ~$0.22 |
| Pro | $99/mo | 500,000 | ~$0.20 |
| Scale | $330/mo | 2,000,000 | ~$0.165 |
| Business | $1,320/mo | 10,000,000 | ~$0.132 |

**For a 60-second voiceover:** ~750 characters average → $0.15–0.165 per minute at Creator tier.

### 8.2 Three-Phase Cost Architecture

#### Phase 1: MVP (0–1,000 generations/month)
- **ElevenLabs plan:** Creator ($22/mo)
- **Storage:** Cloudflare R2 — $0.015/GB/mo + $0.36/million read requests. At 50 MB/generation × 1,000 = 50 GB → ~$0.75/mo storage.
- **No cache layer:** Volume too low to justify Redis cost
- **Total marginal cost per generation:** ~$0.10–0.18

#### Phase 2: Growth (1,000–20,000 generations/month)
- **ElevenLabs plan:** Pro or Scale
- **Cache:** Hash-based deduplication in PostgreSQL (cacheKey column). Estimated 20–30% cache hit rate on repeated scripts.
- **Storage:** R2 stays cheap. Set 30-day TTL on orphaned assets via cron.
- **Redis:** Upstash Redis ($0–10/mo for this volume) for job queue
- **Total marginal cost per generation:** ~$0.07–0.12 (after cache savings)

#### Phase 3: Scale (20,000+ generations/month)
- **ElevenLabs plan:** Business or enterprise negotiate
- **CDN optimization:** Serve audio from Cloudflare CDN edge cache. Cache-Control: public, max-age=31536000 (audio is immutable once generated)
- **Streaming TTS:** Use ElevenLabs streaming API for long scripts — first audio byte in <400ms, don't wait for full buffer
- **Per-user budgets:** Track character usage per user per billing period. Block generation at limit with upgrade prompt.
- **Asset compression:** Store as mp3_22050_32 (half-rate) for preview, mp3_44100_128 (full quality) for final. Serve preview quality in timeline, full quality on export.

### 8.3 Cache Strategy

Cache key: `SHA-256(text + voiceId + stability + similarityBoost + model_id)`

```typescript
function hashGenerationInput(input: VoiceGenerationInput): string {
  const canonical = JSON.stringify({
    text: input.text,
    voiceId: input.voiceId,
    stability: input.settings.stability,
    similarityBoost: input.settings.similarityBoost,
    model: 'eleven_turbo_v2_5',
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}
```

On cache hit: return the existing generation's asset URL directly — zero API calls, zero cost.

Cache invalidation: none needed. Voice generation is deterministic within a session (ElevenLabs uses a fixed seed per voice). If the user changes any input, the hash changes, and a new generation is requested.

### 8.4 Asset Lifecycle Management

```
Generated → status: ACTIVE (linked to ≥1 timeline item)
Removed from timeline → status: ORPHANED, orphanedAt: timestamp
Cron (daily) → delete ORPHANED assets older than 30 days from R2 + DB
Clone deleted → samples deleted immediately, consent retained forever
```

### 8.5 Voice Reuse Strategy

The Voice Reuse Panel (future feature, ~Month 3): when a creator opens a new project, suggest: "You've generated 12 minutes of voiceover in this voice. Use existing clips?" This surfaces previously generated audio segments that can be reused without re-generation. Particularly valuable for intros/outros creators reuse across videos.

---

## 9. Part 7 — Security Design

### 9.1 API Key Management

```
NEVER: pass ELEVENLABS_API_KEY to the browser
NEVER: expose it in Next.js public env (NEXT_PUBLIC_*)
ALWAYS: use it only in server-side code (API routes, server actions)
```

The `ElevenLabsAdapter` reads `process.env.ELEVENLABS_API_KEY` at construction time. This constructor runs only in Node.js context. If the adapter is accidentally imported in a browser bundle, the Next.js build will error on `process.env` access — add an explicit guard:

```typescript
if (typeof window !== 'undefined') {
  throw new Error('ElevenLabsAdapter must not be instantiated in browser context');
}
```

Rotate the API key monthly. Store in Vercel environment variables (or AWS Secrets Manager at scale). Never commit to git.

### 9.2 Rate Limiting

Two layers:

**Layer 1 — API Route Level (Next.js middleware):**
```typescript
// middleware.ts
const rateLimiter = new Ratelimit({
  redis: upstashRedis,
  limiter: Ratelimit.slidingWindow(10, '60 s'), // 10 generations/min per user
});

export async function middleware(req: NextRequest) {
  if (req.nextUrl.pathname.startsWith('/api/voice/generate')) {
    const userId = await getUserIdFromRequest(req);
    const { success } = await rateLimiter.limit(userId);
    if (!success) return NextResponse.json({ error: 'Rate limit exceeded' }, { status: 429 });
  }
}
```

**Layer 2 — Monthly Character Budget:**
```typescript
// In VoiceService.generateSpeech():
const monthlyUsage = await db.voiceGeneration.aggregate({
  where: { userId, createdAt: { gte: startOfMonth() } },
  _sum: { characterCount: true },
});

const budget = await getUserCharacterBudget(userId);
if (monthlyUsage._sum.characterCount + input.text.length > budget) {
  throw new BudgetExceededError();
}
```

### 9.3 Upload Validation

All audio uploads validated on the server before reaching R2 or ElevenLabs:

```typescript
async function validateAudioUpload(buffer: Buffer, filename: string): Promise<void> {
  // 1. Magic bytes check (not just Content-Type header, which is user-controlled)
  const magic = buffer.slice(0, 12);
  const isMP3 = magic.slice(0, 3).equals(Buffer.from([0xFF, 0xFB, 0x90]))
    || magic.slice(0, 3).toString() === 'ID3';
  const isWAV = magic.slice(0, 4).toString() === 'RIFF';
  const isM4A = magic.slice(4, 12).toString() === 'ftypM4A ';
  const isFLAC = magic.slice(0, 4).toString() === 'fLaC';

  if (!isMP3 && !isWAV && !isM4A && !isFLAC) {
    throw new ValidationError('Unsupported audio format');
  }

  // 2. Size check
  if (buffer.length > 50 * 1024 * 1024) {
    throw new ValidationError('File exceeds 50 MB limit');
  }

  // 3. Duration check (ffprobe)
  const duration = await getAudioDurationMs(buffer);
  if (duration < 5000) throw new ValidationError('Audio must be at least 5 seconds');
  if (duration > 30 * 60 * 1000) throw new ValidationError('Audio must not exceed 30 minutes');
}
```

### 9.4 Voice Ownership Verification

Every API endpoint that touches a voice, generation, or asset verifies ownership:

```typescript
// Reusable ownership guard
async function requireVoiceOwnership(voiceId: string, userId: string) {
  const voice = await db.voice.findFirst({ where: { id: voiceId, userId } });
  if (!voice) throw new ForbiddenError(); // 403, not 404 — don't leak existence
}
```

No endpoint accepts a `voiceId` without running this check. The ElevenLabs `providerVoiceId` is never exposed in API responses — only internal `voiceId` is client-visible.

### 9.5 Abuse Prevention

- **Consent audio analysis (MVP+):** Run a duration check on the consent recording — if it's < 5 seconds, reject (user is trying to skip the consent step with a short clip).
- **Duplicate sample detection:** Hash each uploaded sample. Reject if same hash appears > 5 times across the platform (bot farming detection).
- **Generation throttle on failures:** If a user hits 3 consecutive generation failures in 10 minutes, pause further generation for 5 minutes (prevents hammering ElevenLabs under error conditions — the exact pattern that could cause the infinite loop risk found in StudioPageClient).
- **DMCA-ready deletion:** Admin API to `DELETE /api/admin/voice-clone/:id` for legal takedown compliance. Requires separate admin token.

---

## 10. Part 8 — Future Roadmap

The architecture today must not require a rewrite for these features. Here is how each future capability slots in:

### 10.1 AI Script Generation
**Fits today's design:** Add `POST /api/voice/script/generate` that calls Claude/GPT with a topic prompt and returns text to the `VoiceScriptEditor`. The editor is already a controlled component — this just pre-fills it. Zero changes to voice generation, timeline, or storage.

### 10.2 Multi-Speaker Conversations
**Fits today's design:** The VoiceGenerationJob input grows a `segments: Array<{text, voiceId}>` array. The job processor generates each segment, concatenates audio (with `ffmpeg concat`), and creates multiple timeline items — one per speaker, on different sub-layers within the voice layer. The `IVoiceProvider` interface is unchanged.

### 10.3 AI Voice Agents
**Requires:** WebSocket streaming endpoint. ElevenLabs conversational AI API. The `ElevenLabsAdapter` gains a `streamConversation()` method. The `IVoiceProvider` interface is extended (never changed — only added to). Voice Studio Panel gets a "Live" mode tab.

### 10.4 Dubbing & Translation
**Requires:** A `TranslationService` that wraps DeepL or Claude. The dubbing pipeline: `VideoTrack → extract audio → transcribe (Whisper already integrated) → translate → TTS in target language → lip-sync (Sync Labs API)`. Each step is an independent service. The `JobType` enum gains `'DUB_VIDEO'`. The timeline integration is identical — the output is still an audio asset.

### 10.5 Lip Sync
**Requires:** Sync Labs or D-ID API adapter (implements `ILipSyncProvider`). Input: video clip + audio asset. Output: new video clip. Stored as a video asset, not audio. Lands on the video layer, not voice layer. The timeline integration is already designed for this (TimelineItem type union).

### 10.6 Podcast Generation
**Requires:** Multi-speaker job + intro/outro template + chapter markers. The job system already supports batched steps. A `PodcastGenerationJob` becomes a sequence of sub-jobs: `[script, speaker1_generation, speaker2_generation, music_mix, export]`. All sub-jobs use existing services.

### 10.7 Character Voices
**Requires:** Voice tags/categories in `Voice.metadata`. A character voice is just a voice with `{ isCharacter: true, characterName: 'Narrator', characterDescription: '...' }`. The UI gains a Character Voices tab in the Voice Library. Zero new backend services.

### 10.8 Provider Flexibility
If ElevenLabs doubles pricing, add a `CartesiaAdapter` (or `PlayHTAdapter`) implementing `IVoiceProvider`. Change one line in the DI container:

```typescript
// Before:
const voiceProvider = new ElevenLabsAdapter(process.env.ELEVENLABS_API_KEY);
// After:
const voiceProvider = new CartesiaAdapter(process.env.CARTESIA_API_KEY);
```

Every service, every API route, every frontend component is unaffected.

---

## 11. Database Schema

```sql
-- Voice providers available to users (ElevenLabs library + user clones)
CREATE TABLE voices (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name          VARCHAR(255) NOT NULL,
  description   TEXT,
  provider      VARCHAR(50) NOT NULL DEFAULT 'elevenlabs', -- future: 'cartesia', 'playht'
  provider_voice_id VARCHAR(255) NOT NULL,  -- ElevenLabs voice ID
  type          VARCHAR(50) NOT NULL,       -- 'library' | 'clone' | 'community'
  status        VARCHAR(50) NOT NULL DEFAULT 'active', -- 'active' | 'deleted'
  metadata      JSONB,                      -- preview_url, category, language, etc.
  is_favorite   BOOLEAN DEFAULT false,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at    TIMESTAMPTZ,
  
  CONSTRAINT provider_voice_unique UNIQUE (user_id, provider, provider_voice_id)
);
CREATE INDEX voices_user_id_idx ON voices(user_id);
CREATE INDEX voices_status_idx ON voices(status) WHERE status = 'active';


-- Audio files stored in R2
CREATE TABLE audio_assets (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES users(id),
  storage_key    VARCHAR(512) NOT NULL UNIQUE,    -- R2 object key
  cdn_url        VARCHAR(1024) NOT NULL,          -- Cloudflare CDN URL
  mime_type      VARCHAR(100) NOT NULL DEFAULT 'audio/mpeg',
  duration_ms    INTEGER NOT NULL,
  size_bytes     INTEGER NOT NULL,
  waveform_peaks JSONB,                           -- number[200], -1.0 to 1.0
  status         VARCHAR(50) NOT NULL DEFAULT 'active', -- 'active' | 'orphaned' | 'deleted'
  orphaned_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_accessed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX audio_assets_user_id_idx ON audio_assets(user_id);
CREATE INDEX audio_assets_orphaned_idx ON audio_assets(status, orphaned_at) 
  WHERE status = 'orphaned';


-- Individual TTS generation records
CREATE TABLE voice_generations (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id         UUID NOT NULL REFERENCES users(id),
  project_id      UUID REFERENCES projects(id) ON DELETE SET NULL,
  voice_id        UUID NOT NULL REFERENCES voices(id),
  audio_asset_id  UUID NOT NULL REFERENCES audio_assets(id),
  text            TEXT NOT NULL,
  character_count INTEGER NOT NULL,
  settings        JSONB NOT NULL,   -- { stability, similarityBoost, model }
  cache_key       VARCHAR(64) NOT NULL,  -- SHA-256 of canonical input
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX voice_generations_user_id_idx ON voice_generations(user_id);
CREATE INDEX voice_generations_project_id_idx ON voice_generations(project_id);
CREATE INDEX voice_generations_cache_key_idx ON voice_generations(cache_key);


-- Voice clone records (separate from voice table)
CREATE TABLE voice_clones (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id             UUID NOT NULL REFERENCES users(id),
  voice_id            UUID REFERENCES voices(id) ON DELETE SET NULL,
  status              VARCHAR(50) NOT NULL DEFAULT 'draft',
    -- 'draft' | 'samples_uploaded' | 'consent_recorded' | 'submitted' | 'processing' | 'active' | 'failed' | 'deleted'
  elevenlabs_clone_id VARCHAR(255),    -- returned by ElevenLabs after submission
  consent_audio_url   VARCHAR(1024),   -- NEVER deleted (legal retention)
  consent_recorded_at TIMESTAMPTZ,
  tos_accepted_at     TIMESTAMPTZ,
  tos_user_agent      TEXT,
  error_message       TEXT,
  created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  submitted_at        TIMESTAMPTZ,
  completed_at        TIMESTAMPTZ,
  deleted_at          TIMESTAMPTZ
);
CREATE INDEX voice_clones_user_id_idx ON voice_clones(user_id);
CREATE INDEX voice_clones_status_idx ON voice_clones(status);


-- Individual sample files for a clone
CREATE TABLE clone_samples (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  clone_id     UUID NOT NULL REFERENCES voice_clones(id) ON DELETE CASCADE,
  storage_key  VARCHAR(512) NOT NULL,
  filename     VARCHAR(255) NOT NULL,
  duration_ms  INTEGER NOT NULL,
  size_bytes   INTEGER NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX clone_samples_clone_id_idx ON clone_samples(clone_id);


-- Async job tracking
CREATE TABLE generation_jobs (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      UUID NOT NULL REFERENCES users(id),
  project_id   UUID REFERENCES projects(id),
  type         VARCHAR(100) NOT NULL,  -- 'tts' | 'clone' | 'waveform' | 'export'
  status       VARCHAR(50) NOT NULL DEFAULT 'pending',
    -- 'pending' | 'processing' | 'completed' | 'failed' | 'cancelled'
  input        JSONB NOT NULL,
  output       JSONB,         -- set on completion: { generationId }
  error_message TEXT,
  retries      SMALLINT NOT NULL DEFAULT 0,
  max_retries  SMALLINT NOT NULL DEFAULT 3,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  started_at   TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX generation_jobs_user_id_idx ON generation_jobs(user_id);
CREATE INDEX generation_jobs_status_idx ON generation_jobs(status) 
  WHERE status IN ('pending', 'processing');
CREATE INDEX generation_jobs_project_id_idx ON generation_jobs(project_id);


-- Monthly usage tracking (materialized for fast budget checks)
CREATE TABLE voice_usage_monthly (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id           UUID NOT NULL REFERENCES users(id),
  month             DATE NOT NULL,      -- first day of month
  character_count   INTEGER NOT NULL DEFAULT 0,
  generation_count  INTEGER NOT NULL DEFAULT 0,
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  
  UNIQUE (user_id, month)
);
CREATE INDEX voice_usage_monthly_user_month_idx ON voice_usage_monthly(user_id, month);
```

---

## 12. API Contract

All routes protected by session auth (NextAuth or equivalent). Return `401` if unauthenticated.

### Voice Generation

```
POST /api/voice/generate
Content-Type: application/json

Request:
{
  "projectId": "uuid",
  "voiceId": "uuid",             // internal voice ID
  "text": "string (max 2500 chars)",
  "settings": {
    "stability": 0.5,            // 0.0–1.0
    "similarityBoost": 0.75,     // 0.0–1.0
    "style": 0.0                 // 0.0–1.0, default 0
  },
  "targetTimestampMs": 12000    // playhead position at generate time
}

Response 202:
{
  "jobId": "uuid"
}

Errors:
  400 — validation failure (text too long, invalid settings)
  402 — monthly budget exceeded
  429 — rate limit exceeded
```

```
GET /api/jobs/:jobId
Response 200:
{
  "id": "uuid",
  "status": "pending|processing|completed|failed|cancelled",
  "output": {           // only when status === 'completed'
    "generationId": "uuid"
  },
  "errorMessage": "string|null",
  "createdAt": "ISO8601",
  "updatedAt": "ISO8601"
}
```

```
GET /api/voice/generations/:generationId
Response 200:
{
  "id": "uuid",
  "voiceId": "uuid",
  "text": "string",
  "audioAsset": {
    "cdnUrl": "https://cdn.muejam.com/...",
    "durationMs": 4200,
    "waveformPeaks": [0.1, 0.3, ..., -0.2]  // 200 values
  },
  "createdAt": "ISO8601"
}
```

```
GET /api/voice/generations?projectId=uuid&limit=20&cursor=uuid
Response 200:
{
  "items": [VoiceGeneration],
  "nextCursor": "uuid|null"
}
```

```
POST /api/jobs/:jobId/cancel
Response 204
```

### Voice Library

```
GET /api/voice/library?type=library|clone|all&page=1
Response 200:
{
  "voices": [
    {
      "id": "uuid",
      "name": "string",
      "type": "library|clone",
      "previewUrl": "string",
      "isFavorite": false,
      "metadata": {}
    }
  ],
  "total": 42
}
```

```
POST /api/voice/favorites/:voiceId    → 201
DELETE /api/voice/favorites/:voiceId  → 204
```

### Voice Cloning

```
POST /api/voice/clone/init
Request: { "name": "string", "description": "string" }
Response 201: { "cloneId": "uuid" }
```

```
POST /api/voice/clone/:cloneId/samples
Content-Type: multipart/form-data
Body: audio file (< 50 MB)
Response 201: { "sampleId": "uuid", "durationMs": 45000 }
```

```
POST /api/voice/clone/:cloneId/consent
Content-Type: multipart/form-data
Body: consent audio recording (< 60s WebM)
Response 200: { "status": "consent_recorded" }
```

```
POST /api/voice/clone/:cloneId/submit
Response 202: { "jobId": "uuid" }
```

```
GET /api/voice/clone/:cloneId/status
Response 200: {
  "status": "draft|submitted|processing|active|failed",
  "voiceId": "uuid|null",  // populated when active
  "errorMessage": "string|null"
}
```

```
DELETE /api/voice/clone/:cloneId
Response 204
```

---

## 13. Risk Analysis

| Risk | Probability | Impact | Mitigation |
|---|---|---|---|
| ElevenLabs API outage | Medium | High | Circuit breaker + fallback error state in UI. Never auto-retry > 3×. |
| ElevenLabs API key leaked | Low | Critical | Server-only access, rotation policy, no client exposure. Key in secrets manager. |
| Runaway generation cost | Medium | High | Per-user monthly character budget enforced in VoiceService before any API call. Alert at 80% usage. |
| Infinite save loop triggered by voice jobs | Medium | High | Autosave checks job status before serializing. Never autosave during active generation. |
| Blob URL memory leak in audio preview | High | Medium | Explicit `URL.revokeObjectURL` in `useEffect` cleanup. Code review checklist item. |
| Voice clone consent legal exposure | Low | Critical | Consent audio retained indefinitely, ToS checkbox with timestamp, legal review before launch. |
| Waveform generation blocking API response | Medium | Medium | Waveform generation is async, queued as separate job after audio upload. Not on critical path. |
| R2 storage cost overrun | Low | Medium | 30-day orphan deletion cron. Storage cost monitoring alert at $50/mo. |
| ElevenLabs price increase | Medium | Medium | IVoiceProvider interface makes migration 1-day effort. Monitor quarterly. |
| Clone abuse (deepfakes, fraud) | Low | Critical | Mandatory consent recording. DMCA takedown endpoint. Report mechanism. Terms of Service. |

---

## 14. 30-Day Implementation Plan

### Week 1 (Days 1–7): Foundation

**Day 1–2:**
- [ ] Set up `IVoiceProvider` interface and `ElevenLabsAdapter`
- [ ] Unit tests for adapter (mock HTTP responses)
- [ ] `process.env.ELEVENLABS_API_KEY` wired up in Vercel
- [ ] `AudioAssetService` skeleton (R2 bucket configured)

**Day 3–4:**
- [ ] Database migrations: `voices`, `audio_assets`, `voice_generations`, `generation_jobs`
- [ ] `VoiceService` core: `generateSpeech()`, `listVoices()`
- [ ] MVP `JobService` (DB-backed, no Redis)

**Day 5–6:**
- [ ] API routes: `POST /api/voice/generate`, `GET /api/jobs/:id`, `GET /api/voice/generations/:id`
- [ ] `GET /api/voice/library` (fetches ElevenLabs voices, caches in DB for 24h)
- [ ] Rate limiting middleware (Upstash or simple in-memory for MVP)

**Day 7:**
- [ ] Integration test: generate speech end-to-end
- [ ] Verify audio stored in R2, URL accessible
- [ ] Verify waveform peaks generated (can be simplified for MVP: just 50 values)

---

### Week 2 (Days 8–14): Editor Integration

**Day 8–9:**
- [ ] `VoiceStudioPanel` component — layout and state machine
- [ ] `VoiceScriptEditor` — textarea + character count
- [ ] `VoiceSelector` — dropdown consuming `useVoiceLibrary()`
- [ ] `useJobPoller` hook — polling with cleanup

**Day 10–11:**
- [ ] `AudioPreviewPlayer` — HTML5 audio with object URL + cleanup
- [ ] Panel wire-up: Generate button → job → poll → preview
- [ ] Timeline layer: `ensureVoiceLayer()` utility
- [ ] Timeline item creation on "Add to Timeline"

**Day 12–13:**
- [ ] `WaveformCanvas` component for timeline items
- [ ] `GenerationHistoryList` — past generations for project
- [ ] "Replace" flow — batch dispatch for undo compatibility
- [ ] Scrubhead capture at click time

**Day 14:**
- [ ] End-to-end creator flow test: type → generate → preview → insert → undo
- [ ] Bug fixes
- [ ] QA on timeline item duration accuracy

---

### Week 3 (Days 15–21): Voice Library & Polish

**Day 15–16:**
- [ ] `VoiceLibraryPage` — My Voices, ElevenLabs Library, Favorites tabs
- [ ] Favorite toggle API + UI
- [ ] Voice preview audio clips (3-second clips pre-fetched from ElevenLabs)

**Day 17–18:**
- [ ] `voice_usage_monthly` tracking
- [ ] Monthly budget enforcement
- [ ] User-facing usage indicator ("1,234 / 10,000 characters used")
- [ ] Orphaned asset cleanup cron (Vercel cron job)

**Day 19–20:**
- [ ] Error states: rate limit, budget exceeded, provider error, network timeout
- [ ] Loading skeleton states on all async UI
- [ ] Panel persistence: last-used voice remembered per project

**Day 21:**
- [ ] Security review: verify API key not in any client bundle
- [ ] Performance review: panel open time < 200ms, generation < 8s p95
- [ ] MVP feature freeze

---

### Week 4 (Days 22–30): Voice Cloning (Parallel Track or Post-MVP)

**Day 22–24:**
- [ ] Database migrations: `voice_clones`, `clone_samples`
- [ ] `VoiceCloneService` — init, addSample, submitClone, pollStatus
- [ ] Clone API routes

**Day 25–27:**
- [ ] `VoiceCloneWizard` — 4-step wizard (upload, consent, configure, processing)
- [ ] Client-side upload validation (magic bytes, duration)
- [ ] `MediaRecorder`-based consent recording

**Day 28–29:**
- [ ] Clone status polling — integrate with `useJobPoller`
- [ ] Clone voice appears in Voice Library after activation
- [ ] Clone deletion flow

**Day 30:**
- [ ] Full QA pass: clone creation, TTS with clone voice, timeline insertion
- [ ] Legal review of consent flow with counsel
- [ ] Soft launch

---

## 15. Technical Decision Record (TDR)

### TDR-001: ElevenLabs Adapter Pattern
**Decision:** All ElevenLabs calls route through `IVoiceProvider` interface, not called directly.  
**Rationale:** Vendor lock-in prevention. ElevenLabs is 18 months old. The market for TTS APIs is rapidly evolving (Cartesia, PlayHT, Sesame, OpenAI TTS). The adapter costs one extra file and zero additional complexity. The alternative (direct ElevenLabs calls across multiple files) costs weeks of migration when pricing or reliability makes a switch necessary.  
**Rejected Alternative:** Direct ElevenLabs SDK usage. Fast to implement. Catastrophic to replace.

### TDR-002: Audio Stored in Muejam R2, Not ElevenLabs
**Decision:** Download audio buffer immediately after generation, upload to Cloudflare R2, serve from Muejam CDN.  
**Rationale:** ElevenLabs does not guarantee permanent storage of generated audio. Their API returns audio only at generation time. If Muejam relied on ElevenLabs storage, all past project audio would be at risk if the account is suspended, changes plans, or the provider sunsets the API. R2 costs are trivial ($0.015/GB/mo). Creator projects must be durable.  
**Rejected Alternative:** Return ElevenLabs streaming URL to client. Loses audio on account change, exposes API key via URL.

### TDR-003: Job System Abstracted from Day One
**Decision:** `IJobService` interface with MVP DB-backed implementation, designed for BullMQ drop-in.  
**Rationale:** The bugs already found in `StudioPageClient.tsx` — particularly the polling interval that was never cleared and the infinite save loop risk — stem from async operations not being properly managed. Baking an ad-hoc polling pattern directly into UI components repeats these mistakes. The IJobService abstraction is ~50 lines of interface code that prevents a category of architectural bugs.  
**Rejected Alternative:** Direct `useEffect` + `setTimeout` polling in the React component. Already proven harmful in this codebase.

### TDR-004: Waveform Peaks Precomputed Server-Side
**Decision:** 200 amplitude peak values computed via ffmpeg on the server at upload time, stored in DB as JSON.  
**Rationale:** Computing waveforms in the browser using Web Audio API requires the full audio file to be downloaded before the waveform renders. At 50MB/file, this creates a 5–15 second delay before the timeline item visually renders. Pre-computed peaks allow the timeline to render the waveform instantly from the DB payload included in the timeline item response.  
**Rejected Alternative:** Web Audio API waveform computation client-side. Too slow, blocks UI thread on large files.

### TDR-005: Generated Audio on Dedicated Voice Layer
**Decision:** All generated voice audio lands on a dedicated `voice-{projectId}` layer, not on ad-hoc audio layers.  
**Rationale:** Creators import background music on audio layers. Auto-placing generated voice on the first available audio layer creates collision risk — a creator's background music track could be pushed or overwritten. A dedicated voice layer is always predictable. Additionally, giving the voice layer a distinct visual style (purple waveform vs grey for music) improves the editing experience.  
**Rejected Alternative:** Auto-place on first available layer. Simple to implement, guarantees user confusion.

### TDR-006: Scrubhead Position Captured at Generate Time, Not Insert Time
**Decision:** The timeline playhead position is read and stored when "Generate" is clicked, and used as the default placement when "Add to Timeline" is clicked.  
**Rationale:** Creators routinely play the timeline to hear existing content while waiting for generation. If position is captured at "Add to Timeline" time, the audio will land at an arbitrary position the creator scrubbed to during the generation wait. This is a consistent source of creator frustration in competing tools. The "at generate time" default is almost always what the creator intended, and is always overridable by manual drag.  
**Rejected Alternative:** Capture position at insert time. Correct in theory, wrong in practice.

### TDR-007: Voice Clone Consent Audio Retained After Deletion
**Decision:** When a voice clone is deleted, the consent audio recording and ToS acceptance record are never deleted.  
**Rationale:** Legal liability. Regulatory requirements in multiple jurisdictions (EU AI Act Article 52, emerging US state laws) require demonstrable consent records. If a user later claims their voice was cloned without consent, Muejam must be able to produce the consent recording. Deletion of the operational clone is appropriate; deletion of the legal audit trail is not.  
**Rejected Alternative:** Delete all data on clone deletion. Simple. Creates liability.

---

*End of Blueprint — Version 1.0.0*  
*Ready for implementation sprint planning.*
