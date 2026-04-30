package gateway

import (
	"encoding/json"
	"net/http"
	"regexp"

	"strings"

	"github.com/Starttoaster/video_to_text/internal/logger"
	"github.com/Starttoaster/video_to_text/internal/store"
	"go.uber.org/zap"
)

type IngestRequest struct {
	ID       string `json:"id"`
	URL      string `json:"url"`
	Size     int64  `json:"size"`
	Duration string `json:"duration"`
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
