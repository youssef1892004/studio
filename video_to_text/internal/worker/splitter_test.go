package worker

import (
	"context"
	"testing"
	"time"

	"github.com/Starttoaster/video_to_text/internal/config"
	"github.com/Starttoaster/video_to_text/internal/store"
	"github.com/go-redis/redismock/v9"
	"github.com/stretchr/testify/assert"
)

func TestSplitter_DurationCheck(t *testing.T) {
	// 1. Setup Mock Redis
	db, mock := redismock.NewClientMock()
	mockStore := store.NewWithClient(db)

	// 2. Setup Config
	cfg := &config.Config{
		MaxVideoDuration:  1 * time.Hour,
		SharedStoragePath: "/tmp/test",
	}

	splitter := NewSplitter(cfg, mockStore, nil) // nil S3 client, we expect failure before S3 usage

	ctx := context.Background()
	jobID := "job-duration-test"

	// 3. Test Case: Duration Exceeds Limit
	// Expect UpdateJobStatus calls because processJob does that first
	mock.ExpectHSet(store.JobKeyPrefix+jobID, "status", "PROCESSING").SetVal(1)
	mock.ExpectHSet(store.JobKeyPrefix+jobID, "segmentation_status", "IN_PROGRESS").SetVal(1)
	// Mock HGet "duration" -> "2h"
	mock.ExpectHGet(store.JobKeyPrefix+jobID, "duration").SetVal("2h")

	// execution
	err := splitter.processJob(ctx, jobID)

	// verification
	assert.Error(t, err)
	assert.Contains(t, err.Error(), "exceeds limit")

	// 4. Test Case: Duration Within Limit
	// We need to allow it to proceed to S3 part, which will fail because S3 is nil.
	// But that confirms it passed the duration check.
	jobIDOk := "job-ok"
	mock.ExpectHSet(store.JobKeyPrefix+jobIDOk, "status", "PROCESSING").SetVal(1)
	mock.ExpectHSet(store.JobKeyPrefix+jobIDOk, "segmentation_status", "IN_PROGRESS").SetVal(1)
	mock.ExpectHGet(store.JobKeyPrefix+jobIDOk, "duration").SetVal("30m")
	// It will then try to get s3_key
	mock.ExpectHGet(store.JobKeyPrefix+jobIDOk, "s3_key").SetVal("some-key")
	// Then S3... nil pointer panic if not handled?
	// processJob -> w.s3.GetStream -> panic if w.s3 is nil.
	// So we expect a panic or we mock S3 (harder).
	// We can just assert that "exceeds limit" error is NOT returned, but rather a panic or different error.

	assert.Panics(t, func() {
		splitter.processJob(ctx, jobIDOk)
	})
}
