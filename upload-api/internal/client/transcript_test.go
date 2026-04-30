package client

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestHTTPTranscriptClient_TriggerIngest_Retry(t *testing.T) {
	attempts := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		attempts++
		if attempts < 3 {
			w.WriteHeader(http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusOK)
	}))
	defer server.Close()

	client := NewHTTPTranscriptClient(server.URL, "test-secret")
	// mock shorter timeout/sleep? cant easily mock sleep in this simple client without interface injection
	// but the backoff is small enough (500ms + 1s = 1.5s) for a test, albeit slightly slow.

	err := client.TriggerIngest(context.Background(), IngestRequest{ID: "test-id", URL: "http://s3/test-key.mp4", Size: 1024, Duration: "10s"})
	if err != nil {
		t.Fatalf("Expected success after retries, got error: %v", err)
	}

	if attempts != 3 {
		t.Errorf("Expected 3 attempts, got %d", attempts)
	}
}

func TestHTTPTranscriptClient_TriggerIngest_Fail(t *testing.T) {
	attempts := 0
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		attempts++
		w.WriteHeader(http.StatusInternalServerError)
	}))
	defer server.Close()

	client := NewHTTPTranscriptClient(server.URL, "test-secret")

	err := client.TriggerIngest(context.Background(), IngestRequest{ID: "test-id", URL: "http://s3/test-key.mp4", Size: 1024, Duration: "10s"})
	if err == nil {
		t.Error("Expected error after max retries, got nil")
	}

	if attempts != 3 { // Max retries loop runs 3 times
		t.Errorf("Expected 3 attempts, got %d", attempts)
	}
}

func TestHTTPTranscriptClient_TriggerIngest_Accepted(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusAccepted)
	}))
	defer server.Close()

	client := NewHTTPTranscriptClient(server.URL, "test-secret")

	err := client.TriggerIngest(context.Background(), IngestRequest{ID: "test-id", URL: "http://s3/test-key.mp4", Size: 1024, Duration: "10s"})
	if err != nil {
		t.Fatalf("Expected success for 202 Accepted, got error: %v", err)
	}
}
