package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"
	"upload-api/internal/client"
	"upload-api/internal/handler"
	"upload-api/internal/middleware"
	"upload-api/internal/storage"
)

func main() {
	// 1. Load Config (Strict Validation)
	cfg := LoadConfig()
	log.Printf("STARTUP: Initializing server in %s mode on port %s", cfg.Env, cfg.Port)

	// 2. Setup Services
	// S3 Storage
	log.Printf("STARTUP: Initializing S3 storage...")
	s3Store, err := storage.NewS3Storage(cfg.AWSBucket)
	if err != nil {
		log.Fatalf("FATAL: Failed to initialize S3 storage: %v", err)
	}
	log.Printf("STARTUP: S3 storage initialized successfully")

	// Transcript Client
	log.Printf("STARTUP: Initializing HTTP Transcript client...")
	transcriptClient := client.NewHTTPTranscriptClient(cfg.TranscriptAPIURL, cfg.InternalSecret)

	// Upload Handler
	uploadHandler := handler.NewUploadHandler(s3Store, transcriptClient)

	// 3. Setup Router
	mux := http.NewServeMux()
	mux.HandleFunc("GET /health", func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
		w.Write([]byte("OK"))
	})

	// 4. Setup Middleware
	// Rate Limiter: 10 req/sec burst 20 (example)
	rateLimiter := middleware.NewSimpleRateLimiter(10, 20)

	// Register Upload Handler with Security Middleware AND Rate Limiting
	// Chain: CorrelationID -> RateLimit -> RequireInternalSecret (not needed for public upload) -> Handler
	// Actually upload is public, so no RequireInternalSecret.
	// We want: CorrelationID -> RateLimit -> UploadHandler

	uploadChain := middleware.RateLimitMiddleware(rateLimiter)(uploadHandler)
	mux.Handle("POST /upload", uploadChain)

	// Delete Handler
	// Protected by Internal Secret
	deleteHandler := handler.NewDeleteHandler(s3Store)
	// We use Go 1.22+ wildcard routing
	// "DELETE /files/{key...}" allows matching "uploads/foo.mp4" where "..." matches the rest of the path including slashes.
	// However, standard library 1.22 routing {key} only matches a single segment if not followed by "...".
	// But our keys are "uploads/uuid.mp4" (segment/segment).
	// So we need {key...} to match "uploads/uuid.mp4".
	deleteChain := middleware.RequireInternalSecret(deleteHandler)
	mux.Handle("DELETE /files/{key...}", deleteChain)

	// Wrap the entire mux with CorrelationID so it applies to everything (including health check)
	finalHandler := middleware.CorrelationID(mux)

	// 3. Configure Server with specific timeouts
	srv := &http.Server{
		Addr:    ":" + cfg.Port,
		Handler: finalHandler, // Use the wrapped handler
		// ReadTimeout is 0 (infinite) to allow large file uploads
		ReadTimeout: 0,
		// ReadHeaderTimeout is CRITICAL to prevent Slowloris attacks
		ReadHeaderTimeout: 5 * time.Second,
		// WriteTimeout is 0 (infinite) to allow large file uploads
		WriteTimeout: 0,
		// IdleTimeout for keep-alive connections
		IdleTimeout: 120 * time.Second,
	}

	// 4. Graceful Shutdown Logic
	go func() {
		if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
			log.Fatalf("FATAL: Server error: %v", err)
		}
	}()
	log.Println("STARTUP: Server is ready and listening for requests")

	// Wait for interrupt signal
	quit := make(chan os.Signal, 1)
	signal.Notify(quit, os.Interrupt, syscall.SIGTERM)
	sig := <-quit // Block until signal received
	log.Printf("SHUTDOWN: Received signal: %v", sig)

	// Create a deadline to wait for current uploads to finish
	log.Printf("SHUTDOWN: Starting graceful shutdown, waiting up to %v for active uploads...", cfg.ShutdownTimeout)
	ctx, cancel := context.WithTimeout(context.Background(), cfg.ShutdownTimeout)
	defer cancel()

	if err := srv.Shutdown(ctx); err != nil {
		log.Fatalf("FATAL: Server forced to shutdown: %v", err)
	}

	log.Println("SHUTDOWN: Server exited successfully")
}
