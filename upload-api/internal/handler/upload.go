package handler

import (
	"bytes"
	"fmt"
	//"context" // Removed as we use r.Context()
	"encoding/json"
	"io"
	"log"
	"net/http"
	"time"

	"upload-api/internal/client"
	"upload-api/internal/middleware"
	"upload-api/internal/storage"

	"github.com/google/uuid"
)

type UploadHandler struct {
	storage          storage.StorageService
	transcriptClient client.TranscriptClient
}

func NewUploadHandler(s storage.StorageService, t client.TranscriptClient) *UploadHandler {
	return &UploadHandler{
		storage:          s,
		transcriptClient: t,
	}
}

const MaxUploadSize = 5 * 1024 * 1024 * 1024 // 5GB

// 1. Define the Counter (Simple & Powerful)
type SizeReader struct {
	Reader io.Reader
	Size   int64
}

func (r *SizeReader) Read(p []byte) (int, error) {
	n, err := r.Reader.Read(p)
	r.Size += int64(n)
	return n, err
}

// 2. Define the Response
type UploadResponse struct {
	ID       string `json:"id"`
	URL      string `json:"url"`
	Size     int64  `json:"size"`
	Duration string `json:"duration"` // Human readable (e.g., "1.2s")
}

func (h *UploadHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	// Start timer
	startTime := time.Now()

	requestID := middleware.GetCorrelationID(r.Context())
	log.Printf("START Upload Request | RequestID: %s", requestID)

	defer func() {
		if rec := recover(); rec != nil {
			log.Printf("FAIL PANIC in ServeHTTP: %v | RequestID: %s", rec, requestID)
			http.Error(w, "Internal Server Error", http.StatusInternalServerError)
		}
	}()

	// 1. Method Check
	if r.Method != http.MethodPost {
		log.Printf("FAIL Method Not Allowed: %s | RequestID: %s", r.Method, requestID)
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// 2. Enforce Global Size Limit
	// This kills the connection if they send > 5GB
	r.Body = http.MaxBytesReader(w, r.Body, MaxUploadSize)

	// 3. Get Multipart Reader (Streaming)
	// This does NOT parse the whole body. It just sets up the boundary reader.
	reader, err := r.MultipartReader()
	if err != nil {
		log.Printf("FAIL Invalid multipart request: %v | RequestID: %s", err, requestID)
		http.Error(w, "Invalid multipart request", http.StatusBadRequest)
		return
	}

	// 4. Iterate through the parts
	for {
		part, err := reader.NextPart()
		if err == io.EOF {
			break // End of multipart data
		}
		if err != nil {
			log.Printf("FAIL Error reading stream: %v | RequestID: %s", err, requestID)
			http.Error(w, "Error reading stream", http.StatusInternalServerError)
			return
		}

		// 5. Find the 'file' field
		if part.FormName() == "file" {
			// A. Sniff the File Type (Magic Numbers)
			buff := make([]byte, 512)
			n, err := io.ReadFull(part, buff)
			// Handle EOF/UnexpectedEOF gracefully for small files
			if err != nil && err != io.EOF && err != io.ErrUnexpectedEOF {
				log.Printf("FAIL Error reading file header: %v | RequestID: %s", err, requestID)
				http.Error(w, "Failed to read file header", http.StatusInternalServerError)
				return
			}

			// Trim buffer to actual bytes read
			buff = buff[:n]

			// Detect MIME type via magic numbers
			contentType := http.DetectContentType(buff)
			log.Printf("INFO Detected Content-Type: %s | RequestID: %s", contentType, requestID)

			// Strict Allow-list
			// Only allow video/mp4 and video/quicktime (Mov)
			if contentType != "video/mp4" && contentType != "video/quicktime" {
				log.Printf("FAIL Rejected Content-Type: %s | RequestID: %s", contentType, requestID)
				http.Error(w, "Invalid file type. Only MP4/MOV allowed.", http.StatusUnsupportedMediaType)
				return
			}

			// B. The "Stitch" - Repair the stream
			// Combine the sniffed header + the rest of the stream
			streamToUpload := io.MultiReader(bytes.NewReader(buff), part)

			// Wrap it to count bytes as they flow to S3
			countingStream := &SizeReader{Reader: streamToUpload}

			// Generate a clean filename
			fileKey := fmt.Sprintf("uploads/%s.mp4", uuid.New().String())

			// C. THE PIPE: Stream directly to S3
			// Use r.Context() to respect client cancellation (e.g., closing the tab)
			log.Printf("INFO Starting S3 upload for %s | RequestID: %s", fileKey, requestID)
			output, err := h.storage.Upload(r.Context(), fileKey, countingStream)
			if err != nil {
				// Log the error internally here
				log.Printf("FAIL Upload error: %v | RequestID: %s", err, requestID)
				http.Error(w, "Upload failed", http.StatusInternalServerError)
				return
			}
			log.Printf("SUCCESS S3 upload complete for %s | RequestID: %s", fileKey, requestID)

			// D. Trigger Transcript Ingestion (Blocking)
			// The upload is not considered "complete" for the client until the transcript service accepts it.
			ingestReq := client.IngestRequest{
				ID:       fileKey,
				URL:      fileKey, // Use S3 Key as requested
				Size:     countingStream.Size,
				Duration: "", // Duration is unknown at this stage
			}
			log.Printf("INFO Triggering Transcript API for %s | RequestID: %s", fileKey, requestID)
			if err := h.transcriptClient.TriggerIngest(r.Context(), ingestReq); err != nil {
				log.Printf("FAIL Transcript ingestion trigger failed: %v | RequestID: %s", err, requestID)
				// We return 500 here because the system failed to process the upload fully.
				// Although the file IS in S3, the user flow is broken.
				// In a more advanced system, we might return 202 Accepted and handle this asynchronously with retries,
				// but the requirement is to BLOCK and fail if this fails.
				http.Error(w, "Failed to trigger processing", http.StatusInternalServerError)
				return
			}
			log.Printf("SUCCESS Transcript API triggered for %s | RequestID: %s", fileKey, requestID)

			duration := time.Since(startTime)
			throughput := float64(countingStream.Size) / 1024 / 1024 / duration.Seconds()

			// 3. Log the "Golden Signals"
			// (In production, use structured logging like zap/zerolog)
			log.Printf("SUCCESS FULL UPLOAD CYCLE: %s | RequestID: %s | Size: %d bytes | Time: %v | Speed: %.2f MB/s",
				fileKey, requestID, countingStream.Size, duration, throughput)

			// 6. Success Response
			w.Header().Set("Content-Type", "application/json")
			w.WriteHeader(http.StatusCreated)
			json.NewEncoder(w).Encode(UploadResponse{
				ID:       fileKey,
				URL:      output.Location,
				Size:     countingStream.Size,
				Duration: duration.String(),
			})
			return
		}
	}

	log.Printf("FAIL No file found in request | RequestID: %s", requestID)
	http.Error(w, "No file found in request", http.StatusBadRequest)
}
