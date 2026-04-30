package storage

import (
	"context"
	"io"
)

type UploadOutput struct {
	Location  string
	VersionID *string
	ETag      *string
}

type StorageService interface {
	Upload(ctx context.Context, key string, body io.Reader) (*UploadOutput, error)
	Delete(ctx context.Context, key string) error
}
