package main

import (
	"context"
	"encoding/json"
	"fmt"
	"syscall/js"

	"kimi-api/internal/ai"
	"kimi-api/internal/config"
)

// Payload defines the expected JSON structure from JavaScript
type Payload struct {
	Transcript     string `json:"transcript"`
	GhaymahAPIKey  string `json:"ghaymahApiKey,omitempty"`
	GhaymahBaseURL string `json:"ghaymahBaseUrl,omitempty"`
	GhaymahModel   string `json:"ghaymahModel,omitempty"`
}

// runKimiTask exposes our AI processing logic to JavaScript.
// It returns a JavaScript Promise.
func runKimiTask(this js.Value, args []js.Value) interface{} {
	handler := js.FuncOf(func(this js.Value, promiseArgs []js.Value) interface{} {
		resolve := promiseArgs[0]
		reject := promiseArgs[1]

		go func() {
			if len(args) == 0 {
				reject.Invoke("No JSON payload provided.")
				return
			}

			payloadStr := args[0].String()
			var payload Payload

			if err := json.Unmarshal([]byte(payloadStr), &payload); err != nil {
				reject.Invoke(fmt.Sprintf("Failed to parse JSON payload: %v", err))
				return
			}

			if payload.Transcript == "" {
				reject.Invoke("Transcript is required in the payload.")
				return
			}

			// Load default configuration (can pick up from env if defined before init)
			cfg := config.Load()

			// Override with any values passed explicitly from JavaScript
			if payload.GhaymahAPIKey != "" {
				cfg.GhaymahAPIKey = payload.GhaymahAPIKey
			}
			if payload.GhaymahBaseURL != "" {
				cfg.GhaymahBaseURL = payload.GhaymahBaseURL
			}
			if payload.GhaymahModel != "" {
				cfg.GhaymahModel = payload.GhaymahModel
			}

			// Initialize the isolated AI Client
			aiClient := ai.New(cfg)

			// Process the transcript using the existing logic
			result, err := aiClient.ProcessTranscript(context.Background(), payload.Transcript)
			if err != nil {
				reject.Invoke(fmt.Sprintf("AI processing failed: %v", err))
				return
			}

			// Resolve the Promise with the successful result
			resolve.Invoke(result)
		}()
		return nil
	})

	promiseConstructor := js.Global().Get("Promise")
	return promiseConstructor.New(handler)
}

func main() {
	// Create a channel to keep the Go process running indefinitely.
	// WebAssembly modules need to stay alive to export functions to JS.
	c := make(chan struct{}, 0)

	// Register our function in the global JavaScript scope (window in browser)
	js.Global().Set("runKimiTask", js.FuncOf(runKimiTask))

	fmt.Println("Kimi WebAssembly module initialized. Global function 'runKimiTask' is ready.")
	<-c
}
