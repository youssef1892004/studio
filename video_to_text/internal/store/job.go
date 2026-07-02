package store

import (
	"context"
	"fmt"
	"strings"
	"time"
)

const (
	JobKeyPrefix     = "job:"
	QueueSplitter    = "queue:splitter"
	QueueTranscriber = "queue:transcriber"
	QueueDLQ         = "queue:dlq"
	JobTTL           = 7 * 24 * time.Hour // 7 days
)

// CreateJob creates a new job manifest in Redis and enqueues it for splitting.
// It uses a pipeline to ensure atomicity.
func (s *Store) CreateJob(ctx context.Context, id, s3Key string, size int64, duration string) error {
	jobKey := JobKeyPrefix + id

	pipe := s.Client.TxPipeline()

	// 1. Create Job Manifest
	// HSET job:{id} status "QUEUED" ...
	pipe.HSet(ctx, jobKey, map[string]interface{}{
		"status":              "QUEUED",
		"segmentation_status": "PENDING",
		"total_segments":      -1,
		"processed_segments":  0,
		"s3_key":              s3Key,
		"source_s3_key":       s3Key, // Store source key for deletion callback
		"size":                size,
		"duration":            duration,
		"created_at":          time.Now().UTC().Format(time.RFC3339),
	})

	// 2. Set TTL
	pipe.Expire(ctx, jobKey, JobTTL)

	// 3. Enqueue
	pipe.RPush(ctx, QueueSplitter, id)

	// 4. Add to active_jobs
	pipe.SAdd(ctx, "active_jobs", id)

	_, err := pipe.Exec(ctx)
	if err != nil {
		return fmt.Errorf("failed to create job: %w", err)
	}

	return nil
}

// IncrementProcessedSegments atomically increments the processed_segments counter.
func (s *Store) IncrementProcessedSegments(ctx context.Context, jobID string) (int64, error) {
	jobKey := JobKeyPrefix + jobID
	val, err := s.Client.HIncrBy(ctx, jobKey, "processed_segments", 1).Result()
	if err != nil {
		return 0, fmt.Errorf("failed to increment processed segments: %w", err)
	}
	return val, nil
}

// UpdateJobStatus updates the job status field.
func (s *Store) UpdateJobStatus(ctx context.Context, jobID, status string) error {
	jobKey := JobKeyPrefix + jobID
	return s.Client.HSet(ctx, jobKey, "status", status).Err()
}

// UpdateSegmentationStatus updates the segmentation_status field.
func (s *Store) UpdateSegmentationStatus(ctx context.Context, jobID, status string) error {
	jobKey := JobKeyPrefix + jobID
	return s.Client.HSet(ctx, jobKey, "segmentation_status", status).Err()
}

// SetTotalSegments sets the total_segments field.
func (s *Store) SetTotalSegments(ctx context.Context, jobID string, total int) error {
	jobKey := JobKeyPrefix + jobID
	return s.Client.HSet(ctx, jobKey, "total_segments", total).Err()
}

// GetTotalSegments retrieves the total_segments field.
func (s *Store) GetTotalSegments(ctx context.Context, jobID string) (int, error) {
	jobKey := JobKeyPrefix + jobID
	val, err := s.Client.HGet(ctx, jobKey, "total_segments").Int()
	if err != nil {
		return 0, fmt.Errorf("failed to get total segments: %w", err)
	}
	return val, nil
}

// MarkJobFailed updates the status to FAILED and logs an error reason if possible (optional field).
func (s *Store) MarkJobFailed(ctx context.Context, jobID, reason string) error {
	jobKey := JobKeyPrefix + jobID
	pipe := s.Client.Pipeline()
	pipe.HSet(ctx, jobKey, "status", "FAILED")
	pipe.HSet(ctx, jobKey, "error_reason", reason)
	pipe.SRem(ctx, "active_jobs", jobID)
	pipe.Incr(ctx, "metrics:failed_jobs")
	_, err := pipe.Exec(ctx)
	return err
}

