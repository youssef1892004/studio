package worker

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/Starttoaster/video_to_text/internal/config"
	"github.com/Starttoaster/video_to_text/internal/disk"
	"github.com/Starttoaster/video_to_text/internal/ffmpeg"
	"github.com/Starttoaster/video_to_text/internal/logger"
	"github.com/Starttoaster/video_to_text/internal/storage"
	"github.com/Starttoaster/video_to_text/internal/store"
	"go.uber.org/zap"
)

type Splitter struct {
	store *store.Store
	s3    *storage.S3Client
	cfg   *config.Config
}

func NewSplitter(cfg *config.Config, store *store.Store, s3 *storage.S3Client) *Splitter {
	return &Splitter{
		cfg:   cfg,
		store: store,
		s3:    s3,
	}
}

// Start begins the worker loop.
func (w *Splitter) Start(ctx context.Context) {
	logger.Log.Info("Splitter worker started")

	for {
		select {
		case <-ctx.Done():
			logger.Log.Info("Splitter worker stopping")
			return
		default:
			// BLPOP from queue:splitter with 5 second timeout
			results, err := w.store.Client.BLPop(ctx, 5*time.Second, store.QueueSplitter).Result()
			if err != nil {
				// redis.Nil means timeout, just continue
				continue
			}

			// results[0] is key, results[1] is value (jobID)
			jobID := results[1]
			logger.Log.Info("Processing job", zap.String("job_id", jobID))

			// Check Disk Space (e.g. /tmp, or wherever configured)
			// Using /tmp as default since that's where we write.
			if err := disk.CheckAvailableSpace(os.TempDir(), 0.90); err != nil {
				logger.Log.Warn("Disk full, pausing worker", zap.Error(err))
				time.Sleep(30 * time.Second)
				// Put job back? BLPOP removed it.
				// We must LPUSH it back to queue so it's not lost.
				w.store.Client.LPush(ctx, store.QueueSplitter, jobID)
				continue
			}

			if err := w.processJob(ctx, jobID); err != nil {
				logger.Log.Error("Job failed", zap.String("job_id", jobID), zap.Error(err))
				if failErr := w.store.MarkJobFailed(ctx, jobID, err.Error()); failErr != nil {
					logger.Log.Error("Failed to mark job as failed", zap.Error(failErr))
				}
			} else {
				logger.Log.Info("Job completed successfully", zap.String("job_id", jobID))
			}
		}
	}
}

func (w *Splitter) processJob(ctx context.Context, jobID string) error {
	// 0. Check for Cancellation
	details, err := w.store.GetJobDetails(ctx, jobID)
	if err == nil && (details.Status == "cancelled" || details.Status == "cancel_requested") {
		logger.Log.Info("Skipping cancelled job in splitter", zap.String("job_id", jobID))
		if details.Status == "cancel_requested" {
			w.store.MarkJobCancelled(ctx, jobID)
		}
		return nil // Drop the job gracefully
	}

	// Start Heartbeat
	hbCtx, hbCancel := context.WithCancel(ctx)
	defer hbCancel()
	go func() {
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		w.store.UpdateHeartbeat(ctx, jobID)
		for {
			select {
			case <-ticker.C:
				w.store.UpdateHeartbeat(ctx, jobID)
			case <-hbCtx.Done():
				return
			}
		}
	}()

	// 1. Update Status -> PROCESSING
	if err := w.store.UpdateJobStatus(ctx, jobID, "PROCESSING"); err != nil {
		return fmt.Errorf("failed to update status: %w", err)
	}
	if err := w.store.UpdateSegmentationStatus(ctx, jobID, "IN_PROGRESS"); err != nil {
		return fmt.Errorf("failed to update segmentation status: %w", err)
	}

	// 2. Max Video Duration Check
	// Retrieve "duration" from job hash. stored as string (e.g. "10s", "2h", or raw seconds string?).
	// In IngestHandler we accept string "duration". CreateJob stores it.
	// Let's assume it's a format parseable by time.ParseDuration OR seconds.
	// Implementation Plan says: "Max Video Duration (duration string, e.g., '2h')".
	durationStr, err := w.store.Client.HGet(ctx, store.JobKeyPrefix+jobID, "duration").Result()
	if err == nil && durationStr != "" {
		// Try parsing
		d, pErr := time.ParseDuration(durationStr)
		if pErr != nil {
			// fallback: try parse as float seconds
			if f, fErr := strconv.ParseFloat(durationStr, 64); fErr == nil {
				d = time.Duration(f) * time.Second
			}
		}

		if d > 0 && d > w.cfg.MaxVideoDuration {
			return fmt.Errorf("video duration %s exceeds limit %s", d, w.cfg.MaxVideoDuration)
		}
	}

	// 3. Get S3 Key from Manifest
	s3Key, err := w.store.Client.HGet(ctx, store.JobKeyPrefix+jobID, "s3_key").Result()
	if err != nil {
		return fmt.Errorf("failed to get s3 key: %w", err)
	}

	// 3. Stream from S3
	stream, err := w.s3.GetStream(ctx, s3Key)
	if err != nil {
		return fmt.Errorf("failed to get s3 stream: %w", err)
	}
	// Stream is closed inside SplitAudio or strictly here?
	// ffmpeg.SplitAudio defers close, so we pass ownership.
	// Actually, careful: if SplitAudio fails early, who closes?
	// SplitAudio defers close, so it's fine.

	// 4. FFmpeg Split
	// Create temp dir for segments
	tmpDir := filepath.Join(w.cfg.SharedStoragePath, jobID)
	// Clean up temp dir eventually? For now, maybe leave it or clean defer.
	// In production, might want to upload segments to S3 and clean local.
	// For this phase, we just leave them in /tmp as per "verified .wav chunks in /tmp".
	// But we should probably clean up if we were a long running worker.
	// Let's ensure dir exists (SplitAudio does MkdirAll).

	segments, err := ffmpeg.SplitAudio(ctx, stream, tmpDir)
	if err != nil {
		return fmt.Errorf("splitting failed: %w", err)
	}

	// 5. Dispatch Tasks
	for i, segMeta := range segments {
		// Save Metadata (Precise Timestamps)
		metaJSON, err := json.Marshal(segMeta)
		if err != nil {
			return fmt.Errorf("failed to marshal segment metadata %d: %w", i, err)
		}

		if err := w.store.SaveSegmentMetadata(ctx, jobID, i, string(metaJSON)); err != nil {
			return fmt.Errorf("failed to save segment metadata %d: %w", i, err)
		}

		if err := w.store.EnqueueTranscribeTask(ctx, jobID, i, segMeta.Filename); err != nil {
			return fmt.Errorf("failed to enqueue task %d: %w", i, err)
		}
	}

	// 6. Update Manifest -> DONE
	// Set total segments
	if err := w.store.SetTotalSegments(ctx, jobID, len(segments)); err != nil {
		return fmt.Errorf("failed to set total segments: %w", err)
	}
	if err := w.store.UpdateSegmentationStatus(ctx, jobID, "DONE"); err != nil {
		return fmt.Errorf("failed to update segmentation status: %w", err)
	}

	// Race condition check: If processed == total, trigger aggregator?
	// Skipped for now as Aggregator is Phase 3.

	return nil
}
