package ffmpeg

import (
	"context"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/Starttoaster/video_to_text/internal/logger"
	"go.uber.org/zap"
)

// SegmentMetadata holds precise timing for a segment
type SegmentMetadata struct {
	Filename  string  `json:"filename"`
	StartTime float64 `json:"start_time"`
	EndTime   float64 `json:"end_time"`
}

// SplitAudio streams video from inputStream and splits it into audio chunks in outputDir.
// Returns a list of generated file paths and their metadata.
func SplitAudio(ctx context.Context, inputStream io.ReadCloser, outputDir string) ([]SegmentMetadata, error) {
	defer inputStream.Close()

	// Ensure output directory exists
	if err := os.MkdirAll(outputDir, 0755); err != nil {
		return nil, fmt.Errorf("failed to create output dir: %w", err)
	}

	outputPattern := filepath.Join(outputDir, "%03d.wav")
	csvListPath := filepath.Join(outputDir, "segments.csv")

	// FFmpeg command:
	// -segment_list_type csv : Output CSV format
	// -segment_list ...      : Path to CSV list
	args := []string{
		"-y",           // Force overwrite
		"-hide_banner", // Reduce log noise
		"-nostats",     // Reduce log noise
		"-i", "pipe:0",
		"-f", "segment",
		"-segment_time", "300",
		"-segment_list_type", "csv",
		"-segment_list", csvListPath,
		"-vn",
		"-ac", "1",
		"-ar", "16000",
		"-c:a", "pcm_s16le",
		outputPattern,
	}

	cmd := exec.CommandContext(ctx, "ffmpeg", args...)
	cmd.Stdin = inputStream

	// Capture stderr
	var stderr strings.Builder
	cmd.Stderr = &stderr

	logger.Log.Info("Starting FFmpeg split", zap.String("output_pattern", outputPattern))

	if err := cmd.Run(); err != nil {
		logger.Log.Error("FFmpeg failed", zap.String("stderr", stderr.String()))
		return nil, fmt.Errorf("ffmpeg execution failed: %w", err)
	}

	// Parse CSV List
	metadata, err := parseSegmentList(csvListPath, outputDir)
	if err != nil {
		return nil, fmt.Errorf("failed to parse segment list: %w", err)
	}

	return metadata, nil
}

func parseSegmentList(csvPath, outputDir string) ([]SegmentMetadata, error) {
	// CSV Format: filename, start_time, end_time
	// segment_000.wav,0.000000,300.000000

	f, err := os.Open(csvPath)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	var metadata []SegmentMetadata

	// Simple manual parsing to avoid dependency for now, or use encoding/csv
	// encoding/csv is standard lib.
	// But let's check imports first. We didn't import encoding/csv in original file.
	// Let's assume we add it or just use simple string split.
	// Given we are modifying the file, we should add imports if we use csv package.
	// But replace_file_content is for contiguous blocks. Imports are at top.
	// If I use multi_replace, I can add import.
	// Or I can just use scanner.

	// Let's use io.ReadAll then strings.Split
	data, err := io.ReadAll(f)
	if err != nil {
		return nil, err
	}

	lines := strings.Split(string(data), "\n")
	for _, line := range lines {
		if strings.TrimSpace(line) == "" {
			continue
		}
		parts := strings.Split(line, ",")
		if len(parts) < 3 {
			continue
		}

		filename := parts[0]
		startStr := parts[1]
		endStr := parts[2]

		start, _ := strconv.ParseFloat(startStr, 64)
		end, _ := strconv.ParseFloat(endStr, 64)

		fullPath := filepath.Join(outputDir, filename)

		// verify existence?
		if _, err := os.Stat(fullPath); err == nil {
			metadata = append(metadata, SegmentMetadata{
				Filename:  fullPath,
				StartTime: start,
				EndTime:   end,
			})
		}
	}

	return metadata, nil
}

func validateSegment(ctx context.Context, filePath string) (bool, error) {
	// 1. Check file size (> 1KB)
	info, err := os.Stat(filePath)
	if err != nil {
		return false, err
	}
	if info.Size() < 1024 {
		logger.Log.Warn("Segment too small", zap.String("file", filePath), zap.Int64("size", info.Size()))
		return false, nil
	}

	// 2. Check duration with ffprobe
	// ffprobe -v error -show_entries format=duration -of default=noprint_wrappers=1:nokey=1 input.wav
	args := []string{
		"-v", "error",
		"-show_entries", "format=duration",
		"-of", "default=noprint_wrappers=1:nokey=1",
		filePath,
	}

	cmd := exec.CommandContext(ctx, "ffprobe", args...)
	output, err := cmd.Output()
	if err != nil {
		return false, fmt.Errorf("ffprobe failed: %w", err)
	}

	durationStr := strings.TrimSpace(string(output))
	duration, err := strconv.ParseFloat(durationStr, 64)
	if err != nil {
		return false, fmt.Errorf("failed to parse duration '%s': %w", durationStr, err)
	}

	if duration < 0.1 {
		logger.Log.Warn("Segment duration too short", zap.String("file", filePath), zap.Float64("duration", duration))
		return false, nil
	}

	return true, nil
}
