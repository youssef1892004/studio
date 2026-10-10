package config

import (
	"fmt"
	"os"
	"strconv"
	"time"
)

type Config struct {
	RedisURL          string
	S3Bucket          string
	S3Endpoint        string
	MaxConcurrency    int
	InternalSecret    string
	Environment       string // "dev" or "prod"
	Port              string
	WhisperModelPath  string
	WhisperCliPath    string
	OutputDir         string
	KimiWebhookURL    string
	UploadServiceURL  string
	WhisperThreads    string
	WhisperLanguage   string // "auto", "ar", "en", etc.
	SharedStoragePath string
	MaxVideoDuration  time.Duration
}

func Load() (*Config, error) {
	cfg := &Config{
		RedisURL:          getEnv("REDIS_URL", "redis://127.0.0.1:6379/0"),
		S3Bucket:          getEnv("S3_BUCKET", ""),
		S3Endpoint:        getEnv("S3_ENDPOINT", ""), // Optional, but needed for Wasabi/MinIO
		MaxConcurrency:    getEnvInt("MAX_CONCURRENCY", 10),
		InternalSecret:    getEnv("INTERNAL_SECRET", "super-secret"),
		Environment:       getEnv("ENVIRONMENT", "dev"),
		Port:              getEnv("PORT", "8080"),
		WhisperModelPath:  getEnv("WHISPER_MODEL_PATH", "models/ggml-medium.bin"), // Updated default
		WhisperCliPath:    getEnv("WHISPER_CLI_PATH", ""),
		OutputDir:         getEnv("OUTPUT_DIR", "./transcriptions"),
		KimiWebhookURL:    getEnv("KIMI_WEBHOOK_URL", ""),
		UploadServiceURL:  getEnv("UPLOAD_SERVICE_URL", ""),
		SharedStoragePath: getEnv("SHARED_STORAGE_PATH", os.TempDir()),
		WhisperThreads:    getEnv("WHISPER_THREADS", "2"),
		WhisperLanguage:   getEnv("WHISPER_LANGUAGE", "auto"), // Default to auto-detect
		MaxVideoDuration:  getEnvDuration("MAX_VIDEO_DURATION", 2*time.Hour),
	}

	if cfg.S3Bucket == "" && cfg.Environment == "prod" {
		return nil, fmt.Errorf("S3_BUCKET is required in prod")
	}

	return cfg, nil
}

func getEnv(key, fallback string) string {
	if value, exists := os.LookupEnv(key); exists {
		return value
	}
	return fallback
}

func getEnvInt(key string, fallback int) int {
	if value, exists := os.LookupEnv(key); exists {
		if i, err := strconv.Atoi(value); err == nil {
			return i
		}
	}
	return fallback
}

func getEnvDuration(key string, fallback time.Duration) time.Duration {
	if value, exists := os.LookupEnv(key); exists {
		if d, err := time.ParseDuration(value); err == nil {
			return d
		}
	}
	return fallback
}
