package storage

import (
	"context"
	"fmt"
	"io"
	"log"
	"os"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/config"
	"github.com/aws/aws-sdk-go-v2/feature/s3/manager"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

type S3Storage struct {
	client   *s3.Client
	uploader *manager.Uploader
	bucket   string
}

// NewS3Storage initializes a new S3 storage client.
// It loads the default AWS config from environment variables.
func NewS3Storage(bucket string) (*S3Storage, error) {
	// Load AWS Config
	cfg, err := config.LoadDefaultConfig(context.TODO())
	if err != nil {
		return nil, fmt.Errorf("unable to load SDK config: %w", err)
	}

	// support for custom endpoints (e.g. Wasabi)
	endpoint := os.Getenv("AWS_ENDPOINT")
	var client *s3.Client
	if endpoint != "" {
		client = s3.NewFromConfig(cfg, func(o *s3.Options) {
			o.BaseEndpoint = aws.String(endpoint)
		})
	} else {
		client = s3.NewFromConfig(cfg)
	}

	// Create the Uploader with custom options
	uploader := manager.NewUploader(client, func(u *manager.Uploader) {
		// Set PartSize to 20MB to allow up to 200GB files (10,000 parts * 20MB).
		// Default is 5MB which limits files to ~50GB.
		u.PartSize = 20 * 1024 * 1024
		u.Concurrency = 5 // Upload 5 parts in parallel
	})

	return &S3Storage{
		client:   client,
		uploader: uploader,
		bucket:   bucket,
	}, nil
}

// Upload uploads a stream of data to S3 using the manager uploader.
func (s *S3Storage) Upload(ctx context.Context, key string, body io.Reader) (*UploadOutput, error) {
	log.Printf("INFO S3 Upload Starting | Key: %s", key)
	result, err := s.uploader.Upload(ctx, &s3.PutObjectInput{
		Bucket: &s.bucket,
		Key:    &key,
		Body:   body,
	})
	if err != nil {
		log.Printf("FAIL S3 Upload Error | Key: %s | Error: %v", key, err)
		return nil, fmt.Errorf("failed to upload file: %w", err)
	}
	log.Printf("SUCCESS S3 Upload Complete | Key: %s", key)

	return &UploadOutput{
		Location:  result.Location,
		VersionID: result.VersionID,
		ETag:      result.ETag,
	}, nil
}

// Delete removes an object from S3.
func (s *S3Storage) Delete(ctx context.Context, key string) error {
	log.Printf("INFO S3 Delete Starting | Key: %s", key)
	_, err := s.client.DeleteObject(ctx, &s3.DeleteObjectInput{
		Bucket: &s.bucket,
		Key:    &key,
	})
	if err != nil {
		log.Printf("FAIL S3 Delete Error | Key: %s | Error: %v", key, err)
		return fmt.Errorf("failed to delete file from s3: %w", err)
	}
	log.Printf("SUCCESS S3 Delete Complete | Key: %s", key)
	return nil
}
