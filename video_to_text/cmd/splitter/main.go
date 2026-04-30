package main

import (
	"context"
	"os"
	"os/signal"
	"syscall"

	"github.com/Starttoaster/video_to_text/internal/config"
	"github.com/Starttoaster/video_to_text/internal/logger"
	"github.com/Starttoaster/video_to_text/internal/storage"
	"github.com/Starttoaster/video_to_text/internal/store"
	"github.com/Starttoaster/video_to_text/internal/worker"
	"go.uber.org/zap"
)

func main() {
	// 1. Load Config
	cfg, err := config.Load()
	if err != nil {
		panic("failed to load config: " + err.Error())
	}

	// 2. Init Logger
	if err := logger.Init(cfg.Environment); err != nil {
		panic("failed to init logger: " + err.Error())
	}
	defer logger.Log.Sync()

	logger.Log.Info("Starting Splitter Worker", zap.String("env", cfg.Environment))

	// 3. Connect to Redis
	redisStore, err := store.New(cfg)
	if err != nil {
		logger.Log.Fatal("Failed to connect to Redis", zap.Error(err))
	}
	defer redisStore.Close()

	// 4. Init S3 Client
	ctx := context.Background()
	s3Client, err := storage.NewS3Client(ctx, cfg)
	if err != nil {
		logger.Log.Fatal("Failed to init S3 client", zap.Error(err))
	}

	// 5. Start Worker
	splitter := worker.NewSplitter(cfg, redisStore, s3Client)

	// Graceful Shutdown
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	go splitter.Start(ctx)

	// Wait for interrupt
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop

	logger.Log.Info("Shutting down worker...")
	cancel() // Signal worker to stop
	// Wait a bit? worker.Start returns on ctx.Done, but strictly we might want to waitgroup.
	// For now, this is okay.
}
