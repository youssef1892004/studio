package transcribe

import (
	"context"
	"fmt"
	"time"

	"github.com/Starttoaster/video_to_text/internal/logger"
	"go.uber.org/zap"
)

type MockTranscriber struct {
	Delay time.Duration
}

func NewMockTranscriber(delay time.Duration) *MockTranscriber {
	return &MockTranscriber{Delay: delay}
}

func (m *MockTranscriber) Transcribe(ctx context.Context, jobID string, segmentIndex int, filePath string) (*Result, error) {
	logger.Log.Info("Mock Transcribe started", zap.String("file", filePath))

	select {
	case <-time.After(m.Delay):
	case <-ctx.Done():
		return nil, ctx.Err()
	}

	// simulate some text
	return &Result{
		JobID:        jobID,
		SegmentIndex: segmentIndex,
		Segments: []Segment{
			{Start: 0.0, End: 2.5, Text: fmt.Sprintf("This is segment %d from job %s.", segmentIndex, jobID)},
			{Start: 2.5, End: 5.0, Text: "Mock transcription completed successfully."},
		},
		Duration: 5.0,
	}, nil
}
