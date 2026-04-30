package handler

import (
	"log"
	"net/http"
	"strings"

	"upload-api/internal/middleware"
	"upload-api/internal/storage"
)

type DeleteHandler struct {
	storage storage.StorageService
}

func NewDeleteHandler(s storage.StorageService) *DeleteHandler {
	return &DeleteHandler{
		storage: s,
	}
}

func (h *DeleteHandler) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	requestID := middleware.GetCorrelationID(ctx)
	log.Printf("START Delete Request %s | RequestID: %s", r.URL.Path, requestID)

	// 1. Method Check
	if r.Method != http.MethodDelete {
		log.Printf("FAIL Method Not Allowed: %s | RequestID: %s", r.Method, requestID)
		http.Error(w, "Method not allowed", http.StatusMethodNotAllowed)
		return
	}

	// 2. Extract Key from Path
	// Assuming path is like /files/{key} where {key} can contain slashes (e.g. uploads/uuid.mp4)
	// OR query param? README said path param.
	// Standard mux in Go 1.22+ handles wildcards.
	// We'll use r.PathValue("key") if the route is defined as "/files/{key}"
	// OR manually parse if using older pattern.
	// Given go.mod says 1.23, we can use PathValue.

	// We use "key..." in the route to match multi-segment paths (e.g. uploads/file.mp4)
	key := r.PathValue("key")
	if key == "" {
		// Fallback for older mux or if not matched correctly
		// Strip prefix "/files/"
		prefix := "/files/"
		if strings.HasPrefix(r.URL.Path, prefix) {
			key = strings.TrimPrefix(r.URL.Path, prefix)
		}
	}

	if key == "" || strings.Contains(key, "..") { // Basic directory traversal prevention
		log.Printf("FAIL Invalid file key: %s | RequestID: %s", key, requestID)
		http.Error(w, "Invalid file key", http.StatusBadRequest)
		return
	}

	// 3. Delete from Storage
	log.Printf("INFO Attempting to delete %s from S3 | RequestID: %s", key, requestID)
	err := h.storage.Delete(ctx, key)
	if err != nil {
		// Log error
		log.Printf("FAIL DELETE ERROR: %s | RequestID: %s | Error: %v", key, requestID, err)
		http.Error(w, "Failed to delete file", http.StatusInternalServerError)
		return
	}

	// 4. Success Response
	log.Printf("SUCCESS DELETE COMPLETE: %s | RequestID: %s", key, requestID)
	w.WriteHeader(http.StatusNoContent)
}
