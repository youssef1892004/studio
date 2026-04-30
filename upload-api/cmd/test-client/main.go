package main

import (
	"fmt"
	"io"
	"log"
	"mime/multipart"
	"net/http"
	"os"
	"path/filepath"
)

func main() {
	url := "http://localhost:8080/upload"
	filePath := "fake-video.mp4"

	// Create a dummy large file if it doesn't exist
	if _, err := os.Stat(filePath); os.IsNotExist(err) {
		fmt.Println("Creating dummy test file...")
		f, err := os.Create(filePath)
		if err != nil {
			log.Fatal(err)
		}
		// Write 1KB of data (Tiny) but with valid MP4 header
		// Common MP4 signature: ... ftyp mp42 ...
		// 00 00 00 18 66 74 79 70 6D 70 34 32 ...
		header := []byte{
			0x00, 0x00, 0x00, 0x18, // Length
			0x66, 0x74, 0x79, 0x70, // ftyp
			0x6D, 0x70, 0x34, 0x32, // mp42
			0x00, 0x00, 0x00, 0x00, // min ver
		}
		f.Write(header)

		// Fill the rest with junk
		junk := make([]byte, 1024-len(header))
		f.Write(junk)
		f.Close()
	}

	fmt.Printf("Uploading %s to %s...\n", filePath, url)

	// Open the file
	file, err := os.Open(filePath)
	if err != nil {
		log.Fatal(err)
	}
	defer file.Close()

	// Create a pipe to stream data without loading into memory
	bodyReader, bodyWriter := io.Pipe()
	multipartWriter := multipart.NewWriter(bodyWriter)

	// Run the writer in a goroutine
	go func() {
		defer bodyWriter.Close()
		defer multipartWriter.Close()

		part, err := multipartWriter.CreateFormFile("file", filepath.Base(filePath))
		if err != nil {
			log.Printf("Error creating form file: %v", err)
			return
		}
		if _, err := io.Copy(part, file); err != nil {
			log.Printf("Error copying file: %v", err)
			return
		}
	}()

	// Create Request
	req, err := http.NewRequest("POST", url, bodyReader)
	if err != nil {
		log.Fatal(err)
	}
	req.Header.Set("Content-Type", multipartWriter.FormDataContentType())
	req.Header.Set("X-Internal-Secret", "super-secret-key")

	// Send Request
	client := &http.Client{}
	resp, err := client.Do(req)
	if err != nil {
		log.Fatal(err)
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(resp.Body)
	fmt.Printf("Status: %s\n", resp.Status)
	fmt.Printf("Body: %s\n", string(body))
}
