# Post-Edit Verification & Rollback Architecture

---

## 1. Post-Edit Verification Invariants

After executing any AI recommendation on the project timeline, `PostEditVerification` validates:
1. **Timestamp Bounds**: `timestamp >= 0` and within total video duration.
2. **Segment Linkage**: Exact match to a valid `sourceSegmentId`.
3. **SFX Volume Constraints**: Volume strictly inside $[0.10, 0.35]$.
4. **Safe Area & Subtitle Clearance**: Prevents overlays from colliding with subtitle text.
5. **Timeline Validity**: Resulting project is valid JSON and ready for preview/export.

---

## 2. Verification Return Contract

```typescript
export interface PostEditVerification {
  actionId: string;
  status: 'PASSED' | 'FAILED';
  materializedLayerId?: string;
  timestampValid: boolean;
  sourceSegmentValid: boolean;
  noSubtitleCollision: boolean;
  sfxVolumeWithinBounds: boolean;
  timelineValid: boolean;
  errorReason?: string;
  verifiedAt: string;
}
```
