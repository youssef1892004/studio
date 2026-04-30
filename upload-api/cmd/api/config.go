package main

import (
	"fmt"
	"os"
	"time"

	"github.com/joho/godotenv"
)

type Config struct {
	Port             string
	Env              string
	AWSRegion        string
	AWSBucket        string
	InternalSecret   string
	TranscriptAPIURL string
	ShutdownTimeout  time.Duration
}

func LoadConfig() *Config {
	// Attempt to load .env file, but don't crash if it's missing (might be in prod)
	_ = godotenv.Load()

	cfg := &Config{
		Port:           os.Getenv("PORT"),
		Env:            os.Getenv("ENV"),
		AWSRegion:      os.Getenv("AWS_REGION"),
		AWSBucket:      os.Getenv("AWS_BUCKET"),
		InternalSecret: os.Getenv("INTERNAL_API_SECRET"),
	}

	// Strict Validation
	missing := []string{}
	if cfg.Port == "" {
		missing = append(missing, "PORT")
	}
	if cfg.AWSRegion == "" {
		missing = append(missing, "AWS_REGION")
	}
	if cfg.AWSBucket == "" {
		missing = append(missing, "AWS_BUCKET")
	}

	if len(missing) > 0 {
		panic(fmt.Sprintf("CRITICAL ERROR: Missing required environment variables: %v", missing))
	}

	// Parse Shutdown Timeout
	shutdownStr := os.Getenv("SHUTDOWN_TIMEOUT")
	if shutdownStr == "" {
		cfg.ShutdownTimeout = 10 * time.Minute // Default safe value
	} else {
		d, err := time.ParseDuration(shutdownStr)
		if err != nil {
			fmt.Printf("WARNING: Invalid SHUTDOWN_TIMEOUT '%s', defaulting to 10m\n", shutdownStr)
			cfg.ShutdownTimeout = 10 * time.Minute
		} else {
			cfg.ShutdownTimeout = d
		}
	}

	// Load Transcript API URL
	cfg.TranscriptAPIURL = os.Getenv("TRANSCRIPT_API_URL")
	if cfg.TranscriptAPIURL == "" {
		// For now, we might want to warn or panic. Let's panic to ensure it's set as per plan.
		// However, for local dev without it, maybe we should just warn?
		// The plan said "Add validation (panic if missing)".
		panic("CRITICAL ERROR: Missing required environment variable: TRANSCRIPT_API_URL")
	}

	return cfg
}
