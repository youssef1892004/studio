import crypto from 'crypto';
import { Segment, TranscriptWord } from '../../../transcription/ITranscriptProvider';
import { ProjectMemoryService } from '../../memory/ProjectMemoryService';
import { 
  ProjectSignals, 
  ExistingClipSignal, 
  SilenceInterval 
} from '../editing-intelligence.types';
import { SilenceClassifier } from './SilenceClassifier';

/**
 * Signal Aggregator
 * Normalizes disparate project data (timeline layers, transcript segments, words, aspect ratios)
 * into a structured, deterministic ProjectSignals object.
 */
export class SignalAggregator {
  public static aggregate(params: {
    project: any;
    videoTrackItems?: any[];
    transcriptSegments?: Segment[];
    transcriptText?: string;
  }): ProjectSignals {
    const { project, videoTrackItems = [] } = params;

    const projectId = project?.id || 'proj_unknown';
    const blocksJson = project?.blocks_json || {};

    // 1. Resolve Aspect Ratio
    let aspectRatio: '9:16' | '16:9' | '1:1' = '16:9';
    const rawRatio = blocksJson.aspectRatio || project?.metadata?.aspectRatio || '16:9';
    if (rawRatio.includes('9:16') || rawRatio === 'tiktok' || rawRatio === 'portrait') {
      aspectRatio = '9:16';
    } else if (rawRatio.includes('1:1') || rawRatio === 'square' || rawRatio === 'instagram') {
      aspectRatio = '1:1';
    }

    // 2. Resolve Transcript Segments & Text
    let rawSegments: Segment[] = 
      params.transcriptSegments ||
      blocksJson.transcript?.segments ||
      project?.metadata?.transcriptSegments ||
      [];

    let transcriptText = 
      params.transcriptText ||
      blocksJson.transcript?.text ||
      project?.metadata?.transcriptText ||
      rawSegments.map(s => s.text).join(' ');

    // Fallback: Extract text from videoTrackItems or Voice Studio blocks
    if (!transcriptText && videoTrackItems.length > 0) {
      const extractedTexts: string[] = [];
      videoTrackItems.forEach((item: any) => {
        if (item.transcriptText) extractedTexts.push(item.transcriptText);
        else if (item.transcript) extractedTexts.push(item.transcript);
        else if (item.text) extractedTexts.push(item.text);
        else if (item.content && typeof item.content === 'string' && !item.content.startsWith('http')) {
          extractedTexts.push(item.content);
        } else if (item.name && item.name !== 'Untitled' && typeof item.name === 'string') {
          extractedTexts.push(item.name.replace(/[._-]/g, ' '));
        }
      });
      if (extractedTexts.length > 0) {
        transcriptText = extractedTexts.join('. ');
      }
    }

    if (!transcriptText && Array.isArray(blocksJson.blocks)) {
      const blockTexts: string[] = [];
      blocksJson.blocks.forEach((b: any) => {
        if (b.text) blockTexts.push(b.text);
        else if (b.content?.blocks) {
          b.content.blocks.forEach((cb: any) => {
            if (cb.data?.text) blockTexts.push(cb.data.text);
          });
        }
      });
      if (blockTexts.length > 0) {
        transcriptText = blockTexts.join('. ');
      }
    }

    // 3. Extract or Synthesize Word Timestamps
    const words: TranscriptWord[] = [];
    rawSegments.sort((a, b) => a.start - b.start);
    rawSegments.forEach(seg => {
      if (seg.words && seg.words.length > 0) {
        seg.words.forEach(w => words.push(w));
      } else if (seg.text && seg.end > seg.start) {
        // Synthesize word timings proportionally if provider only gave segment bounds
        const tokens = seg.text.trim().split(/\s+/).filter(Boolean);
        if (tokens.length > 0) {
          const segDuration = seg.end - seg.start;
          const wordDuration = segDuration / tokens.length;
          tokens.forEach((token, idx) => {
            words.push({
              word: token,
              start: Number((seg.start + idx * wordDuration).toFixed(3)),
              end: Number((seg.start + (idx + 1) * wordDuration).toFixed(3)),
            });
          });
        }
      }
    });

    // Ensure words are monotonically sorted by start time
    words.sort((a, b) => a.start - b.start);

    // 4. Extract Existing Timeline Clips
    const existingClips: ExistingClipSignal[] = [];

    // Check V2 layers
    if (Array.isArray(blocksJson.layers)) {
      blocksJson.layers.forEach((layer: any, layerIdx: number) => {
        if (Array.isArray(layer.items)) {
          layer.items.forEach((item: any) => {
            if (typeof item.start === 'number' && typeof item.duration === 'number') {
              existingClips.push({
                id: item.id,
                name: item.name || item.title,
                src: item.src || item.url,
                start: item.start,
                duration: item.duration,
                type: item.type || 'video',
                layerIndex: layerIdx,
              });
            }
          });
        }
      });
    }

    // Check V1 items in videoTrackItems
    if (videoTrackItems.length > 0) {
      videoTrackItems.forEach((item: any, idx: number) => {
        if (typeof item.start === 'number' && typeof item.duration === 'number') {
          // Avoid duplicate if already collected from layers
          if (!existingClips.some(c => c.id === item.id)) {
            existingClips.push({
              id: item.id,
              name: item.name || item.title,
              src: item.src || item.url,
              start: item.start,
              duration: item.duration,
              type: item.type || 'video',
              layerIndex: item.layerIndex || idx,
            });
          }
        }
      });
    }

    // 5. Calculate Video Duration
    let maxTimestamp = 0;
    words.forEach(w => { if (w.end > maxTimestamp) maxTimestamp = w.end; });
    rawSegments.forEach(s => { if (s.end > maxTimestamp) maxTimestamp = s.end; });
    existingClips.forEach(c => {
      const end = c.start + c.duration;
      if (end > maxTimestamp) maxTimestamp = end;
    });
    const duration = maxTimestamp > 0 ? Number(maxTimestamp.toFixed(2)) : 0;

    // 6. Calculate Silence Intervals with timeline awareness
    const silences: SilenceInterval[] = [];
    if (words.length >= 2) {
      for (let i = 0; i < words.length - 1; i++) {
        const prev = words[i];
        const next = words[i + 1];
        if (prev.end !== undefined && next.start !== undefined && next.start > prev.end) {
          const gap = Number((next.start - prev.end).toFixed(3));
          if (gap >= 0.20) {
            const silenceStart = prev.end;
            const silenceEnd = next.start;

            // Check if active visual media or audio/music exists on the timeline during this interval
            const hasActiveTimelineMedia = existingClips.some(c => 
              (c.start < silenceEnd && (c.start + c.duration) > silenceStart)
            );

            const precedingSlice = words.slice(Math.max(0, i - 4), i + 1).map(w => w.word).join(' ');
            const followingSlice = words.slice(i + 1, Math.min(words.length, i + 6)).map(w => w.word).join(' ');
            const classified = SilenceClassifier.classifySingleGap(
              gap, 
              precedingSlice, 
              followingSlice, 
              hasActiveTimelineMedia
            );
            classified.start = silenceStart;
            classified.end = silenceEnd;
            silences.push(classified);
          }
        }
      }
    }

    // 7. Calculate Visual Coverage (Ratio of duration covered by visual clips: video/image/scene)
    let visualCoverage = 0;
    if (duration > 0) {
      const visualClips = existingClips.filter(c => 
        c.type === 'video' || c.type === 'image' || c.type === 'scene'
      );
      // Merge overlapping intervals to get true covered seconds
      const intervals = visualClips
        .map(c => ({ start: c.start, end: c.start + c.duration }))
        .sort((a, b) => a.start - b.start);

      let totalCoveredSeconds = 0;
      let curStart = -1;
      let curEnd = -1;

      for (const inv of intervals) {
        if (curStart === -1) {
          curStart = inv.start;
          curEnd = inv.end;
        } else if (inv.start <= curEnd) {
          curEnd = Math.max(curEnd, inv.end);
        } else {
          totalCoveredSeconds += (curEnd - curStart);
          curStart = inv.start;
          curEnd = inv.end;
        }
      }
      if (curStart !== -1) {
        totalCoveredSeconds += (curEnd - curStart);
      }

      visualCoverage = Number(Math.min(1.0, totalCoveredSeconds / duration).toFixed(3));
    }

    // 8. Creative Context via ProjectMemoryService
    const creativeContext = ProjectMemoryService.getProjectContext(project);

    // 9. Deterministic Signals Hash
    const hashData = `${projectId}|${duration}|${aspectRatio}|${words.length}|${existingClips.length}|${transcriptText.slice(0, 120)}`;
    const signalsHash = crypto.createHash('sha256').update(hashData).digest('hex').slice(0, 16);

    return {
      projectId,
      duration,
      aspectRatio,
      transcriptText,
      transcriptSegments: rawSegments,
      words,
      silences,
      existingClips,
      visualCoverage,
      creativeContext,
      signalsHash,
    };
  }
}
