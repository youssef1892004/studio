package main

import (
	"context"
	"errors"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/Starttoaster/video_to_text/internal/config"
	"github.com/Starttoaster/video_to_text/internal/gateway"
	"github.com/Starttoaster/video_to_text/internal/logger"
	"github.com/Starttoaster/video_to_text/internal/storage"
	"github.com/Starttoaster/video_to_text/internal/store"
	"github.com/prometheus/client_golang/prometheus/promhttp"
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

	logger.Log.Info("Starting Ingest Gateway", zap.String("env", cfg.Environment), zap.String("port", cfg.Port))

	// 3. Connect to Redis
	redisStore, err := store.New(cfg)
	if err != nil {
		logger.Log.Fatal("Failed to connect to Redis", zap.Error(err))
	}
	defer redisStore.Close()

	// 3. Start Watcher
	go gateway.StartJobTimeoutWatcher(redisStore)

	// 3.5. Init S3 Client
	s3Client, err := storage.NewS3Client(context.Background(), cfg)
	if err != nil {
		logger.Log.Fatal("Failed to initialize S3 client", zap.Error(err))
	}

	// 4. Setup Router
	mux := http.NewServeMux()
	mux.HandleFunc("/internal/ingest", gateway.AuthMiddleware(cfg, gateway.IngestHandler(redisStore)))
	mux.HandleFunc("/internal/status/", gateway.AuthMiddleware(cfg, gateway.StatusHandler(redisStore)))
	mux.HandleFunc("/internal/cancel/", gateway.AuthMiddleware(cfg, gateway.CancelHandler(redisStore)))
	mux.HandleFunc("/internal/result/", gateway.AuthMiddleware(cfg, gateway.ResultHandler(redisStore, s3Client)))
	mux.HandleFunc("/internal/health", gateway.HealthHandler(redisStore, cfg.MaxConcurrency))
	mux.HandleFunc("/internal/metrics", gateway.AuthMiddleware(cfg, gateway.MetricsHandler(redisStore, cfg.MaxConcurrency)))
	
	// Legacy Health check (keep for backwards compatibility if needed, but internal/health is better)
	mux.HandleFunc("/health", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.Write([]byte("OK"))
	})
	// Prometheus Metrics
	mux.Handle("/metrics", promhttp.Handler())

	server := &http.Server{
		Addr:    ":" + cfg.Port,
		Handler: mux,
	}

	// 5. Start Server with Graceful Shutdown
	go func() {
		if err := server.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			logger.Log.Fatal("Server failed", zap.Error(err))
		}
	}()

	logger.Log.Info("Server listening", zap.String("address", server.Addr))

	// Wait for interrupt
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	<-stop

	logger.Log.Info("Shutting down server...")

	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()

	if err := server.Shutdown(ctx); err != nil {
		logger.Log.Error("Server forced to shutdown", zap.Error(err))
	}

	logger.Log.Info("Server exited")
}
