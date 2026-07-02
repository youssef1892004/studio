package gateway

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/Starttoaster/video_to_text/internal/logger"
	"github.com/Starttoaster/video_to_text/internal/storage"
	"github.com/Starttoaster/video_to_text/internal/store"
	"go.uber.org/zap"
)

type IngestRequest struct {
	ID       string `json:"id"`
	URL      string `json:"url"`
	Size     int64  `json:"size"`
	Duration string `json:"duration"`
	UserID   string `json:"user_id"`
}

type IngestResponse struct {
	JobID string `json:"job_id"`
}

// strict regex: alphanumeric, underscores, dashes, slashes, and dots.
var s3KeyRegex = regexp.MustCompile(`^[a-zA-Z0-9_\-\/\.]+$`)

func IngestHandler(store *store.Store) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}

		var req IngestRequest
		if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
			logger.Log.Error("Failed to decode ingest request", zap.Error(err))
			http.Error(w, "Invalid request body", http.StatusBadRequest)
			return
		}

		if req.ID == "" || req.URL == "" {
			http.Error(w, "Missing required fields: id, url", http.StatusBadRequest)
			return
		}

		// Reject directory traversal and absolute paths in URL (assuming it's an S3 key)
		if strings.Contains(req.URL, "..") || strings.HasPrefix(req.URL, "/") {
			logger.Log.Warn("Invalid S3 key format (traversal or absolute path)", zap.String("s3_key", req.URL))
			http.Error(w, "Invalid S3 key format", http.StatusBadRequest)
			return
		}

		if !s3KeyRegex.MatchString(req.URL) {
			logger.Log.Warn("Invalid S3 key format (regex)", zap.String("s3_key", req.URL))
			http.Error(w, "Invalid S3 key format", http.StatusBadRequest)
			return
		}

		ctx := r.Context()

		// Rate Limiting Logic (10 jobs / hour per UserID)
		if req.UserID != "" {
			rateKey := "rate:user:" + req.UserID
			val, err := store.Client.Incr(ctx, rateKey).Result()
			if err != nil {
				logger.Log.Error("Failed to increment rate limit", zap.Error(err))
				http.Error(w, "Internal server error", http.StatusInternalServerError)
				return
			}
			if val == 1 {
				store.Client.Expire(ctx, rateKey, 3600*time.Second) // 1 hour
			}
			if val > 10 {
				logger.Log.Warn("Rate limit exceeded", zap.String("user_id", req.UserID))
				w.Header().Set("Content-Type", "application/json")
				w.WriteHeader(http.StatusTooManyRequests)
				w.Write([]byte(`{"error": "rate_limit_exceeded"}`))
				return
			}
		}

		// Use req.URL as s3Key
		err := store.CreateJob(ctx, req.ID, req.URL, req.Size, req.Duration)
		if err != nil {
			logger.Log.Error("Failed to create job", zap.Error(err))
			http.Error(w, "Internal server error", http.StatusInternalServerError)
			return
		}

		logger.Log.Info("Job created", zap.String("job_id", req.ID), zap.String("s3_key", req.URL))

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusAccepted)
		json.NewEncoder(w).Encode(IngestResponse{JobID: req.ID})
	}
}

// StatusHandler returns the current status and progress of a job
func StatusHandler(s *store.Store) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}

		// Since we don't have a strict router like Chi or Gorilla, we extract ID from path
		// Path: /internal/status/{id}
		parts := strings.Split(r.URL.Path, "/")
		if len(parts) < 4 || parts[3] == "" {
			http.Error(w, "Missing job ID", http.StatusBadRequest)
			return
		}
		jobID := parts[3]

		details, err := s.GetJobDetails(r.Context(), jobID)
		if err != nil {
			if err.Error() == "job not found" {
				http.Error(w, "Job not found", http.StatusNotFound)
				return
			}
			logger.Log.Error("Failed to get job details", zap.Error(err))
			http.Error(w, "Internal server error", http.StatusInternalServerError)
			return
		}

		response := map[string]interface{}{
			"jobId":        details.JobID,
			"status":       details.Status,
			"progress":     details.Progress,
			"currentChunk": details.CurrentChunk,
			"totalChunks":  details.TotalChunks,
		}

		if details.Status == "COMPLETED" || details.Status == "completed" {
			response["resultReady"] = true
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(response)
	}
}

