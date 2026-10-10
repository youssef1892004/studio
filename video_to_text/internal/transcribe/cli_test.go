package transcribe

import (
	"encoding/json"
	"testing"

	"github.com/stretchr/testify/assert"
)

func TestWhisperCLIOutputParsing(t *testing.T) {
	// Sample JSON output from whisper.cpp -oj
	jsonOutput := `{
		"transcription": [
			{
				"timestamps": {
					"from": "00:00:00,000",
					"to": "00:00:02,000"
				},
				"offsets": {
					"from": 0,
					"to": 2000
				},
				"text": " Hello world."
			},
			{
				"timestamps": {
					"from": "00:00:02,000",
					"to": "00:00:04,500"
				},
				"offsets": {
					"from": 2000,
					"to": 4500
				},
				"text": " This is a test."
			}
		]
	}`

	var output WhisperCLIOutput
	err := json.Unmarshal([]byte(jsonOutput), &output)
	assert.NoError(t, err)

	assert.Len(t, output.Transcriptions, 2)

	// Check first segment
	assert.Equal(t, int64(0), output.Transcriptions[0].Offsets.From)
	assert.Equal(t, int64(2000), output.Transcriptions[0].Offsets.To)
	assert.Equal(t, " Hello world.", output.Transcriptions[0].Text)

	// Check second segment
	assert.Equal(t, int64(2000), output.Transcriptions[1].Offsets.From)
	assert.Equal(t, int64(4500), output.Transcriptions[1].Offsets.To)
	assert.Equal(t, " This is a test.", output.Transcriptions[1].Text)
}
