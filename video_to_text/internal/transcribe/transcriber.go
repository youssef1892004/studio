package transcribe

import (
	"context"
)

type Segment struct {
	Start float64 `json:"start"`
	End   float64 `json:"end"`
	Text  string  `json:"text"`
}

type Result struct {
	JobID        string    `json:"job_id"`
	SegmentIndex int       `json:"segment_index"`
	Segments     []Segment `json:"segments"`
	Duration     float64   `json:"duration_seconds"`
}

type Transcriber interface {
	Transcribe(ctx context.Context, jobID string, segmentIndex int, filePath string) (*Result, error)
}
