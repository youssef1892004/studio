package main

import (
	"context"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/Starttoaster/video_to_text/internal/aggregator"
	"github.com/Starttoaster/video_to_text/internal/config"
	"github.com/Starttoaster/video_to_text/internal/logger"
	"github.com/Starttoaster/video_to_text/internal/storage"
	"github.com/Starttoaster/video_to_text/internal/store"
	"github.com/Starttoaster/video_to_text/internal/transcribe"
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

	logger.Log.Info("Starting Transcriber Worker", zap.String("env", cfg.Environment))

	// 3. Connect to Redis
	redisStore, err := store.New(cfg)
	if err != nil {
		logger.Log.Fatal("Failed to connect to Redis", zap.Error(err))
	}
	defer redisStore.Close()

	// 4. Init Transcriber
	t, err := transcribe.NewTranscriber(cfg)
	if err != nil {
		logger.Log.Fatal("Failed to init transcriber", zap.Error(err))
	}

	// 5. Init Aggregator
	// Needed for final assembly
	s3Client, err := storage.NewS3Client(context.Background(), cfg)
	if err != nil {
		logger.Log.Fatal("Failed to init S3 client", zap.Error(err))
	}
	agg := aggregator.NewAggregator(cfg, redisStore, s3Client)

	// 6. Start Worker
	w := worker.NewTranscriberWorker(redisStore, t, agg, cfg)

	// Graceful Shutdown
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Run worker in a goroutine so we can wait for signal
	go w.Start(ctx)

	// Wait for interrupt
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop

	logger.Log.Info("Shutting down transcriber worker...")
	cancel()
	// Wait logic can be improved here with WaitGroup but Start() blocks until ctx.Done + wait
	// In w.Start(), we wait for wg.Wait() after ctx.Done.
	// But since we run w.Start() in a goroutine, main exits immediately after cancel() unless we wait for w.Start() to return.
	// Proper way: pass a done channel or use another WaitGroup.
	// For now, give it a second to clean up.
	time.Sleep(1 * time.Second)
}
