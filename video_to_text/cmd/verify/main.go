package main

import (
	"context"
	"fmt"
	"os"

	"github.com/Starttoaster/video_to_text/internal/config"
	"github.com/Starttoaster/video_to_text/internal/store"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		panic(err)
	}

	s, err := store.New(cfg)
	if err != nil {
		panic(err)
	}
	defer s.Close()

	ctx := context.Background()

	// 1. Check Queue
	// We expect at least one job in the queue
	jobs, err := s.Client.LRange(ctx, store.QueueSplitter, 0, -1).Result()
	if err != nil {
		panic(err)
	}
	if len(jobs) == 0 {
		fmt.Println("FAIL: Queue is empty")
		os.Exit(1)
	}
	jobID := jobs[0]
	fmt.Printf("PASS: Found job in queue: %s\n", jobID)

	// 2. Check Job Manifest
	jobKey := store.JobKeyPrefix + jobID
	status, err := s.Client.HGet(ctx, jobKey, "status").Result()
	if err != nil {
		panic(err)
	}
	if status != "QUEUED" {
		fmt.Printf("FAIL: Job status is %s, expected QUEUED\n", status)
		os.Exit(1)
	}
	fmt.Println("PASS: Job manifest exists and status is QUEUED")

	// 3. Check TTL
	ttl, err := s.Client.TTL(ctx, jobKey).Result()
	if err != nil {
		panic(err)
	}
	if ttl <= 0 {
		fmt.Printf("FAIL: Job TTL is not set correctly: %v\n", ttl)
		os.Exit(1)
	}
	fmt.Printf("PASS: Job TTL is set: %v\n", ttl)

	// 4. Check S3 Key
	s3Key, err := s.Client.HGet(ctx, jobKey, "s3_key").Result()
	if err != nil {
		panic(err)
	}
	fmt.Printf("PASS: S3 Key is %s\n", s3Key)
}
