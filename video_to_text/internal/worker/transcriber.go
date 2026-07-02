package worker

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sync"
	"time"

	"github.com/Starttoaster/video_to_text/internal/aggregator"
	"github.com/Starttoaster/video_to_text/internal/config"
	"github.com/Starttoaster/video_to_text/internal/logger"
	"github.com/Starttoaster/video_to_text/internal/store"
	"github.com/Starttoaster/video_to_text/internal/transcribe"
	"go.uber.org/zap"
)

type TranscriberWorker struct {
	store       *store.Store
	transcriber transcribe.Transcriber
	aggregator  *aggregator.Aggregator // Add aggregator
	cfg         *config.Config
}

func NewTranscriberWorker(store *store.Store, t transcribe.Transcriber, agg *aggregator.Aggregator, cfg *config.Config) *TranscriberWorker {
	return &TranscriberWorker{
		store:       store,
		transcriber: t,
		aggregator:  agg,
		cfg:         cfg,
	}
}

func (w *TranscriberWorker) Start(ctx context.Context) {
	// Determine worker count: Use Config MaxConcurrency
	numWorkers := w.cfg.MaxConcurrency
	if numWorkers < 1 {
		numWorkers = 1
	}

	logger.Log.Info("Starting Transcriber Worker Pool", zap.Int("workers", numWorkers))

	var wg sync.WaitGroup
	for i := 0; i < numWorkers; i++ {
		wg.Add(1)
		go func(workerID int) {
			defer wg.Done()
			w.workerLoop(ctx, workerID)
		}(i)
	}

	<-ctx.Done()
	wg.Wait()
}

func (w *TranscriberWorker) workerLoop(ctx context.Context, workerID int) {
	logger.Log.Info("Worker started", zap.Int("worker_id", workerID))

	for {
		select {
		case <-ctx.Done():
			return
		default:
			// BLPOP with timeout
			results, err := w.store.Client.BLPop(ctx, 5*time.Second, store.QueueTranscriber).Result()
			if err != nil {
				continue
			}

			payload := results[1]
			if err := w.processTask(ctx, payload); err != nil {
				logger.Log.Error("Task failed", zap.Int("worker_id", workerID), zap.Error(err))
				// TODO: Handle retries or dead letter queue
			}
		}
	}
}

type TranscribeTask struct {
	JobID        string `json:"job_id"`
	SegmentIndex int    `json:"segment_index"`
	FilePath     string `json:"file_path"`
}

