package store

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"kimi-api/internal/models"

	"github.com/redis/go-redis/v9"
)

type Store struct {
	client *redis.Client
}

func New(redisURL string) (*Store, error) {
	var opts *redis.Options
	var err error

	if strings.HasPrefix(redisURL, "redis://") || strings.HasPrefix(redisURL, "rediss://") {
		opts, err = redis.ParseURL(redisURL)
		if err != nil {
			return nil, fmt.Errorf("failed to parse redis url: %w", err)
		}
	} else {
		opts = &redis.Options{
			Addr: redisURL,
		}
	}

	client := redis.NewClient(opts)
	// Ping to verify connection
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	if err := client.Ping(ctx).Err(); err != nil {
		return nil, fmt.Errorf("failed to connect to redis: %w", err)
	}

	return &Store{client: client}, nil
}

func (s *Store) Close() error {
	return s.client.Close()
}

// CreateJob saves the job to Redis and pushes it to the queue
func (s *Store) CreateJob(ctx context.Context, job *models.Job) error {
	// 1. Save Job Data
	jobKey := fmt.Sprintf("job:%s", job.JobID)
	data, err := json.Marshal(job)
	if err != nil {
		return fmt.Errorf("failed to marshal job: %w", err)
	}

	pipe := s.client.Pipeline()
	pipe.Set(ctx, jobKey, data, 24*time.Hour) // Expire job after 24h
	pipe.RPush(ctx, "queue:kimi", job.JobID)

	_, err = pipe.Exec(ctx)
	if err != nil {
		return fmt.Errorf("failed to save job and enqueue: %w", err)
	}

	return nil
}

// GetJob retrieves a job by ID
func (s *Store) GetJob(ctx context.Context, jobID string) (*models.Job, error) {
	jobKey := fmt.Sprintf("job:%s", jobID)
	val, err := s.client.Get(ctx, jobKey).Result()
	if err != nil {
		if errors.Is(err, redis.Nil) {
			return nil, fmt.Errorf("job not found: %s", jobID)
		}
		return nil, fmt.Errorf("failed to get job: %w", err)
	}

	var job models.Job
	if err := json.Unmarshal([]byte(val), &job); err != nil {
		return nil, fmt.Errorf("failed to unmarshal job: %w", err)
	}

	return &job, nil
}

// UpdateJob updates the job status and details
func (s *Store) UpdateJob(ctx context.Context, job *models.Job) error {
	jobKey := fmt.Sprintf("job:%s", job.JobID)
	data, err := json.Marshal(job)
	if err != nil {
		return fmt.Errorf("failed to marshal job: %w", err)
	}

	if err := s.client.Set(ctx, jobKey, data, 24*time.Hour).Err(); err != nil {
		return fmt.Errorf("failed to update job: %w", err)
	}
	return nil
}

// DequeueJob blocks until a job is available and returns the job ID
func (s *Store) DequeueJob(ctx context.Context) (string, error) {
	for {
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		default:
			// BLPop with a 1-second timeout to allow frequent context checks
			result, err := s.client.BLPop(ctx, 1*time.Second, "queue:kimi").Result()
			if err != nil {
				if errors.Is(err, redis.Nil) {
					// Timeout reached, no job, continue loop to check context
					continue
				}
				if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
					return "", err
				}
				return "", fmt.Errorf("failed to dequeue job: %w", err)
			}

			if len(result) < 2 {
				continue
			}

			return result[1], nil
		}
	}
}
