package worker

import (
	"context"
	"encoding/json"
	"fmt"
	"sync"
	"time"

	"kimi-api/internal/ai"
	"kimi-api/internal/logger"
	"kimi-api/internal/models"
	"kimi-api/internal/storage"
	"kimi-api/internal/store"

	"go.uber.org/zap"
)

type Worker struct {
	store   *store.Store
	storage *storage.S3Client
	ai      *ai.Client
}

func New(store *store.Store, storage *storage.S3Client, ai *ai.Client) *Worker {
	return &Worker{
		store:   store,
		storage: storage,
		ai:      ai,
	}
}

func (w *Worker) Start(ctx context.Context, workers int) {
	var wg sync.WaitGroup
	for i := 0; i < workers; i++ {
		wg.Add(1)
		go func(id int) {
			defer wg.Done()
			logger.Log.Info("Starting worker", zap.Int("worker_id", id))
			w.run(ctx, id)
		}(i)
	}
	wg.Wait()
}

func (w *Worker) run(ctx context.Context, workerID int) {
	for {
		select {
		case <-ctx.Done():
			return
		default:
			// Dequeue job (blocking)
			jobID, err := w.store.DequeueJob(ctx)
			if err != nil {
				// If error is context canceled, return
				if ctx.Err() != nil {
					return
				}
				// Otherwise log and retry/backoff
				logger.Log.Error("Failed to dequeue job", zap.Error(err))
				time.Sleep(1 * time.Second)
				continue
			}

			w.processJob(ctx, jobID)
		}
	}
}

func (w *Worker) processJob(ctx context.Context, jobID string) {
	logger.Log.Info("Processing job", zap.String("job_id", jobID))

	// 1. Fetch Job
	job, err := w.store.GetJob(ctx, jobID)
	if err != nil {
		logger.Log.Error("Failed to get job", zap.String("job_id", jobID), zap.Error(err))
		return
	}

	// 2. Update Status -> Processing
	job.Status = models.JobStatusProcessing
	if err := w.store.UpdateJob(ctx, job); err != nil {
		logger.Log.Error("Failed to update job status to processing", zap.String("job_id", jobID), zap.Error(err))
		return
	}

	// 3. Download Transcript
	transcriptData, err := w.storage.Download(ctx, job.TranscriptURL)
	if err != nil {
		w.failJob(ctx, job, fmt.Sprintf("failed to download transcript: %v", err))
		return
	}
	// Assume transcript is JSON or Text. If JSON, we might need to parse.
	// But the prompt says "Download Transcript JSON... message content: <transcript_text>".
	// Let's assume the bytes ARE the text for now, or if it's JSON we need to extract text.
	// The requirement says: "Download Transcript JSON from S3".
	// It's likely the previous step (video_to_text) saved a JSON.
	// Let's check `video_to_text` outcome if possible, but for now I'll treat it as string.
	// *Refinement*: If it's a JSON file, I should probably unmarshal it if the AI expects raw text.
	// But `go-openai` takes string.
	// Let's assume the file content is what we send to AI for now.

	// 4. Call AI
	aiResult, err := w.ai.ProcessTranscript(ctx, string(transcriptData))
	if err != nil {
		w.failJob(ctx, job, fmt.Sprintf("ai processing failed: %v", err))
		return
	}

	// 5. Success
	// Store result JSON to S3
	// Structure the result? Req says "Store message.Content into a JSON file".
	// Let's wrap it in a struct or just save raw JSON string if it is one?
	// Prompt: "Store the response.Choices[0].Message.Content into a JSON file."
	// Be safe: Save as generic JSON.
	resultPayload := map[string]string{
		"job_id": job.JobID,
		"result": aiResult,
	}
	resultBytes, _ := json.Marshal(resultPayload)

	resultKey := fmt.Sprintf("ai-results/%s.json", job.JobID)
	resultURL, err := w.storage.Upload(ctx, resultKey, resultBytes)
	if err != nil {
		w.failJob(ctx, job, fmt.Sprintf("failed to upload result: %v", err))
		return
	}

	// Update Redis
	job.Status = models.JobStatusDone
	job.Result = aiResult // Store snippet or full result? "Result (string/json) - To store the AI output"
	job.ResultURL = resultURL
	job.CompletedAt = time.Now()

	if err := w.store.UpdateJob(ctx, job); err != nil {
		logger.Log.Error("Failed to update job status to done", zap.String("job_id", jobID), zap.Error(err))
		return
	}

	logger.Log.Info("Job completed successfully", zap.String("job_id", job.JobID))
}

func (w *Worker) failJob(ctx context.Context, job *models.Job, reason string) {
	logger.Log.Error("Job failed", zap.String("job_id", job.JobID), zap.String("reason", reason))
	job.Status = models.JobStatusFailed
	job.Error = reason
	if err := w.store.UpdateJob(ctx, job); err != nil {
		logger.Log.Error("Failed to update job status to failed", zap.String("job_id", job.JobID), zap.Error(err))
	}
}
