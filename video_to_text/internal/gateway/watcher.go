package gateway

import (
	"context"
	"fmt"
	"strconv"
	"time"

	"github.com/Starttoaster/video_to_text/internal/logger"
	"github.com/Starttoaster/video_to_text/internal/store"
	"go.uber.org/zap"
)

// StartJobTimeoutWatcher runs a background loop to check for active jobs that have timed out
// (i.e. no heartbeat for > 12 hours).
func StartJobTimeoutWatcher(s *store.Store) {
	ticker := time.NewTicker(5 * time.Minute)
	defer ticker.Stop()

	for {
		<-ticker.C
		checkTimeouts(s)
	}
}

func checkTimeouts(s *store.Store) {
	ctx := context.Background()
	jobs, err := s.GetActiveJobs(ctx)
	if err != nil {
		logger.Log.Error("Watcher failed to get active jobs", zap.Error(err))
		return
	}

	now := time.Now().Unix()

	for _, jobID := range jobs {
		details, err := s.GetJobDetails(ctx, jobID)
		if err != nil {
			continue // Might be deleted or invalid
		}

		if details.Status == "processing" {
			hbKey := fmt.Sprintf("job:last_heartbeat:%s", jobID)
			hbStr, err := s.Client.Get(ctx, hbKey).Result()
			if err != nil {
				// No heartbeat found. We should give it some grace period.
				// If it's been in PROCESSING for a while with no heartbeat, something is wrong.
				// For simplicity, we just mark it failed.
				logger.Log.Warn("No heartbeat found for processing job", zap.String("job_id", jobID))
				s.MarkJobFailed(ctx, jobID, "Timeout: No heartbeat found")
				continue
			}

			hbInt, err := strconv.ParseInt(hbStr, 10, 64)
			if err == nil {
				if now-hbInt > 12*3600 {
					// Timed out!
					logger.Log.Error("Job timed out (no heartbeat > 12h)", zap.String("job_id", jobID))
					s.MarkJobFailed(ctx, jobID, "Timeout: No heartbeat received for > 12h")
				}
			}
		} else if details.Status == "completed" || details.Status == "failed" || details.Status == "cancelled" || details.Status == "cancel_requested" {
			// Cleanup from active_jobs if it somehow got stuck
			// The store should handle this, but it's a safety net.
			s.Client.SRem(ctx, "active_jobs", jobID)
		}
	}
}
