package transcribe

import (
	"time"

	"github.com/Starttoaster/video_to_text/internal/config"
)

func NewTranscriber(cfg *config.Config) (Transcriber, error) {
	if cfg.WhisperCliPath != "" {
		return NewCliTranscriber(cfg), nil
	}

	// Fallback to Mock if no CLI path provided
	return NewMockTranscriber(2 * time.Second), nil
}