// EnqueueTranscribeTask adds a task to the transcriber queue.
// Payload: {job_id, segment_index, file_path} - modeled as a colon-separated string or JSON.
// Using JSON for better extensibility.
func (s *Store) EnqueueTranscribeTask(ctx context.Context, jobID string, segmentIndex int, filePath string) error {
	// Simple JSON-like string or pure JSON. Let's use a struct -> JSON if we were shared,
	// but to keep imports clean here, we'll format a JSON string.
	// NOTE: Depending on worker implementation, we might want a proper struct in `pkg/types`.
	// For now, let's construct a simple JSON string.
	payload := fmt.Sprintf(`{"job_id":"%s","segment_index":%d,"file_path":"%s"}`, jobID, segmentIndex, filePath)
	return s.Client.RPush(ctx, QueueTranscriber, payload).Err()
}

// IncrementProgress atomically increments the processed_segments counter and returns the new value.
func (s *Store) IncrementProgress(ctx context.Context, jobID string) (int64, error) {
	jobKey := JobKeyPrefix + jobID
	return s.Client.HIncrBy(ctx, jobKey, "processed_segments", 1).Result()
}

// CheckCompletion checks if the job is fully complete (Segmentation DONE and processed == total).
func (s *Store) CheckCompletion(ctx context.Context, jobID string) (bool, error) {
	jobKey := JobKeyPrefix + jobID

	// Get necessary fields
	// We use HMGet to limit round trips
	results, err := s.Client.HMGet(ctx, jobKey, "segmentation_status", "total_segments", "processed_segments").Result()
	if err != nil {
		return false, fmt.Errorf("failed to get job status: %w", err)
	}

	// HMGet returns nil for missing fields, careful with parsing
	if len(results) != 3 {
		return false, fmt.Errorf("unexpected redis result length")
	}

	segStatus, _ := results[0].(string)

	// total_segments and processed_segments come back as strings usually in HMGet?
	// Or interface{} that holds string for numbering types if stored as string.
	// HIncrBy stores as integer, but HSet might differ. Redis protocol usually returns integers for HIncrBy but HGGet/HMGet return strings.
	// Let's safe cast.

	totalStr, ok1 := results[1].(string)
	processedStr, ok2 := results[2].(string)

	if !ok1 || !ok2 {
		// Might be nil if not set yet
		return false, nil
	}

	// "DONE" check
	if segStatus != "DONE" {
		return false, nil
	}

	// Parsing ints
	// Note: total_segments is set to -1 initially.
	var total, processed int
	fmt.Sscan(totalStr, &total)
	fmt.Sscan(processedStr, &processed)

	if total > 0 && processed == total {
		return true, nil
	}

	return false, nil
}

// MarkSegmentFailed sets a segment's specific status field to FAILED.
func (s *Store) MarkSegmentFailed(ctx context.Context, jobID, segmentField string) error {
	jobKey := JobKeyPrefix + jobID
	// segmentField e.g. "segment_status:5"
	return s.Client.HSet(ctx, jobKey, segmentField, "FAILED").Err()
}

// PushDLQ pushes a failed task payload to the Dead Letter Queue.
func (s *Store) PushDLQ(ctx context.Context, payload string) error {
	return s.Client.RPush(ctx, QueueDLQ, payload).Err()
}

// SaveSegmentMetadata stores metadata (JSON) for a specific segment.
func (s *Store) SaveSegmentMetadata(ctx context.Context, jobID string, index int, metadata interface{}) error {
	// Key: job:{id}:segments
	// Field: {index}
	key := fmt.Sprintf("%s%s:segments", JobKeyPrefix, jobID)

	// Marshal metadata if needed, but Redis stores strings/bytes.
	// If metadata is a string/byte slice, use it. If struct/map, marshal it.
	// Let's assume we pass a JSON string or bytes for simplicity here,
	// OR we can marshal it here (requires encoding/json).
	// Let's add encoding/json import if not present.
	// Wait, replacing a chunk at end of file doesn't add imports.
	// Store package doesn't import encoding/json yet?
	// Checking imports... "context", "fmt", "time", "github.com/oklog/ulid/v2".
	// No "encoding/json".
	// So I should accept a string/[]byte or add the import.
	// Adding imports via replace_file_content is annoying (need to touch top of file).
	// I will expect the caller to pass a string (marshaled JSON).

	return s.Client.HSet(ctx, key, fmt.Sprintf("%d", index), metadata).Err()
}

