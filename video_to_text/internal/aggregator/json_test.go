package aggregator

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
)

// MockStoreClient and MockS3Client are needed.
// However, since we don't have easy mocks for redis.Client and S3Client in this test package without external deps,
// we will verify the JSON marshalling of FinalTranscript directly, which is the core request.
// The user wants to ensure the JSON output does not contain job_id.

func TestFinalTranscriptJSONStructure(t *testing.T) {
	transcript := FinalTranscript{
		Segments: []SegmentItem{
			{Text: "Hello", Start: 0.0, End: 1.0},
		},
		FullText: "Hello",
	}

	data, err := json.Marshal(transcript)
	assert.NoError(t, err)

	var output map[string]interface{}
	err = json.Unmarshal(data, &output)
	assert.NoError(t, err)

	_, hasJobID := output["job_id"]
	assert.False(t, hasJobID, "JSON output should not contain job_id")
	assert.Equal(t, "Hello", output["full_text"])
	assert.NotNil(t, output["segments"])
}

// Integration style test to verify Process logic if possible?
// Requires real Store and S3. Let's stick to unit testing the struct for now as it directly addresses the user request.