// ResultHandler fetches the final completed JSON from S3.
func ResultHandler(s *store.Store, s3Client *storage.S3Client) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		parts := strings.Split(strings.Trim(r.URL.Path, "/"), "/")
		if len(parts) < 3 {
			http.Error(w, "missing job id", http.StatusBadRequest)
			return
		}
		jobID := parts[2]

		// Ensure it's COMPLETED
		details, err := s.GetJobDetails(r.Context(), jobID)
		if err != nil {
			http.Error(w, "job not found", http.StatusNotFound)
			return
		}
		if details.Status != "COMPLETED" && details.Status != "completed" {
			http.Error(w, "result not ready", http.StatusConflict)
			return
		}

		s3Key := fmt.Sprintf("transcripts/%s.json", jobID)
		stream, err := s3Client.GetStream(r.Context(), s3Key)
		if err != nil {
			logger.Log.Error("Failed to fetch transcript from S3", zap.Error(err))
			http.Error(w, "failed to read result", http.StatusInternalServerError)
			return
		}
		defer stream.Close()

		w.Header().Set("Content-Type", "application/json")
		io.Copy(w, stream)
	}
}

// CancelHandler marks a job as CANCELLED
func CancelHandler(store *store.Store) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}

		// Path: /internal/cancel/{id}
		parts := strings.Split(r.URL.Path, "/")
		if len(parts) < 4 || parts[3] == "" {
			http.Error(w, "Missing job ID", http.StatusBadRequest)
			return
		}
		jobID := parts[3]

		err := store.CancelJob(r.Context(), jobID)
		if err != nil {
			if err.Error() == "job not found" {
				http.Error(w, "Job not found", http.StatusNotFound)
			} else {
				logger.Log.Error("Failed to cancel job", zap.Error(err))
				http.Error(w, "Internal server error", http.StatusInternalServerError)
			}
			return
		}

		logger.Log.Info("Job cancel requested", zap.String("job_id", jobID))

		w.Header().Set("Content-Type", "application/json")
		w.WriteHeader(http.StatusOK)
		w.Write([]byte(`{"message": "Job cancellation requested"}`))
	}
}

// MetricsHandler returns the current stats of the service
func MetricsHandler(store *store.Store, maxConcurrency int) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}

		ctx := r.Context()
		redisClient := store.Client

		// queued_jobs
		qSplitter, _ := redisClient.LLen(ctx, "queue:splitter").Result()
		qTranscriber, _ := redisClient.LLen(ctx, "queue:transcriber").Result()
		queuedJobs := qSplitter + qTranscriber

		// processing_jobs
		processingJobs, _ := redisClient.SCard(ctx, "active_jobs").Result()

		// Counters
		completedJobs, _ := redisClient.Get(ctx, "metrics:completed_jobs").Int64()
		failedJobs, _ := redisClient.Get(ctx, "metrics:failed_jobs").Int64()
		cancelledJobs, _ := redisClient.Get(ctx, "metrics:cancelled_jobs").Int64()

		redisHealthy := true
		if err := redisClient.Ping(ctx).Err(); err != nil {
			redisHealthy = false
		}

		response := map[string]interface{}{
			"queued_jobs":     queuedJobs,
			"processing_jobs": processingJobs,
			"completed_jobs":  completedJobs,
			"failed_jobs":     failedJobs,
			"cancelled_jobs":  cancelledJobs,
			"workers":         maxConcurrency, // Or maxConcurrency * num_procs if known
			"redis":           redisHealthy,
		}

		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(response)
	}
}

// HealthHandler returns the health status of the gateway and its dependencies
func HealthHandler(store *store.Store, maxConcurrency int) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet {
			http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
			return
		}

		redisHealthy := true
		if err := store.Client.Ping(r.Context()).Err(); err != nil {
			redisHealthy = false
			logger.Log.Error("Health check: Redis ping failed", zap.Error(err))
		}

		status := "ok"
		if !redisHealthy {
			status = "degraded"
		}

		response := map[string]interface{}{
			"status":  status,
			"redis":   redisHealthy,
			"workers": maxConcurrency,
		}

		w.Header().Set("Content-Type", "application/json")
		if !redisHealthy {
			w.WriteHeader(http.StatusServiceUnavailable)
		} else {
			w.WriteHeader(http.StatusOK)
		}
		json.NewEncoder(w).Encode(response)
	}
}