// GetSegmentMetadata retrieves metadata for a specific segment.
func (s *Store) GetSegmentMetadata(ctx context.Context, jobID string, index int) (string, error) {
	key := fmt.Sprintf("%s%s:segments", JobKeyPrefix, jobID)
	return s.Client.HGet(ctx, key, fmt.Sprintf("%d", index)).Result()
}

// JobDetails represents the current state of a job
type JobDetails struct {
	JobID        string `json:"jobId"`
	Status       string `json:"status"`
	Progress     int    `json:"progress"`
	CurrentChunk int    `json:"currentChunk"`
	TotalChunks  int    `json:"totalChunks"`
}

// GetJobDetails retrieves job status and calculates progress.
func (s *Store) GetJobDetails(ctx context.Context, jobID string) (*JobDetails, error) {
	jobKey := JobKeyPrefix + jobID

	results, err := s.Client.HMGet(ctx, jobKey, "status", "processed_segments", "total_segments").Result()
	if err != nil {
		return nil, fmt.Errorf("failed to get job details: %w", err)
	}

	if len(results) != 3 || results[0] == nil {
		return nil, fmt.Errorf("job not found")
	}

	status, _ := results[0].(string)
	
	var processed, total int
	if processedStr, ok := results[1].(string); ok {
		fmt.Sscan(processedStr, &processed)
	}
	if totalStr, ok := results[2].(string); ok {
		fmt.Sscan(totalStr, &total)
	}

	progress := 0
	if total > 0 {
		progress = int((float64(processed) / float64(total)) * 100)
	} else if status == "COMPLETED" {
		progress = 100
	}

	return &JobDetails{
		JobID:        jobID,
		Status:       strings.ToLower(status),
		Progress:     progress,
		CurrentChunk: processed,
		TotalChunks:  total,
	}, nil
}

// CancelJob updates the job status to CANCEL_REQUESTED.
func (s *Store) CancelJob(ctx context.Context, jobID string) error {
	jobKey := JobKeyPrefix + jobID
	
	// Check if job exists
	exists, err := s.Client.Exists(ctx, jobKey).Result()
	if err != nil || exists == 0 {
		return fmt.Errorf("job not found")
	}

	return s.Client.HSet(ctx, jobKey, "status", "CANCEL_REQUESTED").Err()
}

// CompleteJob gracefully finishes the job and removes it from active list.
func (s *Store) CompleteJob(ctx context.Context, jobID string) error {
	pipe := s.Client.Pipeline()
	pipe.HSet(ctx, JobKeyPrefix+jobID, "status", "COMPLETED")
	pipe.SRem(ctx, "active_jobs", jobID)
	pipe.Incr(ctx, "metrics:completed_jobs")
	_, err := pipe.Exec(ctx)
	return err
}

// MarkJobCancelled actually sets it to CANCELLED after worker drops it.
func (s *Store) MarkJobCancelled(ctx context.Context, jobID string) error {
	pipe := s.Client.Pipeline()
	pipe.HSet(ctx, JobKeyPrefix+jobID, "status", "CANCELLED")
	pipe.SRem(ctx, "active_jobs", jobID)
	pipe.Incr(ctx, "metrics:cancelled_jobs")
	_, err := pipe.Exec(ctx)
	return err
}

// UpdateHeartbeat sets the last heartbeat timestamp for a job
func (s *Store) UpdateHeartbeat(ctx context.Context, jobID string) error {
	key := fmt.Sprintf("job:last_heartbeat:%s", jobID)
	return s.Client.Set(ctx, key, time.Now().Unix(), 24*time.Hour).Err()
}

// GetActiveJobs returns all currently tracked active jobs
func (s *Store) GetActiveJobs(ctx context.Context) ([]string, error) {
	return s.Client.SMembers(ctx, "active_jobs").Result()
}

