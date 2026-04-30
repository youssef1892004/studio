$ErrorActionPreference = "Stop"

function Test-Endpoint {
    param (
        [string]$Url,
        [string]$Method = "GET",
        [hashtable]$Headers = @{},
        [string]$Body = ""
    )

    Write-Host "Testing $Method $Url..." -ForegroundColor Cyan
    try {
        $params = @{
            Uri = $Url
            Method = $Method
            ErrorAction = "Stop"
        }
        if ($Headers.Count -gt 0) {
            $params.Headers = $Headers
        }
        if ($Body) {
            $params.Body = $Body
            $params.ContentType = "application/json"
        }

        $response = Invoke-RestMethod @params
        Write-Host "Success!" -ForegroundColor Green
        Write-Host ($response | ConvertTo-Json -Depth 5)
        return $true
    }
    catch {
        Write-Host "Failed!" -ForegroundColor Red
        Write-Host $_.Exception.Message
        if ($_.Exception.Response) {
             # Read the response stream if available
            $reader = New-Object System.IO.StreamReader($_.Exception.Response.GetResponseStream())
            $responseBody = $reader.ReadToEnd()
            Write-Host "Response Body: $responseBody" -ForegroundColor Red
        }
        return $false
    }
}

# 1. Health Check
$healthUrl = "http://localhost:8080/health"
Test-Endpoint -Url $healthUrl

Write-Host "--------------------------------"

# 2. Ingest Test
$ingestUrl = "http://localhost:8080/internal/ingest"
$secret = "super-secret"
$body = @{
    s3_key = "test_video.mp4"
} | ConvertTo-Json

$headers = @{
    "X-Internal-Secret" = $secret
}

Test-Endpoint -Url $ingestUrl -Method "POST" -Headers $headers -Body $body
