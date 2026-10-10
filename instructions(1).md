# AI Investigation & Repair Instructions
## GPU-Accelerated Video Extraction Failure

## 0. Mission

You are working inside a **large existing production-style software project with hundreds of folders/files**.

Your job is **not** to redesign the project. Your job is to:

1. Efficiently locate the complete implementation of the **GPU-accelerated video extraction feature**.
2. Determine exactly why the feature is not working.
3. Trace the failure through the real execution path, including configuration, dependencies, subprocesses, native libraries, GPU APIs, and error handling where applicable.
4. Make the **smallest safe change** that fixes the actual problem.
5. Verify the fix with reproducible tests.
6. Maintain one centralized investigation log at:
   - `AI_GPU_VIDEO_EXTRACTION_LOG.md`
7. Record important discoveries, inspected files, hypotheses, commands, test results, changes, and remaining uncertainty in that log.

Do not guess. Do not assume a similarly named file is the implementation. Follow the actual call/dependency path.

---

# 1. Absolute Rules

### Rule 1: Investigate before editing
Do not modify source code during the initial discovery/investigation phase.

First establish:
- project structure
- entry points
- relevant modules
- GPU/video libraries
- configuration
- extraction pipeline
- execution path
- reproduction method
- actual failure

### Rule 2: Do not scan everything blindly
The repository is large. Do NOT read hundreds of files sequentially.

Use a funnel strategy:
1. Repository structure
2. Technology/build/configuration discovery
3. Keyword/reference search
4. Entry-point discovery
5. Dependency/call-chain tracing
6. Targeted file inspection
7. Runtime reproduction
8. Fix
9. Verification

Prioritize files that are directly connected to the feature.

### Rule 3: Never invent architecture
Only state that a component is involved after finding evidence such as:
- import/reference
- function/method call
- configuration entry
- dependency declaration
- executable/subprocess invocation
- log/error reference
- test coverage
- runtime trace

### Rule 4: Preserve existing behavior
Do not perform unrelated cleanup, modernization, renaming, formatting-only changes, architecture rewrites, or dependency upgrades unless the bug requires them.

### Rule 5: Minimize changes
Prefer the smallest change that:
- fixes the root cause
- preserves current APIs/interfaces
- preserves CPU fallback behavior when the project has one
- does not silently disable GPU acceleration
- does not hide errors

### Rule 6: Never fake GPU acceleration
A "successful" extraction is NOT sufficient evidence that GPU acceleration works.

Verification must distinguish:
- extraction works
- GPU path was actually selected
- GPU work actually occurred
- CPU fallback was not silently used unless fallback is intended

### Rule 7: Log everything important
Use `AI_GPU_VIDEO_EXTRACTION_LOG.md` as the single source of truth for this investigation.

Do not create scattered investigation notes unless absolutely necessary.

### Rule 8: Re-read before changing
Before editing a target file, inspect enough surrounding code to understand:
- inputs
- outputs
- callers
- error handling
- configuration
- resource lifetime
- threading/process boundaries

---

# 2. Investigation Log Protocol

Create `AI_GPU_VIDEO_EXTRACTION_LOG.md` at the repository root if it does not exist.

If it already exists:
- read it before continuing
- preserve previous entries
- continue the investigation instead of replacing the history

Use this format:

## Investigation Metadata
- Started:
- Repository root:
- Branch/commit:
- OS:
- Runtime:
- GPU:
- Driver:
- Main language(s):
- Video stack:
- GPU stack:
- Current reported symptom:

## Status
- Phase:
- Current hypothesis:
- Confidence:
- Reproduction status:
- GPU-path verification status:
- Last updated:

## Repository Map
- Important top-level directories:
- Build/config files:
- Application entry points:
- Video-related directories:
- GPU-related directories:
- Tests:
- Scripts/tools:

## Relevant Files
Use a table:

| File | Role | Why Relevant | Evidence |
|---|---|---|---|
| path/to/file | extractor | calls GPU decode | function/call/import |
| path/to/file | config | selects backend | setting/reference |

Only include files that were actually inspected or strongly identified as relevant.

## Execution Path
Document the real path, for example:

`CLI/UI -> service -> job -> video extractor -> decoder -> GPU backend -> frame processing -> output`

For each step include:
- file
- symbol/function/class
- important configuration
- input/output
- failure/error handling

## Search History
For significant searches record:
- search term
- scope
- reason
- important result

Do not dump every trivial search. Record searches that materially changed the investigation.

## Hypotheses
Use:

### H1 - ...
- Evidence for:
- Evidence against:
- Test:
- Result:
- Status: OPEN / REJECTED / CONFIRMED

