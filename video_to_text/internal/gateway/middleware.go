package gateway

import (
	"net/http"

	"github.com/Starttoaster/video_to_text/internal/config"
	"github.com/Starttoaster/video_to_text/internal/logger"
	"go.uber.org/zap"
)

func AuthMiddleware(cfg *config.Config, next http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		secret := r.Header.Get("X-Internal-Secret")
		if secret != cfg.InternalSecret {
			logger.Log.Warn("Unauthorized access attempt",
				zap.String("remote_addr", r.RemoteAddr),
				zap.String("path", r.URL.Path),
			)
			http.Error(w, "Unauthorized", http.StatusUnauthorized)
			return
		}
		next(w, r)
	}
}
