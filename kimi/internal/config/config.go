package config

import (
	"os"
	"strconv"
)

type Config struct {
	RedisURL          string
	AWSRegion         string
	AWSEndpoint       string
	AWSBucket         string
	AWSAccessKey      string
	AWSSecretKey      string
	GhaymahAPIKey     string
	GhaymahBaseURL    string
	GhaymahModel      string
	Port              string
	WorkerConcurrency int
	DebugMode         bool
}

func Load() *Config {
	return &Config{
		RedisURL:          getEnv("REDIS_URL", "localhost:6379"),
		AWSRegion:         getEnv("AWS_REGION", "us-east-1"),
		AWSEndpoint:       getEnv("AWS_ENDPOINT", ""),
		AWSBucket:         getEnv("AWS_BUCKET", ""),
		AWSAccessKey:      getEnv("AWS_ACCESS_KEY", ""),
		AWSSecretKey:      getEnv("AWS_SECRET_KEY", ""),
		GhaymahAPIKey:     getEnv("GHAYMAH_API_KEY", ""),
		GhaymahBaseURL:    getEnv("GHAYMAH_BASE_URL", "https://genai.ghaymah.systems"),
		GhaymahModel:      getEnv("GHAYMAH_MODEL", "Kimi-K2-Instruct"),
		Port:              getEnv("PORT", "8080"),
		WorkerConcurrency: getEnvInt("WORKER_CONCURRENCY", 3),
		DebugMode:         getEnvBool("DEBUG_MODE", false),
	}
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

func getEnvBool(key string, fallback bool) bool {
	if value, exists := os.LookupEnv(key); exists {
		if b, err := strconv.ParseBool(value); err == nil {
			return b
		}
	}
	return fallback
}
