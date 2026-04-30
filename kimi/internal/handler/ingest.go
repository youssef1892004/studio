package handler

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"time"

	"kimi-api/internal/config"
	"kimi-api/internal/logger"
	"kimi-api/internal/models"
	"kimi-api/internal/storage"
	"kimi-api/internal/store"

	"go.uber.org/zap"
)

type ProcessRequest struct {
	JobID         string `json:"job_id"`
	TranscriptURL string `json:"transcript_s3_url"`
}

type JobResponse struct {
	JobID                string    `json:"job_id"`
	Status               string    `json:"status"`
	ResultURL            string    `json:"result_s3_url,omitempty"`
	CompletedAt          time.Time `json:"completed_at,omitempty"`
	Error                string    `json:"error,omitempty"`
	TranscriptURL        string    `json:"transcript_s3_url,omitempty"`
	DebugTranscriptInput string    `json:"debug_transcript_input,omitempty"`
}

type Handler struct {
	store   *store.Store
	storage *storage.S3Client
}

func New(store *store.Store, storage *storage.S3Client) *Handler {
	return &Handler{
		store:   store,
		storage: storage,
	}
}

func (h *Handler) ProcessJob(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	var req ProcessRequest
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		http.Error(w, "Invalid request body", http.StatusBadRequest)
		return
	}

	if req.JobID == "" || req.TranscriptURL == "" {
		http.Error(w, "Missing job_id or transcript_s3_url", http.StatusBadRequest)
		return
	}

	job := &models.Job{
		JobID:         req.JobID,
		Status:        models.JobStatusQueued,
		TranscriptURL: req.TranscriptURL,
		CreatedAt:     time.Now(),
	}

	// Save to Redis and Enqueue
	if err := h.store.CreateJob(r.Context(), job); err != nil {
		logger.Log.Error("Failed to enqueue job", zap.String("job_id", req.JobID), zap.Error(err))
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	logger.Log.Info("Job enqueued successfully", zap.String("job_id", req.JobID))
	w.WriteHeader(http.StatusOK)
	w.Write([]byte("OK"))
}

func (h *Handler) GetJobStatus(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// Extract Job ID from URL path using Go 1.22+ wildcard
	jobID := r.PathValue("job_id")

	// Strip leading slash if present (wildcards might capture it)
	jobID = strings.TrimPrefix(jobID, "/")

	if jobID == "" {
		http.Error(w, "Invalid job ID", http.StatusBadRequest)
		return
	}

	job, err := h.store.GetJob(r.Context(), jobID)
	if err != nil {
		// Distinguish not found vs error?
		// Redis error "redis: nil" handled in store, returns "job not found"
		if strings.Contains(err.Error(), "not found") {
			http.Error(w, "Job not found", http.StatusNotFound)
			return
		}
		logger.Log.Error("Failed to get job status", zap.String("job_id", jobID), zap.Error(err))
		http.Error(w, "Internal server error", http.StatusInternalServerError)
		return
	}

	resp := JobResponse{
		JobID:       job.JobID,
		Status:      string(job.Status),
		CompletedAt: job.CompletedAt,
		Error:       job.Error,
	}

	if job.Status == models.JobStatusDone && job.ResultURL != "" {
		// Generate Presigned URL
		presignedURL, err := h.storage.GeneratePresignedURL(r.Context(), job.ResultURL, 15*time.Minute)
		if err != nil {
			logger.Log.Error("Failed to generate presigned url", zap.String("job_id", jobID), zap.Error(err))
		} else {
			resp.ResultURL = presignedURL
		}
	}

	// Debug Mode: Fetch the input transcript
	debugParam := r.URL.Query().Get("debug")
	cfg := config.Load()

	// Add logs to trace why debug might be failing
	if debugParam == "true" || debugParam == "transcript" {
		logger.Log.Info("Debug request received",
			zap.Bool("config_debug_mode", cfg.DebugMode),
			zap.String("query_debug", debugParam),
			zap.String("job_transcript_url", job.TranscriptURL),
		)
	}

	if cfg.DebugMode && (debugParam == "true" || debugParam == "transcript") {
		// Only if job has a transcript URL
		if job.TranscriptURL != "" {
			// Generate Presigned URL for the input transcript
			presignedInputURL, err := h.storage.GeneratePresignedURL(r.Context(), job.TranscriptURL, 15*time.Minute)
			if err != nil {
				logger.Log.Error("Failed to generate presigned transcript url", zap.Error(err))
				if debugParam == "transcript" {
					http.Error(w, "Failed to generate transcript URL", http.StatusInternalServerError)
					return
				}
				resp.TranscriptURL = fmt.Sprintf("Error generating URL: %v", err)
			} else {
				if debugParam == "transcript" {
					http.Redirect(w, r, presignedInputURL, http.StatusTemporaryRedirect)
					return
				}
				resp.TranscriptURL = presignedInputURL
			}

			// Also fetch content for immediate inspection (keep existing behavior)
			data, err := h.storage.Download(r.Context(), job.TranscriptURL)
			if err != nil {
				logger.Log.Error("Failed to download transcript", zap.Error(err))
				resp.DebugTranscriptInput = fmt.Sprintf("Error fetching transcript: %v", err)
			} else {
				logger.Log.Info("Successfully downloaded transcript", zap.Int("bytes", len(data)))
				resp.DebugTranscriptInput = string(data)
			}
		} else {
			logger.Log.Warn("Job has no transcript URL")
		}
	}

	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(resp)
}
