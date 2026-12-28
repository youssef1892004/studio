param (
    [string]$Tag = "v190",
    [switch]$RebuildWasm
)

# 1. Load environment variables from .env.local if present
if (Test-Path ".env.local") {
    Get-Content ".env.local" | ForEach-Object {
        $line = $_.Trim()
        if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
            $parts = $line.Split("=", 2)
            $name = $parts[0].Trim()
            $val = $parts[1].Trim()
            if (-not [System.Environment]::GetEnvironmentVariable($name)) {
                [System.Environment]::SetEnvironmentVariable($name, $val)
            }
            
        }
    }
}

# 2. Defaults from production configuration
$HASURA_URL = if ($env:NEXT_PUBLIC_HASURA_GRAPHQL_URL) { $env:NEXT_PUBLIC_HASURA_GRAPHQL_URL } else { "https://graphql-333f98f9a304.hosted.ghaymah.systems/v1/graphql" }
$BASE_URL = if ($env:NEXT_PUBLIC_BASE_URL) { $env:NEXT_PUBLIC_BASE_URL } else { "https://studio.muejam.com" }
$POSTHOG_KEY = if ($env:NEXT_PUBLIC_POSTHOG_KEY) { $env:NEXT_PUBLIC_POSTHOG_KEY } else { "phc_x5UQbsjW3mS6f72tk4xMrU4rZbBcBA9SqAbnjsicKzX5" }
$POSTHOG_HOST = if ($env:NEXT_PUBLIC_POSTHOG_HOST) { $env:NEXT_PUBLIC_POSTHOG_HOST } else { "https://api.muejam.com" }
$IS_FREE = if ($env:NEXT_PUBLIC_WEBSITE_IS_FREE) { $env:NEXT_PUBLIC_WEBSITE_IS_FREE } else { "true" }
$S3_BUCKET = if ($env:NEXT_PUBLIC_AWS_S3_BUCKET_NAME) { $env:NEXT_PUBLIC_AWS_S3_BUCKET_NAME } else { "voicestudio" }
$S3_REGION = if ($env:NEXT_PUBLIC_AWS_REGION) { $env:NEXT_PUBLIC_AWS_REGION } else { "eu-south-1" }
$S3_ENDPOINT = if ($env:NEXT_PUBLIC_AWS_S3_ENDPOINT) { $env:NEXT_PUBLIC_AWS_S3_ENDPOINT } else { "https://s3.eu-south-1.wasabisys.com" }

$WASM_SOURCE = if (-not $RebuildWasm -and (Test-Path "public/wasm/media_engine_bg.wasm")) { "prebuilt" } else { "compile" }

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host " Building Docker image: youssefessa2004/studo:$Tag" -ForegroundColor Cyan
Write-Host " Also tagging as: youssefessa2004/studo:latest" -ForegroundColor Cyan
Write-Host " WASM Mode: $WASM_SOURCE" -ForegroundColor Gray
Write-Host " Hasura Endpoint: $HASURA_URL" -ForegroundColor Gray
Write-Host " Wasabi S3: $S3_ENDPOINT ($S3_BUCKET)" -ForegroundColor Gray
Write-Host "==========================================================" -ForegroundColor Cyan

docker build `
    --build-arg WASM_SOURCE="$WASM_SOURCE" `
    --build-arg NEXT_PUBLIC_HASURA_GRAPHQL_URL="$HASURA_URL" `
    --build-arg NEXT_PUBLIC_BASE_URL="$BASE_URL" `
    --build-arg NEXT_PUBLIC_POSTHOG_KEY="$POSTHOG_KEY" `
    --build-arg NEXT_PUBLIC_POSTHOG_HOST="$POSTHOG_HOST" `
    --build-arg NEXT_PUBLIC_WEBSITE_IS_FREE="$IS_FREE" `
    --build-arg NEXT_PUBLIC_AWS_S3_BUCKET_NAME="$S3_BUCKET" `
    --build-arg NEXT_PUBLIC_AWS_REGION="$S3_REGION" `
    --build-arg NEXT_PUBLIC_AWS_S3_ENDPOINT="$S3_ENDPOINT" `
    -t youssefessa2004/studo:$Tag `
    -t youssefessa2004/studo:latest .

if ($LASTEXITCODE -eq 0) {
    Write-Host ""
    Write-Host "[SUCCESS] Build succeeded successfully!" -ForegroundColor Green
    Write-Host "To push to Docker Hub, run:" -ForegroundColor Cyan
    Write-Host "docker push youssefessa2004/studo:$Tag" -ForegroundColor Yellow
    Write-Host "docker push youssefessa2004/studo:latest" -ForegroundColor Yellow
}
else {
    Write-Host ""
    Write-Host "[ERROR] Build failed with exit code $LASTEXITCODE" -ForegroundColor Red
}
