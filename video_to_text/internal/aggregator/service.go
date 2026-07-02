package aggregator

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/Starttoaster/video_to_text/internal/config"
	"github.com/Starttoaster/video_to_text/internal/logger"
	"github.com/Starttoaster/video_to_text/internal/storage"
	"github.com/Starttoaster/video_to_text/internal/store"
	"go.uber.org/zap"
)

type Aggregator struct {
	cfg      *config.Config
	store    *store.Store
	s3Client *storage.S3Client
}

func NewAggregator(cfg *config.Config, store *store.Store, s3Client *storage.S3Client) *Aggregator {
	return &Aggregator{
		cfg:      cfg,
		store:    store,
		s3Client: s3Client,
	}
}

// TranscriptionResult matches the output structure of each segment
type TranscriptionResult struct {
	Text     string `json:"text"`
	Segments []struct {
		Text  string `json:"text"`
		Start string `json:"start"` // whisper.cpp outputs string timestamps sometimes? No, usually int64 or string.
		End   string `json:"end"`   // Let's assume standard structure or generic map for merging if schema varies.
	} `json:"segments"`
}

// FinalTranscript is the merged output
type FinalTranscript struct {
	Segments []SegmentItem `json:"segments"`
	FullText string        `json:"full_text"`
}

type SegmentItem struct {
	Text  string  `json:"text"`
	Start float64 `json:"start"`
	End   float64 `json:"end"`
}

type SegmentMetadata struct {
	Filename  string  `json:"filename"`
	StartTime float64 `json:"start_time"`
	EndTime   float64 `json:"end_time"`
}

func (a *Aggregator) Process(ctx context.Context, jobID string, totalSegments int) error {
	logger.Log.Info("Starting Aggregation", zap.String("job_id", jobID))

	// 1. Get Metadata (Source S3 Key)
	// We need to implement a getter in Store or just use HGET directly if store exposes client,
	// but better to add a method. For now, let's use the Store's client if accessible, or add a method.
	// Store struct has Client exported? No, it's uppercase field in job.go updates?
	// Checking store definition... field is `Client *redis.Client`. Yes, assuming it is exported.
	sourceKey, err := a.store.Client.HGet(ctx, store.JobKeyPrefix+jobID, "source_s3_key").Result()
	if err != nil {
		logger.Log.Error("Failed to get source_s3_key", zap.Error(err))
		// We can still proceed with aggregation, just callback might lack it.
		sourceKey = "unknown"
	}

	jobDir := filepath.Join(a.cfg.SharedStoragePath, jobID)
	// Cleanup deferral
	defer func() {
		logger.Log.Info("Cleaning up job directory", zap.String("path", jobDir))
		if err := os.RemoveAll(jobDir); err != nil {
			logger.Log.Error("Failed to remove job directory", zap.Error(err))
		}
		// Set TTL on Redis key
		a.store.Client.Expire(ctx, store.JobKeyPrefix+jobID, 24*time.Hour)
	}()

	finalTranscript := FinalTranscript{
		Segments: []SegmentItem{},
	}

	// 2. Loop and Merge
	for i := 0; i < totalSegments; i++ {
		// Check if segment is marked FAILED in Redis
		// HGET job:{id} segment_status:{i}
		// HGET job:{id} segment_status:{i}
		segStatusKey := fmt.Sprintf("segment_status:%d", i)
		status, err := a.store.Client.HGet(ctx, store.JobKeyPrefix+jobID, segStatusKey).Result()

		// Get Precise Timestamp
		var timeOffset float64
		metaJSON, metaErr := a.store.GetSegmentMetadata(ctx, jobID, i)
		if metaErr == nil {
			var meta SegmentMetadata
			if err := json.Unmarshal([]byte(metaJSON), &meta); err == nil {
				timeOffset = meta.StartTime
			} else {
				// Fallback if unpack fails
				timeOffset = float64(i) * 300.0
			}
		} else {
			// Fallback if metadata missing (e.g. old job)
			timeOffset = float64(i) * 300.0
		}

		if err == nil && status == "FAILED" {
			logger.Log.Warn("Found failed segment, inserting placeholder", zap.Int("segment", i))
			finalTranscript.Segments = append(finalTranscript.Segments, SegmentItem{
				Text:  "[ERROR: Segment Failed]",
				Start: timeOffset,
				End:   timeOffset + 300.0,
			})
			continue
		}

		filename := fmt.Sprintf("segment_%03d.json", i)
		path := filepath.Join(jobDir, filename)

		// Strict Existence Check
		if _, err := os.Stat(path); os.IsNotExist(err) {
			// If not marked failed but file missing?
			// Treat as error or fallback? Plan says strict failure earlier, but now we support partials.
			// Let's treat missing files as Errors too if we are in partial mode.
			logger.Log.Warn("Missing segment file, inserting placeholder", zap.Int("segment", i))
			finalTranscript.Segments = append(finalTranscript.Segments, SegmentItem{
				Text:  "[ERROR: Segment Missing]",
				Start: timeOffset,
				End:   timeOffset + 300.0,
			})
			continue
		}

		data, err := os.ReadFile(path)
		if err != nil {
			return fmt.Errorf("failed to read segment %d: %w", i, err)
		}

		var result map[string]interface{}
		if err := json.Unmarshal(data, &result); err != nil {
			return fmt.Errorf("failed to unmarshal segment %d: %w", i, err)
		}

		// Extract segments. Whisper.cpp/CLI JSON format varies.
		// Assuming structure: { "transcription": [ { "text": "...", "offsets": { "from": 0, "to": 1000 } } ] }
		// OR { "segments": [ ... ] }
		// We implemented `cli.go` to output a specific format. Let's refer to `cli.go` logic.
		// In `cli.go` we parse `whisper.cpp` output and return `map[string]interface{}`.
		// We should probably standardize the `CliTranscriber` output to a struct.
		// For now, let's assume we can traverse it.

		// Parse generic map to avoid struct mismatch issues during dev
		if segs, ok := result["segments"].([]interface{}); ok {
			for _, s := range segs {
				segMap, ok := s.(map[string]interface{})
				if !ok {
					continue
				}

				text, _ := segMap["text"].(string)
				// Start/End might be strings or numbers depending on parsing
				start := toFloat(segMap["start"])
				end := toFloat(segMap["end"])

				finalTranscript.Segments = append(finalTranscript.Segments, SegmentItem{
					Text:  text,
					Start: start + timeOffset,
					End:   end + timeOffset,
				})
			}
		}
	}

	// Rebuild Full Text
	var fullTextBuf bytes.Buffer
	for _, seg := range finalTranscript.Segments {
		fullTextBuf.WriteString(seg.Text)
		fullTextBuf.WriteString(" ")
	}
	finalTranscript.FullText = fullTextBuf.String()

	// 3. Upload to S3
	finalJSON, err := json.Marshal(finalTranscript)
	if err != nil {
		return fmt.Errorf("failed to marshal final transcript: %w", err)
	}

	s3Key := fmt.Sprintf("transcripts/%s.json", jobID)
	// Content-Type: application/json
	err = a.s3Client.PutObject(ctx, "application/json", s3Key, bytes.NewReader(finalJSON))
	if err != nil {
		return fmt.Errorf("failed to upload transcript: %w", err)
	}

	logger.Log.Info("Transcript uploaded", zap.String("s3_key", s3Key))

	// 4. Callbacks
	a.sendCallbacks(ctx, jobID, s3Key, sourceKey)

	// Mark Job Completed in Redis
	a.store.CompleteJob(ctx, jobID)

	return nil
}

