package models

import (
	"time"
)

type JobStatus string

const (
	JobStatusQueued     JobStatus = "queued"
	JobStatusProcessing JobStatus = "processing"
	JobStatusDone       JobStatus = "done"
	JobStatusFailed     JobStatus = "failed"
)

type Job struct {
	JobID         string    `json:"job_id"`
	Status        JobStatus `json:"status"`
	TranscriptURL string    `json:"transcript_url"`
	Result        string    `json:"result,omitempty"`     // AI output
	ResultURL     string    `json:"result_url,omitempty"` // S3 path to result
	Error         string    `json:"error,omitempty"`
	CreatedAt     time.Time `json:"created_at"`
	CompletedAt   time.Time `json:"completed_at,omitempty"`
}
