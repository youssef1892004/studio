package middleware

import (
	"log"
	"net/http"
	"sync"
	"time"
)

// SimpleRateLimiter implements a basic token bucket limiter
type SimpleRateLimiter struct {
	visitors map[string]*visitor
	mu       sync.Mutex
	rate     time.Duration // how often a token is added
	burst    int
}

type visitor struct {
	tokens     float64
	lastUpdate time.Time
}

func NewSimpleRateLimiter(rps int, burst int) *SimpleRateLimiter {
	l := &SimpleRateLimiter{
		visitors: make(map[string]*visitor),
		rate:     time.Second / time.Duration(rps),
		burst:    burst,
	}

	// Cleanup background routine
	go func() {
		for {
			time.Sleep(1 * time.Minute)
			l.mu.Lock()
			for ip, v := range l.visitors {
				if time.Since(v.lastUpdate) > 3*time.Minute {
					delete(l.visitors, ip)
				}
			}
			l.mu.Unlock()
		}
	}()

	return l
}

func (l *SimpleRateLimiter) allow(ip string) bool {
	l.mu.Lock()
	defer l.mu.Unlock()

	v, exists := l.visitors[ip]
	if !exists {
		v = &visitor{
			tokens:     float64(l.burst),
			lastUpdate: time.Now(),
		}
		l.visitors[ip] = v
	}

	now := time.Now()
	elapsed := now.Sub(v.lastUpdate)
	v.lastUpdate = now

	// Add tokens based on elapsed time
	added := float64(elapsed) / float64(l.rate)
	v.tokens += added
	if v.tokens > float64(l.burst) {
		v.tokens = float64(l.burst)
	}

	if v.tokens >= 1 {
		v.tokens--
		return true
	}

	return false
}

func RateLimitMiddleware(limiter *SimpleRateLimiter) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ip := r.RemoteAddr
			if !limiter.allow(ip) {
				log.Printf("FAIL Rate Limit Exceeded | IP: %s", ip)
				http.Error(w, "Too Many Requests", http.StatusTooManyRequests)
				return
			}
			next.ServeHTTP(w, r)
		})
	}
}