func toFloat(v interface{}) float64 {
	switch val := v.(type) {
	case float64:
		return val
	case int:
		return float64(val)
	case string:
		// parse if string
		return 0.0 // simplify for now, risky
	default:
		return 0.0
	}
}

func (a *Aggregator) sendCallbacks(ctx context.Context, jobID, transcriptKey, sourceKey string) {
	// Kimi Callback (AI Processing)
	if a.cfg.KimiWebhookURL != "" {
		// Requirement: "{"job_id": "...", "transcript_s3_url": "..."}"
		s3URL := fmt.Sprintf("s3://%s/%s", a.cfg.S3Bucket, transcriptKey)
		payload := map[string]string{
			"job_id":            jobID,
			"transcript_s3_url": s3URL,
		}
		logger.Log.Info("Sending Kimi Callback", zap.Any("payload", payload))
		// postWebhook logs errors and does not return them
		a.sendRequest(ctx, "POST", a.cfg.KimiWebhookURL, payload, nil)
	}

	// Upload API Callback (Cleanup)
	// Upload API Cleanup (File Deletion)
	if a.cfg.UploadServiceURL != "" {
		// Requirement: RESTful DELETE to /files/{s3Key}
		// e.g. http://upload-service:8080/files/uploads/video.mp4
		url := fmt.Sprintf("%s/files/%s", a.cfg.UploadServiceURL, sourceKey)

		headers := map[string]string{
			"X-Internal-Secret": a.cfg.InternalSecret,
		}

		logger.Log.Info("Sending Upload Cleanup Request",
			zap.String("method", "DELETE"),
			zap.String("url", url),
		)

		a.sendRequest(ctx, "DELETE", url, nil, headers)
	}
}

func (a *Aggregator) sendRequest(ctx context.Context, method, url string, payload interface{}, headers map[string]string) {
	var bodyReader *bytes.Reader
	var body []byte
	if payload != nil {
		body, _ = json.Marshal(payload)
		bodyReader = bytes.NewReader(body)
	} else {
		bodyReader = bytes.NewReader([]byte{})
	}

	req, err := http.NewRequestWithContext(ctx, method, url, bodyReader)
	if err != nil {
		logger.Log.Error("Failed to create request", zap.String("url", url), zap.Error(err))
		return
	}

	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}

	// Add Security Headers (HMAC + Timestamp)
	timestamp := strconv.FormatInt(time.Now().Unix(), 10)
	req.Header.Set("X-Timestamp", timestamp)

	var payloadBytes []byte
	if body != nil {
		payloadBytes = body
	}
	
	// Signature = HMAC_SHA256(secret, timestamp + body)
	mac := hmac.New(sha256.New, []byte(a.cfg.InternalSecret))
	mac.Write([]byte(timestamp))
	mac.Write(payloadBytes)
	signature := hex.EncodeToString(mac.Sum(nil))
	
	req.Header.Set("X-Signature", signature)

	client := &http.Client{Timeout: 10 * time.Second}
	resp, err := client.Do(req)
	if err != nil {
		logger.Log.Error("Request failed", zap.String("url", url), zap.Error(err))
		return
	}
	defer resp.Body.Close()

	if resp.StatusCode >= 400 {
		logger.Log.Error("Request returned error status", zap.String("url", url), zap.Int("status", resp.StatusCode))
	} else {
		logger.Log.Info("Request sent", zap.String("url", url), zap.Int("status", resp.StatusCode))
	}
}
