package main

import (
	"context"
	"fmt"
	"log"
	"os"
	"strings"

	"upload-api/internal/storage"

	"github.com/joho/godotenv" // Adjust import path based on module name
)

func main() {
	// Load .env
	if err := godotenv.Load(); err != nil {
		log.Println("No .env file found")
	}

	bucket := os.Getenv("AWS_BUCKET")
	if bucket == "" {
		log.Fatal("AWS_BUCKET env var not set")
	}

	fmt.Printf("Testing S3 connection to bucket: %s\n", bucket)

	// Initialize S3 Storage
	s3Store, err := storage.NewS3Storage(bucket)
	if err != nil {
		log.Fatalf("Failed to initialize S3 storage: %v", err)
	}

	// Create a test file
	key := "smoke-test.txt"
	content := "Hello, S3! This is a smoke test."
	body := strings.NewReader(content)

	fmt.Println("Attempting upload...")

	output, err := s3Store.Upload(context.Background(), key, body)
	if err != nil {
		log.Fatalf("Upload failed: %v", err)
	}

	fmt.Println("Upload successful!")
	fmt.Printf("Location: %s\n", output.Location)
	if output.ETag != nil {
		fmt.Printf("ETag: %s\n", *output.ETag)
	}

	fmt.Println("Smoke test passed. You can check your S3 bucket.")
}
