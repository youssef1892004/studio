package aggregator

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/Starttoaster/video_to_text/internal/config"
	"github.com/Starttoaster/video_to_text/internal/logger"
	"github.com/stretchr/testify/assert"
)

// We need to test sendCallbacks logic. Since it's private, we test it via a small wrapper or just verify code manually.
// But wait, we are in package `aggregator`, so we CAN access `sendCallbacks`.

func TestSendCallbacks(t *testing.T) {
	logger.Init("dev")

	// 1. Setup Mock Servers for Webhooks
	var uploadedMethod string
	var uploadedPath string
	var uploadedHeaders http.Header
	uploadServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		uploadedMethod = r.Method
		uploadedPath = r.URL.Path
		uploadedHeaders = r.Header
		w.WriteHeader(http.StatusOK)
	}))
	defer uploadServer.Close()

	var kimiPayload map[string]interface{}
	kimiServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		json.NewDecoder(r.Body).Decode(&kimiPayload)
		w.WriteHeader(http.StatusOK)
	}))
	defer kimiServer.Close()

	// 2. Configure Aggregator
	cfg := &config.Config{
		S3Bucket:         "test-bucket",
		UploadServiceURL: uploadServer.URL,
		KimiWebhookURL:   kimiServer.URL,
		InternalSecret:   "super-secret-test",
	}

	agg := &Aggregator{
		cfg: cfg,
	}

	// 3. Run sendCallbacks
	jobID := "job-123"
	transcriptKey := "transcripts/job-123.json"
	sourceKey := "videos/raw.mp4"

	agg.sendCallbacks(context.Background(), jobID, transcriptKey, sourceKey)

	// 4. Verify Payloads

	// Verify Kimi Payload
	assert.Equal(t, jobID, kimiPayload["job_id"])
	assert.Equal(t, "s3://test-bucket/transcripts/job-123.json", kimiPayload["transcript_s3_url"])

	// Verify Upload Payload
	assert.Equal(t, "DELETE", uploadedMethod)
	assert.Equal(t, "/files/videos/raw.mp4", uploadedPath)
	assert.Equal(t, "super-secret-test", uploadedHeaders.Get("X-Internal-Secret"))
}
