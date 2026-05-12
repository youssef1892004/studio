package transcribe

import (
	"context"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"

	"github.com/Starttoaster/video_to_text/internal/config"
	"github.com/Starttoaster/video_to_text/internal/logger"
	"go.uber.org/zap"
)

type CliTranscriber struct {
	cliPath   string
	modelPath string
	threads   string
	language  string
}

func NewCliTranscriber(cfg *config.Config) *CliTranscriber {
	return &CliTranscriber{
		cliPath:   cfg.WhisperCliPath,
		modelPath: cfg.WhisperModelPath,
		threads:   cfg.WhisperThreads,
		language:  cfg.WhisperLanguage,
	}
}

// WhisperCLIOutput represents the JSON structure from whisper.cpp -oj
type WhisperCLIOutput struct {
	Transcriptions []struct {
		Timestamps struct {
			From string `json:"from"`
			To   string `json:"to"`
		} `json:"timestamps"`
		Offsets struct {
			From int64 `json:"from"`
			To   int64 `json:"to"`
		} `json:"offsets"`
		Text string `json:"text"`
	} `json:"transcription"`
}

func (c *CliTranscriber) Transcribe(ctx context.Context, jobID string, segmentIndex int, filePath string) (*Result, error) {
	// Prepare output file path for JSON
	// whisper.cpp -of <base> will append .json if -oj is used.
	// We want to control the output location.

	// Create a temp output base
	tmpBase := filePath + "_out"
	// e.g. /tmp/job/seg.wav -> /tmp/job/seg.wav_out
	// whisper will create /tmp/job/seg.wav_out.json

	args := []string{
		"-m", c.modelPath,
		"-f", filePath,
		"-oj",          // Output JSON
		"-of", tmpBase, // Output file base
		"--threads", c.threads, // Configurable threads
		"-l", c.language, // Language (auto or specific code like 'ar')
	}

	logger.Log.Info("Executing Whisper CLI", zap.String("command", c.cliPath), zap.Strings("args", args))

	cmd := exec.CommandContext(ctx, c.cliPath, args...)

	// Capture combined output for debugging (since stderr was empty)
	outputBytes, err := cmd.CombinedOutput()
	if err != nil {
		return nil, fmt.Errorf("whisper cli execution failed: %w, output: %s", err, string(outputBytes))
	}

	// Read the generated JSON file
	jsonPath := tmpBase + ".json"
	defer os.Remove(jsonPath) // Cleanup

	data, err := os.ReadFile(jsonPath)
	if err != nil {
		return nil, fmt.Errorf("failed to read whisper output %s: %w", jsonPath, err)
	}

	// Parse JSON
	var output WhisperCLIOutput
	if err := json.Unmarshal(data, &output); err != nil {
		return nil, fmt.Errorf("failed to parse whisper json: %w", err)
	}

	// Convert to internal Result
	result := &Result{
		JobID:        jobID,
		SegmentIndex: segmentIndex,
		Segments:     make([]Segment, 0, len(output.Transcriptions)),
	}

	for _, t := range output.Transcriptions {
		seg := Segment{
			Text:  t.Text,
			Start: float64(t.Offsets.From) / 1000.0,
			End:   float64(t.Offsets.To) / 1000.0,
		}
		result.Segments = append(result.Segments, seg)
	}

	return result, nil
}
