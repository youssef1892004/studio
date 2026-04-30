# Video Upload API - Integration Guide

This document provides detailed instructions on how to integrate with the Video Upload API.

## Base URL
The API runs on the port specified by the `PORT` environment variable (e.g., `https://upload-api-b579fab1d65a.hosted.ghaymah.systems`).

## Endpoints

### 1. Health Check
Checks if the API is running successfully.

*   **URL:** `/health`
*   **Method:** `GET`

**Response (200 OK):**
```text
OK
```

---

### 2. Upload Video
Uploads a video file directly to S3 storage and triggers the transcription service. 
The API streams the upload directly to S3 and has a global maximum upload size of **5GB**.

*   **URL:** `/upload`
*   **Method:** `POST`
*   **Content-Type:** `multipart/form-data`
*   **Headers:** None required.

**Form Data Parameters:**
*   `file` (Required): The video file to be uploaded. **Only MP4 (`video/mp4`) and MOV (`video/quicktime`) formats are supported.**

**Example Request (cURL):**
```bash
curl -X POST https://upload-api-b579fab1d65a.hosted.ghaymah.systems/upload \
  -F "file=@/path/to/your/video.mp4"
```

**Response (201 Created):**
```json
{
  "id": "uploads/123e4567-e89b-12d3-a456-426614174000.mp4",
  "url": "https://your-s3-bucket.s3.region.amazonaws.com/uploads/123e4567-e89b...mp4",
  "size": 10485760,
  "duration": "1.2s"
}
```

*Note: The upload is fully synchronized with the transcription service. If the transcription service fails to process the request, the API will return a 500 status code.*

**Error Responses:**
*   `400 Bad Request`: When there is no file in the request, or when the `multipart/form-data` format is invalid.
*   `405 Method Not Allowed`: If the HTTP method used is not POST.
*   `415 Unsupported Media Type`: If the uploaded file is not an MP4 or MOV.
*   `500 Internal Server Error`: If the S3 upload fails or if the Transcription service fails to ingest the file.


