package store

import (
	"context"
	"fmt"
	"time"

	"github.com/Starttoaster/video_to_text/internal/config"
	"github.com/redis/go-redis/v9"
)

type Store struct {
	Client *redis.Client
}

func New(cfg *config.Config) (*Store, error) {
	opt, err := redis.ParseURL(cfg.RedisURL)
	if err != nil {
		return nil, fmt.Errorf("failed to parse redis url: %w", err)
	}

	client := redis.NewClient(opt)

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err := client.Ping(ctx).Err(); err != nil {
		return nil, fmt.Errorf("failed to connect to redis: %w", err)
	}

	return &Store{Client: client}, nil
}

func (s *Store) Close() error {
	return s.Client.Close()
}

func NewWithClient(client *redis.Client) *Store {
	return &Store{Client: client}
}
