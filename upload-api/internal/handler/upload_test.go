package handler

import (
	"bytes"
	"context"
	"errors"
	"io"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"upload-api/internal/client"
	"upload-api/internal/storage"
)

type MockStorage struct {
	UploadFunc func(ctx context.Context, key string, body io.Reader) (*storage.UploadOutput, error)
	DeleteFunc func(ctx context.Context, key string) error
}

func (m *MockStorage) Upload(ctx context.Context, key string, body io.Reader) (*storage.UploadOutput, error) {
	if m.UploadFunc != nil {
		return m.UploadFunc(ctx, key, body)
	}
	return &storage.UploadOutput{
		Location: "http://s3.example.com/" + key,
	}, nil
}

func (m *MockStorage) Delete(ctx context.Context, key string) error {
	if m.DeleteFunc != nil {
		return m.DeleteFunc(ctx, key)
	}
	return nil
}

// MockTranscriptClient is a mock implementation of client.TranscriptClient
type MockTranscriptClient struct {
	TriggerIngestFunc func(ctx context.Context, req client.IngestRequest) error
}

func (m *MockTranscriptClient) TriggerIngest(ctx context.Context, req client.IngestRequest) error {
	if m.TriggerIngestFunc != nil {
		return m.TriggerIngestFunc(ctx, req)
	}
	return nil
}

func TestUploadHandler_ServeHTTP(t *testing.T) {
	tests := []struct {
		name                string
		method              string
		contentType         string
		fileContent         []byte
		fileName            string
		setupStorageMock    func(*MockStorage)
		setupTranscriptMock func(*MockTranscriptClient)
		expectedStatus      int
		expectedBody        string
	}{
		{
			name:        "Success - Valid MP4 Upload & Ingest",
			method:      http.MethodPost,
			contentType: "multipart/form-data",
			fileContent: createValidMP4Content(),
			fileName:    "video.mp4",
			setupStorageMock: func(m *MockStorage) {
				m.UploadFunc = func(ctx context.Context, key string, body io.Reader) (*storage.UploadOutput, error) {
					return &storage.UploadOutput{
						Location: "http://s3.fake/uploads/video.mp4",
					}, nil
				}
			},
			setupTranscriptMock: func(m *MockTranscriptClient) {
				m.TriggerIngestFunc = func(ctx context.Context, req client.IngestRequest) error {
					if !strings.Contains(req.ID, ".mp4") {
						t.Errorf("Expected req.ID to contain .mp4, got %s", req.ID)
					}
					if !strings.Contains(req.URL, ".mp4") {
						t.Errorf("Expected req.URL to contain .mp4 (S3 Key), got %s", req.URL)
					}
					// URL should NOT start with http
					if strings.HasPrefix(req.URL, "http") {
						t.Errorf("Expected req.URL to be S3 Key, got full URL: %s", req.URL)
					}
					return nil
				}
			},
			expectedStatus: http.StatusCreated,
			expectedBody:   `"url":"http://s3.fake/uploads/video.mp4"`,
		},
		{
			name:        "Failure - Transcript Ingest Fails",
			method:      http.MethodPost,
			contentType: "multipart/form-data",
			fileContent: createValidMP4Content(),
			fileName:    "video.mp4",
			setupStorageMock: func(m *MockStorage) {
				m.UploadFunc = func(ctx context.Context, key string, body io.Reader) (*storage.UploadOutput, error) {
					return &storage.UploadOutput{
						Location: "http://s3.fake/uploads/video.mp4",
					}, nil
				}
			},
			setupTranscriptMock: func(m *MockTranscriptClient) {
				m.TriggerIngestFunc = func(ctx context.Context, req client.IngestRequest) error {
					return errors.New("transcript api down")
				}
			},
			expectedStatus: http.StatusInternalServerError,
		},
		{
			name:           "Failure - Invalid Method",
			method:         http.MethodGet,
			expectedStatus: http.StatusMethodNotAllowed,
		},
		{
			name:           "Failure - Not Multipart",
			method:         http.MethodPost,
			contentType:    "application/json",
			expectedStatus: http.StatusBadRequest,
		},
		{
			name:                "Failure - Invalid File Type",
			method:              http.MethodPost,
			contentType:         "multipart/form-data",
			fileContent:         []byte("invalid content"),
			fileName:            "text.txt",
			setupStorageMock:    func(m *MockStorage) {},
			setupTranscriptMock: func(m *MockTranscriptClient) {},
			expectedStatus:      http.StatusUnsupportedMediaType,
		},
		{
			name:        "Failure - Upload Error",
			method:      http.MethodPost,
			contentType: "multipart/form-data",
			fileContent: createValidMP4Content(),
			fileName:    "video.mp4",
			setupStorageMock: func(m *MockStorage) {
				m.UploadFunc = func(ctx context.Context, key string, body io.Reader) (*storage.UploadOutput, error) {
					return nil, errors.New("s3 error")
				}
			},
			setupTranscriptMock: func(m *MockTranscriptClient) {},
			expectedStatus:      http.StatusInternalServerError,
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			mockStorage := &MockStorage{}
			if tt.setupStorageMock != nil {
				tt.setupStorageMock(mockStorage)
			}

			mockTranscript := &MockTranscriptClient{}
			if tt.setupTranscriptMock != nil {
				tt.setupTranscriptMock(mockTranscript)
			}

			h := NewUploadHandler(mockStorage, mockTranscript)

			var body bytes.Buffer
			var writer *multipart.Writer
			var req *http.Request

			if tt.contentType == "multipart/form-data" {
				writer = multipart.NewWriter(&body)
				part, err := writer.CreateFormFile("file", tt.fileName)
				if err != nil {
					t.Fatal(err)
				}
				part.Write(tt.fileContent)
				writer.Close()

				req = httptest.NewRequest(tt.method, "/upload", &body)
				req.Header.Set("Content-Type", writer.FormDataContentType())
			} else {
				req = httptest.NewRequest(tt.method, "/upload", nil)
			}

			rr := httptest.NewRecorder()
			h.ServeHTTP(rr, req)

			if rr.Code != tt.expectedStatus {
				t.Errorf("handler returned wrong status code: got %v want %v",
					rr.Code, tt.expectedStatus)
			}

			if tt.expectedBody != "" && !strings.Contains(rr.Body.String(), tt.expectedBody) {
				t.Errorf("handler returned unexpected body: got %v want substring %v",
					rr.Body.String(), tt.expectedBody)
			}
		})
	}
}

// createValidMP4Content creates a minimal MP4 header to pass magic number check
func createValidMP4Content() []byte {
	// Minimal ftyp box for mp4
	// Size: 00 00 00 18 (24 bytes)
	// Type: ftyp (66 74 79 70)
	// Major Brand: mp42 (6d 70 34 32)
	// Minor Version: 00 00 00 00
	// Compatible Brands: mp42 mp41 (6d 70 34 32 6d 70 34 31)
	return []byte{
		0x00, 0x00, 0x00, 0x18,
		0x66, 0x74, 0x79, 0x70,
		0x6D, 0x70, 0x34, 0x32,
		0x00, 0x00, 0x00, 0x00,
		0x6D, 0x70, 0x34, 0x32,
		0x6D, 0x70, 0x34, 0x31,
	}
}