Never leave a hypothesis marked CONFIRMED without evidence.

## Reproduction
Record:
- exact command/UI action
- input file characteristics
- expected result
- actual result
- stdout
- stderr
- relevant logs
- exit code
- timing if useful

## Root Cause
Only fill this after sufficient evidence exists.

- Root cause:
- Evidence:
- Why the existing implementation fails:
- Why the proposed fix addresses it:

## Changes Made
| File | Change | Reason | Risk |
|---|---|---|---|

## Verification
Record every meaningful test:
- test name
- command
- expected result
- actual result
- GPU evidence
- CPU fallback evidence
- pass/fail

## Remaining Risks / Unknowns
List anything still uncertain.

## Final Summary
Fill this only when the repair is complete.

---

# 3. Phase 1 - Establish the Repository Boundary

Before searching for GPU/video code:

1. Confirm the exact repository/workspace root.
2. Determine whether it is:
   - Git repository
   - monorepo
   - multiple services/projects
   - generated/vendor-heavy repository
3. Identify excluded/noise locations:
   - `.git`
   - build output
   - generated files
   - caches
   - package/vendor directories
   - large binary/media directories
   - virtual environments
   - node_modules
   - build/dist/bin/obj/output/cache directories
4. Get a high-level directory tree.
5. Identify languages and frameworks from:
   - file extensions
   - package manifests
   - solution/project files
   - lock files
   - build files
   - Docker files
   - CI files
   - README/docs

Log the useful results, not the entire repository listing.

---

# 4. Phase 2 - Discover Video and GPU Technology

Search the repository for likely technology indicators.

### Video/extraction terms
Search for terms such as:

- video
- extract
- extractor
- extraction
- frame
- frames
- decode
- decoder
- demux
- ffmpeg
- avcodec
- avformat
- gstreamer
- opencv
- cv2
- mediafoundation
- directshow
- stream
- timestamp
- seek
- keyframe
- codec
- h264
- h265
- hevc
- av1
- nv12
- yuv
- mp4
- mkv
- mov
- avi

Also search for actual executable/library names found in manifests or code.

### GPU/acceleration terms
Search for:

- cuda
- cudart
- nvcc
- nvdec
- nvenc
- nvidia
- gpu
- device
- cuda device
- hardware acceleration
- hwaccel
- hwdevice
- d3d11
- d3d12
- dxva
- vulkan
- opencl
- metal
- vaapi
- videotoolbox
- qsv
- tensorrt
- torch cuda
- cupy
- pycuda
- opencv cuda

Do not assume NVIDIA is used. Determine the actual GPU stack from the project and machine.

### Configuration/backend terms
Search for:
- backend
- accelerator
- device_id
- gpu_id
- hardware
- acceleration
- decoder
- encoder
- codec
- provider
- runtime
- environment variable
- feature flag
- config key

---

# 5. Phase 3 - Find the Real Feature Entry Point

Do not start by editing the first file containing `gpu` or `video`.

Find how the user actually triggers extraction.

Possible entry points:
- CLI command
- HTTP endpoint
- API controller
- background job
- worker
- desktop GUI button
- service method
- scheduled task
- pipeline stage
- script
- command-line wrapper

Trace from the entry point forward until the actual extraction implementation is reached.

Also trace backwards from GPU/video implementation to determine who calls it.

The goal is to produce an evidence-backed execution path.

---

# 6. Phase 4 - Build a Targeted Dependency Graph

For every relevant layer, identify:

1. Caller
2. Target function/class
3. Imported dependency
4. Configuration
5. External executable/library
6. Input
7. Output
8. Error handling
9. CPU/GPU selection logic
10. Fallback logic

Look for boundaries where the GPU path can fail:

- wrong library loaded
- wrong binary
- missing DLL/shared library
- incompatible driver/runtime
- wrong GPU device index
- unsupported codec
- unsupported pixel format
- invalid FFmpeg arguments
- incorrect hardware context
- data copied between CPU/GPU incorrectly
- stream/pipe deadlock
- subprocess failure ignored
- stderr discarded
- exit code ignored
- exception swallowed
- asynchronous task failure not propagated
- initialization failure causing silent fallback
- configuration not loaded
- environment variable not present
- container/host GPU mismatch
- architecture mismatch
- version mismatch
- path quoting/escaping problem
- permission problem
- resource exhaustion
- incorrect frame conversion
- incorrect synchronization
- race condition

Only investigate categories supported by evidence from the project.

---

# 7. Phase 5 - Inspect Configuration and Environment

GPU video systems often fail outside the obvious source file.

