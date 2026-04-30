package middleware

import (
	"net/http"
	"os"
)

// RequireInternalSecret ensures that the request contains the correct internal secret header.
func RequireInternalSecret(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		// Retrieve secret from env
		internalSecret := os.Getenv("INTERNAL_API_SECRET")
		if internalSecret == "" {
			// If no secret is set, we might want to fail open for dev, or log a warning.
			// For this implementation, we'll log and allow, but in prod you probably want to block.
			// However, to be secure by default, let's block if it's missing to force config.
			http.Error(w, "Server misconfigured: missing internal secret", http.StatusInternalServerError)
			return
		}

		// Check the header
		token := r.Header.Get("X-Internal-Secret")

		// Simple string compare for internal secret
		if token != internalSecret {
			http.Error(w, "Unauthorized", http.StatusUnauthorized)
			return
		}

		next.ServeHTTP(w, r)
	})
}
