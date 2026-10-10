# GPU Video Extraction Investigation

For any task involving the GPU-accelerated video extraction feature, first read the repository-root `instructions(1).md` in full and follow it.

Maintain all investigation notes, discoveries, hypotheses, reproduction results, changes, and verification results in the single repository-root file:

`AI_GPU_VIDEO_EXTRACTION_LOG.md`

Do not edit source code during initial discovery. Map the repository, identify the real execution path, reproduce the failure, prove the GPU path, determine the root cause, then make the smallest safe fix and verify it.

Do not guess, silently fall back to CPU, perform unrelated refactors, or declare success without GPU-specific evidence.