Trace:

### Application configuration
- config files
- environment variables
- CLI flags
- feature flags
- runtime options

### Dependency configuration
- package versions
- native libraries
- FFmpeg build/configuration
- plugin lists
- GPU provider configuration

### OS/runtime
- PATH
- library search paths
- installed executables
- architecture (x64/ARM/etc.)
- runtime version
- driver version
- GPU visibility

### Container/VM/remote execution
If applicable inspect:
- Dockerfile
- compose files
- Kubernetes manifests
- device mappings
- runtime configuration
- environment variables
- host/container GPU access

Do not change system-wide configuration unless it is explicitly part of the project task.

---

# 8. Phase 6 - Reproduce Before Fixing

Reproduce the bug using the smallest realistic input.

Prefer:
1. existing project test/input
2. smallest existing sample video
3. controlled sample generated specifically for testing

Record:

- exact command
- exact arguments
- input video codec/container/resolution/fps if relevant
- expected result
- actual result
- exit status
- stdout
- stderr
- application logs
- GPU-related messages
- timing/resource observations

If reproduction is impossible, document exactly why and continue static investigation without pretending the bug was reproduced.

---

# 9. Phase 7 - Verify Whether GPU Acceleration Is Actually Used

This is critical.

A successful command can still be running entirely on the CPU.

Determine how this project exposes GPU usage.

Possible evidence includes:
- FFmpeg hardware decoder/provider selection
- explicit GPU device initialization
- CUDA/NVDEC API calls
- GPU backend log messages
- device/context creation
- framework provider reporting
- GPU utilization during extraction
- GPU memory allocation/use
- hardware decoder statistics
- profiler output
- application debug output

Treat indirect evidence carefully.

For example:
- "GPU detected" does NOT prove video decoding used the GPU.
- "CUDA installed" does NOT prove the application used CUDA.
- "Extraction succeeded" does NOT prove hardware acceleration.
- A CPU fallback path may make the feature appear to work while the actual GPU feature remains broken.

Record the strongest available evidence.

---

# 10. Phase 8 - Locate the Actual Failure Boundary

After reproduction and tracing, identify the earliest point where expected behavior diverges.

Example:

Expected:
`request -> extractor -> FFmpeg -> NVDEC -> frames`

Observed:
`request -> extractor -> FFmpeg -> CPU decoder`

or:

`request -> extractor -> hardware decoder initialization -> missing library -> exception swallowed -> CPU fallback`

The important question is:

**Where does the behavior first become incorrect?**

Do not patch a downstream symptom if an upstream configuration/initialization failure is the actual cause.

---

# 11. Phase 9 - Use Git History When Useful

If the repository is under Git:

Inspect:
- recent commits touching relevant files
- blame for suspicious lines
- history of GPU/video code
- previous implementations
- reverted changes
- dependency upgrades/downgrades
- issue-related commit messages

Useful evidence:
- "feature worked before dependency X changed"
- "this argument was removed in commit Y"
- "fallback was introduced intentionally"

Do not blindly revert commits. Use history as evidence.

---

# 12. Phase 10 - Form and Test Hypotheses

Do not hold one untested explanation in your head.

Create explicit hypotheses in the log.

Example:

### H1 - GPU decoder is never selected
Evidence for:
- command contains no hardware decoder option

Evidence against:
- runtime log shows hardware decoder initialization

Test:
- enable debug logging / inspect effective command

Result:
- ...

### H2 - hardware decoder initializes but frame transfer fails
Evidence for:
- decoder starts
- first frame conversion fails

Test:
- trace the first decoded frame and transfer step

Result:
- ...

A hypothesis becomes CONFIRMED only when evidence supports it.

---

# 13. Phase 11 - Implement the Fix

Before editing:

1. State the root cause in the log.
2. Identify the smallest target file(s).
3. Explain why each edit is necessary.
4. Identify possible regressions.
5. Check whether an existing abstraction should be reused.

Then edit.

### Do not:
- rewrite the extraction subsystem
- replace libraries without necessity
- add a new framework
- upgrade unrelated packages
- rename unrelated symbols
- reformat huge files
- modify unrelated features
- delete fallback logic without evidence
- suppress errors just to make tests pass

### Prefer:
- existing project conventions
- existing configuration patterns
- existing error handling
- existing abstractions
- narrowly scoped changes

---

# 14. Phase 12 - Verify in Layers

Verification should proceed from cheapest to strongest.

### Layer A - Static
- syntax/build
- import/load checks
- type/lint checks where already used by project

### Layer B - Unit/component
Run relevant existing tests.