func (w *TranscriberWorker) processTask(ctx context.Context, payload string) error {
	var task TranscribeTask
	if err := json.Unmarshal([]byte(payload), &task); err != nil {
		return fmt.Errorf("failed to unmarshal task: %w", err)
	}

	logger.Log.Info("Processing transcription task",
		zap.String("job_id", task.JobID),
		zap.Int("segment", task.SegmentIndex))

	// 0. Check for Cancellation
	details, detailsErr := w.store.GetJobDetails(ctx, task.JobID)
	if detailsErr == nil && (details.Status == "cancelled" || details.Status == "cancel_requested") {
		logger.Log.Info("Skipping cancelled job task", zap.String("job_id", task.JobID))
		if details.Status == "cancel_requested" {
			w.store.MarkJobCancelled(ctx, task.JobID)
		}
		return nil // Drop the task gracefully
	}

	// Start Heartbeat
	hbCtx, hbCancel := context.WithCancel(ctx)
	defer hbCancel()
	go func() {
		ticker := time.NewTicker(30 * time.Second)
		defer ticker.Stop()
		// Initial heartbeat
		w.store.UpdateHeartbeat(ctx, task.JobID)
		for {
			select {
			case <-ticker.C:
				w.store.UpdateHeartbeat(ctx, task.JobID)
			case <-hbCtx.Done():
				return
			}
		}
	}()

	startTime := time.Now()

	// 1. Transcribe with Retry
	var err error
	var result interface{} // Generic result to capture
	maxRetries := 3

	for i := 0; i < maxRetries; i++ {
		if i > 0 {
			time.Sleep(time.Duration(i) * 2 * time.Second)
			logger.Log.Warn("Retrying transcription",
				zap.String("job_id", task.JobID),
				zap.Int("segment", task.SegmentIndex),
				zap.Int("attempt", i+1))
		}

		result, err = w.transcriber.Transcribe(ctx, task.JobID, task.SegmentIndex, task.FilePath)
		if err == nil {
			break
		}
	}

	whisperDuration := time.Since(startTime)

	if err != nil {
		logger.Log.Error("Transcription failed after retries",
			zap.String("job_id", task.JobID),
			zap.Int("segment", task.SegmentIndex),
			zap.Error(err))

		// Exhaustion Handler (DLQ)
		segStatusKey := fmt.Sprintf("segment_status:%d", task.SegmentIndex)
		if cerr := w.store.MarkSegmentFailed(ctx, task.JobID, segStatusKey); cerr != nil {
			logger.Log.Error("Failed to mark segment failed", zap.Error(cerr))
		}

		// Enriched DLQ Payload
		dlqData := map[string]interface{}{
			"jobId":      task.JobID,
			"segment":    task.SegmentIndex,
			"error":      err.Error(),
			"retryCount": maxRetries,
			"failedAt":   time.Now().Unix(),
			"payload":    payload,
		}
		dlqJSON, _ := json.Marshal(dlqData)

		if cerr := w.store.PushDLQ(ctx, string(dlqJSON)); cerr != nil {
			logger.Log.Error("Failed to push to DLQ", zap.Error(cerr))
		}
		// Proceed to increment progress
	} else {
		logger.Log.Info("Transcription successful",
			zap.String("job_id", task.JobID),
			zap.Int("segment", task.SegmentIndex),
			zap.Duration("whisper_runtime", whisperDuration))

		// Success Handling
		outputDir := filepath.Join(w.cfg.SharedStoragePath, task.JobID)
		if err := os.MkdirAll(outputDir, 0755); err != nil {
			return fmt.Errorf("failed to create output dir: %w", err)
		}

		outputFile := filepath.Join(outputDir, fmt.Sprintf("segment_%03d.json", task.SegmentIndex))
		file, err := os.Create(outputFile)
		if err != nil {
			return fmt.Errorf("failed to create output file: %w", err)
		}
		// defer file.Close() // Don't defer in loop or heavy concurrency if not needed, but here is fine.
		// Actually, let's close explicitly to capture error.

		if err := json.NewEncoder(file).Encode(result); err != nil {
			file.Close()
			return fmt.Errorf("failed to write result json: %w", err)
		}
		file.Close()
	}

	// 3. Increment Progress (Always runs)
	_, err = w.store.IncrementProgress(ctx, task.JobID)
	if err != nil {
		return fmt.Errorf("failed to increment progress: %w", err)
	}

	// 4. Check for Completion (Guarded Trigger)
	complete, err := w.store.CheckCompletion(ctx, task.JobID)
	if err != nil {
		logger.Log.Error("Failed to check completion", zap.Error(err))
		// Don't fail the task just because completion check failed
	} else if complete {
		// Log Total Job Time
		// We need CreatedAt. Store doesn't expose it easily in CheckCompletion.
		// Let's just log completion time for now or fetch it.
		// Fetching "created_at" from hash.
		createdAtStr, _ := w.store.Client.HGet(ctx, store.JobKeyPrefix+task.JobID, "created_at").Result()
		var totalDuration time.Duration
		if createdAtStr != "" {
			if t, err := time.Parse(time.RFC3339, createdAtStr); err == nil {
				totalDuration = time.Since(t)
			}
		}

		logger.Log.Info("JOB COMPLETE: Firing Aggregator",
			zap.String("job_id", task.JobID),
			zap.Duration("total_job_time", totalDuration))

		// Fire Aggregator
		totalSegments, err := w.store.GetTotalSegments(ctx, task.JobID)
		if err != nil {
			logger.Log.Error("Failed to get total segments for aggregator", zap.Error(err))
		} else {
			if err := w.aggregator.Process(ctx, task.JobID, totalSegments); err != nil {
				logger.Log.Error("Aggregator failed", zap.Error(err))
				// TODO: Mark job as FAILED or retry?
			}
		}
	}

	return nil
}
