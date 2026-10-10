package main

import (
	"bufio"
	"context"
	"fmt"
	"io"
	"log"
	"os"
	"strings"

	"github.com/Starttoaster/video_to_text/internal/config"
	"github.com/Starttoaster/video_to_text/internal/storage"
)

func main() {
	// Load .env file manually
	loadEnv()

	// Load config to get credentials
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("Failed to load config: %v", err)
	}

	ctx := context.Background()

	// Initialize S3 client
	s3Client, err := storage.NewS3Client(ctx, cfg)
	if err != nil {
		log.Fatalf("Failed to create S3 client: %v", err)
	}

	key := "transcripts/01KH6TB6FDJVXA5HWHNAT65RFT.json"
	fmt.Printf("Fetching key: %s from bucket: %s\n", key, cfg.S3Bucket)

	// Fetch object
	body, err := s3Client.GetStream(ctx, key)
	if err != nil {
		log.Fatalf("Failed to get object: %v", err)
	}
	defer body.Close()

	// Print content
	content, err := io.ReadAll(body)
	if err != nil {
		log.Fatalf("Failed to read body: %v", err)
	}

	fmt.Println("--- DOWNLOADED CONTENT START ---")
	fmt.Println(string(content))
	fmt.Println("--- DOWNLOADED CONTENT END ---")
}

func loadEnv() {
	file, err := os.Open(".env")
	if err != nil {
		fmt.Println("Warning: .env file not found")
		return
	}
	defer file.Close()

	scanner := bufio.NewScanner(file)
	for scanner.Scan() {
		line := scanner.Text()
		parts := strings.SplitN(line, "=", 2)
		if len(parts) == 2 {
			key := strings.TrimSpace(parts[0])
			value := strings.TrimSpace(parts[1])
			if os.Getenv(key) == "" {
				os.Setenv(key, value)
			}
		}
	}
}