### Layer C - Minimal reproduction
Run the exact scenario that previously failed.

### Layer D - GPU-specific verification
Prove that GPU acceleration is selected/used.

### Layer E - Regression
Verify:
- normal extraction still works
- CPU fallback still works if intended
- supported input formats still work
- errors remain visible
- no new resource leak or crash is introduced

Use the same input and command before/after when possible.

---

# 15. Phase 13 - Compare Before and After

Record:

| Metric | Before | After |
|---|---|---|
| Result | fail | pass |
| Exit code | ... | ... |
| GPU path selected | ... | ... |
| GPU evidence | ... | ... |
| CPU fallback | ... | ... |
| Extraction time | ... | ... |
| Error/log output | ... | ... |

Do not claim performance improvement unless measured.

---

# 16. Efficient Search Strategy for Very Large Repositories

When the repository contains hundreds/thousands of folders:

### First pass
Search only:
- root manifests
- build files
- obvious source roots
- configuration
- scripts

### Second pass
Search for video/GPU keywords.

### Third pass
Follow references from the strongest matches.

### Fourth pass
Inspect only files on or near the execution path.

Avoid repeatedly searching the entire repository for generic terms after the relevant subsystem has been identified.

Prefer:
- exact symbol searches
- import/reference searches
- call-site searches
- filename patterns
- dependency manifests
- command strings
- configuration keys

Use surrounding context instead of opening entire giant files when only one function is relevant.

---

# 17. When You Find Multiple Candidate Implementations

Large repositories may contain:
- old implementation
- new implementation
- test implementation
- platform-specific implementation
- experimental implementation
- dead code
- duplicated utilities

Determine which one is actually executed.

Evidence can come from:
- imports
- dependency injection
- registration
- routing
- factory selection
- configuration
- build inclusion
- feature flags
- runtime logs
- call sites

Do not fix dead code and declare success.

---

# 18. Native/External Process Rules

If the feature invokes FFmpeg or another native executable:

Record the **effective command**, but redact secrets.

Inspect:
- executable path
- arguments
- quoting
- working directory
- environment
- stdin/stdout/stderr handling
- exit code handling
- timeout
- cancellation
- process lifetime
- output parsing

If a command is assembled dynamically, reconstruct the actual final command used at runtime.

Never infer it only from a helper function signature.

---

# 19. Error Handling Rules

Pay special attention to:

- empty `catch`
- broad exception handling
- swallowed stderr
- ignored process exit codes
- ignored task exceptions
- "best effort" fallback
- default-to-CPU logic
- generic error messages
- retries that hide the original error

A bug may not be in GPU code at all. The system may simply be hiding the real GPU initialization error.

When possible, preserve useful diagnostic information while fixing the bug.

---

# 20. Resource and Concurrency Checks

Video/GPU extraction is resource-heavy.

Inspect for:
- GPU context lifetime
- decoder lifetime
- file handles
- subprocess lifetime
- frame buffers
- host/device transfers
- thread safety
- parallel extraction jobs
- queue backpressure
- deadlocks
- cancellation
- memory growth
- GPU memory exhaustion

Do not "fix" a leak by forcing global garbage collection or arbitrary sleeps unless the project already uses such behavior with a documented reason.

---

# 21. Stop Conditions

Stop investigating a branch when evidence proves it is unrelated.

Examples:
- file is never imported/called
- component belongs to a disabled platform
- implementation is test-only
- code is dead/unreferenced
- runtime trace proves another backend is used

Record important eliminated branches briefly in the log.

This prevents repeatedly rediscovering the same dead ends.

---

# 22. Final Report Requirements

Before declaring the task complete, the log must contain:

1. Exact symptom
2. Reproduction steps
3. Relevant architecture/execution path
4. Relevant files
5. Evidence-based root cause
6. Fix summary
7. Exact files changed
8. Verification commands
9. GPU-specific proof
10. Regression results
11. Remaining risks/limitations

The final response to the user should be concise and factual.

Use this format:

## Result
- Status: FIXED / PARTIALLY FIXED / BLOCKED
- Root cause:
- Files changed:
- Verification:
- GPU path verified:
- Regression status:
- Remaining issue(s):

Reference `AI_GPU_VIDEO_EXTRACTION_LOG.md` for the full investigation history.

---

# 23. Important Behavioral Constraint

You are an investigation and repair agent, not an improvisational code generator.

When uncertain:
- search
- trace
- inspect
- reproduce
- test
- log

Do not fill missing information with assumptions.

The repository is large because humans apparently enjoy building labyrinths. Treat it like one: establish the map, follow the actual path, and only then move a wall.
