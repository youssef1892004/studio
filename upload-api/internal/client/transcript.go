package client

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"time"
)

type TranscriptClient interface {
	TriggerIngest(ctx context.Context, req IngestRequest) error
}

type HTTPTranscriptClient struct {
	BaseURL        string
	InternalSecret string
	HTTPClient     *http.Client
}

func NewHTTPTranscriptClient(baseURL, internalSecret string) *HTTPTranscriptClient {
	return &HTTPTranscriptClient{
		BaseURL:        baseURL,
		InternalSecret: internalSecret,
		HTTPClient: &http.Client{
			Timeout: 5 * time.Second,
		},
	}
}

type IngestRequest struct {
	ID       string `json:"id"`
	URL      string `json:"url"`
	Size     int64  `json:"size"`
	Duration string `json:"duration"`
}

func (c *HTTPTranscriptClient) TriggerIngest(ctx context.Context, req IngestRequest) error {
	url := fmt.Sprintf("%s/internal/ingest", c.BaseURL)

	// Debug Logging
	log.Printf("START Transcript Ingest Trigger | ID: %s | Size: %d", req.ID, req.Size)

	payload := req
	bodyBytes, err := json.Marshal(payload)
	if err != nil {
		return fmt.Errorf("failed to marshal request: %w", err)
	}

	// Retry loop
	maxRetries := 3
	var lastErr error

	for i := 0; i < maxRetries; i++ {
		// Prepare request
		req, err := http.NewRequestWithContext(ctx, http.MethodPost, url, bytes.NewBuffer(bodyBytes))
		if err != nil {
			return fmt.Errorf("failed to create request: %w", err)
		}
		req.Header.Set("Content-Type", "application/json")
		// Add Authentication Header
		req.Header.Set("X-Internal-Secret", c.InternalSecret)

		// Execute request
		resp, err := c.HTTPClient.Do(req)
		if err != nil {
			lastErr = err
			log.Printf("FAIL Transcript API Request failed (Attempt %d/%d): %v", i+1, maxRetries, err)
			// Exponential backoff: 500ms, 1s, 2s
			sleepTime := time.Duration(1<<i) * 500 * time.Millisecond
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(sleepTime):
				continue // Retry
			}
		}
		defer resp.Body.Close()

		if resp.StatusCode == http.StatusOK || resp.StatusCode == http.StatusAccepted {
			log.Printf("SUCCESS Transcript API Request accepted | Target: %s", payload.ID)
			return nil
		}

		// If status is not 200, we might want to retry 5xx, but fail on 4xx?
		// For now, let's treat non-200 as fatal or transient?
		// Simpler: treat 500/502/503/504 as retryable
		if resp.StatusCode >= 500 {
			lastErr = fmt.Errorf("transcript api returned status: %d", resp.StatusCode)
			log.Printf("FAIL Transcript API Error (Attempt %d/%d) | Status: %d", i+1, maxRetries, resp.StatusCode)
			sleepTime := time.Duration(1<<i) * 500 * time.Millisecond
			select {
			case <-ctx.Done():
				return ctx.Err()
			case <-time.After(sleepTime):
				continue // Retry
			}
		}

		log.Printf("FAIL Transcript API Terminal Error | Status: %d", resp.StatusCode)
		return fmt.Errorf("transcript api returned unexpected status: %d", resp.StatusCode)
	}

	log.Printf("FAIL Transcript API Exhausted %d Retries", maxRetries)
	return fmt.Errorf("failed after %d retries: %w", maxRetries, lastErr)
}
