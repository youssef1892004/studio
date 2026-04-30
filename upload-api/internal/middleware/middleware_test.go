package middleware

import (
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestCorrelationID(t *testing.T) {
	handler := CorrelationID(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		id := GetCorrelationID(r.Context())
		if id == "" {
			t.Error("Correlation ID not found in context")
		}
	}))

	req := httptest.NewRequest("GET", "/", nil)
	rr := httptest.NewRecorder()

	handler.ServeHTTP(rr, req)

	if rr.Header().Get("X-Request-ID") == "" {
		t.Error("Correlation ID missing from response headers")
	}
}

func TestSimpleRateLimiter(t *testing.T) {
	// 1 request per second, burst 1
	// This is much more stable for testing than high rates
	limiter := NewSimpleRateLimiter(1, 1)
	handler := RateLimitMiddleware(limiter)(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusOK)
	}))

	// Helper to make requests
	makeReq := func() int {
		req := httptest.NewRequest("GET", "/", nil)
		req.RemoteAddr = "192.168.1.1:1234"
		rr := httptest.NewRecorder()
		handler.ServeHTTP(rr, req)
		return rr.Code
	}

	// 1st should succeed (burst 1)
	if code := makeReq(); code != http.StatusOK {
		t.Errorf("Request 1 failed with code %d, expected 200", code)
	}

	// 2nd should fail (burst exhausted)
	if code := makeReq(); code != http.StatusTooManyRequests {
		t.Errorf("Request 2 succeeded with code %d, expected 429", code)
	}

	// Wait for 1 token refill (1 sec) + buffer
	time.Sleep(1100 * time.Millisecond)

	// 3rd should succeed
	if code := makeReq(); code != http.StatusOK {
		t.Errorf("Request 3 failed with code %d, expected 200 after wait", code)
	}
}
