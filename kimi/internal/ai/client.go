package ai

import (
	"context"
	"fmt"
	"kimi-api/internal/config"

	"github.com/sashabaranov/go-openai"
)

type Client struct {
	api   *openai.Client
	model string
}

func New(cfg *config.Config) *Client {
	clientConfig := openai.DefaultConfig(cfg.GhaymahAPIKey)
	clientConfig.BaseURL = cfg.GhaymahBaseURL

	return &Client{
		api:   openai.NewClientWithConfig(clientConfig),
		model: cfg.GhaymahModel,
	}
}

func (c *Client) ProcessTranscript(ctx context.Context, transcript string) (string, error) {
	resp, err := c.api.CreateChatCompletion(
		ctx,
		openai.ChatCompletionRequest{
			Model: c.model,
			Messages: []openai.ChatCompletionMessage{
				{
					Role:    openai.ChatMessageRoleSystem,
					Content: "You are a helpful assistant that analyzes video transcripts.",
				},
				{
					Role:    openai.ChatMessageRoleUser,
					Content: transcript,
				},
			},
		},
	)

	if err != nil {
		return "", fmt.Errorf("failed to create chat completion: %w", err)
	}

	if len(resp.Choices) == 0 {
		return "", fmt.Errorf("no choices returned from AI")
	}

	return resp.Choices[0].Message.Content, nil
}
