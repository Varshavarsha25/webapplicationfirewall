# WAF Project Demo Script (PowerShell Version)
# Demonstrates the Web Application Firewall capabilities

Write-Host "🛡️  WAF Project Demo Script" -ForegroundColor Cyan
Write-Host "==========================" -ForegroundColor Cyan
Write-Host ""

# Configuration
$WAF_URL = "http://localhost:3001"
$ADMIN_USER = "admin"
$ADMIN_PASS = "admin123"

# Function to print colored output
function Write-ColorOutput {
    param(
        [string]$Message,
        [string]$Color = "White"
    )
    Write-Host $Message -ForegroundColor $Color
}

# Function to make HTTP request and show result
function Test-Request {
    param(
        [string]$Description,
        [string]$Url,
        [string]$Method = "GET",
        [string]$Data = "",
        [int]$ExpectedStatus = 200
    )
    
    Write-Host ""
    Write-ColorOutput "Testing: $Description" "Blue"
    Write-Host "URL: $Url"
    
    try {
        if ($Method -eq "POST" -and $Data -ne "") {
            $headers = @{"Content-Type" = "application/json"}
            $response = Invoke-WebRequest -Uri $Url -Method $Method -Body $Data -Headers $headers -UseBasicParsing -ErrorAction SilentlyContinue
        } else {
            $response = Invoke-WebRequest -Uri $Url -Method $Method -UseBasicParsing -ErrorAction SilentlyContinue
        }
        
        $statusCode = $response.StatusCode
    } catch {
        $statusCode = $_.Exception.Response.StatusCode.value__
        $response = $_.Exception.Response
    }
    
    Write-Host "Status: $statusCode"
    
    if ($statusCode -eq $ExpectedStatus) {
        Write-ColorOutput "✅ PASS - Expected status $ExpectedStatus" "Green"
    } else {
        Write-ColorOutput "❌ FAIL - Expected $ExpectedStatus, got $statusCode" "Red"
    }
    
    # Try to show response details if available
    if ($response -and $response.Content) {
        try {
            $jsonResponse = $response.Content | ConvertFrom-Json
            if ($jsonResponse.blocked) {
                $reason = if ($jsonResponse.reason) { $jsonResponse.reason } else { "N/A" }
                Write-ColorOutput "Blocked: $($jsonResponse.blocked), Reason: $reason" "Yellow"
            }
        } catch {
            # Not JSON or couldn't parse
        }
    }
}

# Function to get admin token
function Get-AdminToken {
    Write-ColorOutput "🔐 Getting admin authentication token..." "Blue"
    
    try {
        $loginData = @{
            username = $ADMIN_USER
            password = $ADMIN_PASS
        } | ConvertTo-Json
        
        $headers = @{"Content-Type" = "application/json"}
        $response = Invoke-WebRequest -Uri "$WAF_URL/api/auth/login" -Method POST -Body $loginData -Headers $headers -UseBasicParsing
        
        $jsonResponse = $response.Content | ConvertFrom-Json
        
        if ($jsonResponse.token) {
            Write-ColorOutput "✅ Authentication successful" "Green"
            return $jsonResponse.token
        } else {
            Write-ColorOutput "❌ Authentication failed - no token in response" "Red"
            return $null
        }
    } catch {
        Write-ColorOutput "❌ Authentication failed: $($_.Exception.Message)" "Red"
        return $null
    }
}

# Function to test admin endpoints
function Test-AdminEndpoints {
    param([string]$Token)
    
    if (-not $Token) {
        Write-ColorOutput "⚠️  Skipping admin tests - no token" "Yellow"
        return
    }
    
    Write-ColorOutput "📊 Testing admin endpoints..." "Blue"
    
    try {
        $headers = @{"Authorization" = "Bearer $Token"}
        $response = Invoke-WebRequest -Uri "$WAF_URL/api/admin/stats" -Headers $headers -UseBasicParsing
        
        if ($response.StatusCode -eq 200) {
            Write-ColorOutput "✅ Admin stats accessible" "Green"
            
            try {
                $stats = $response.Content | ConvertFrom-Json
                $totalRequests = if ($stats.totalRequests) { $stats.totalRequests } else { 0 }
                $blockedRequests = if ($stats.blockedRequests) { $stats.blockedRequests } else { 0 }
                Write-ColorOutput "Total Requests: $totalRequests, Blocked: $blockedRequests" "Yellow"
            } catch {
                Write-ColorOutput "Stats retrieved but couldn't parse details" "Yellow"
            }
        }
    } catch {
        Write-ColorOutput "❌ Failed to access admin stats: $($_.Exception.Message)" "Red"
    }
}

# Function to test rate limiting
function Test-RateLimiting {
    Write-ColorOutput "⏱️  Testing rate limiting (making 12 rapid requests)..." "Blue"
    
    $blockedCount = 0
    $allowedCount = 0
    
    for ($i = 1; $i -le 12; $i++) {
        try {
            $headers = @{"X-Forwarded-For" = "192.168.100.1"}
            $response = Invoke-WebRequest -Uri "$WAF_URL/api/test/clean" -Headers $headers -UseBasicParsing -ErrorAction SilentlyContinue
            
            if ($response.StatusCode -eq 200) {
                $allowedCount++
            }
        } catch {
            $statusCode = $_.Exception.Response.StatusCode.value__
            if ($statusCode -eq 429) {
                $blockedCount++
            }
        }
        
        Start-Sleep -Milliseconds 100
    }
    
    Write-Host ""
    Write-ColorOutput "Rate limiting results:" "Yellow"
    Write-ColorOutput "  Allowed requests: $allowedCount" "Green"
    Write-ColorOutput "  Blocked requests: $blockedCount" "Red"
    
    if ($blockedCount -gt 0) {
        Write-ColorOutput "✅ Rate limiting is working" "Green"
    } else {
        Write-ColorOutput "⚠️  Rate limiting may not be configured or limit is high" "Yellow"
    }
}

# Main demo function
function Start-Demo {
    Write-ColorOutput "Starting WAF demonstration..." "Green"
    Write-ColorOutput "WAF URL: $WAF_URL" "Blue"
    
    # Check if WAF is running
    try {
        $healthCheck = Invoke-WebRequest -Uri "$WAF_URL/health" -UseBasicParsing -TimeoutSec 5
    } catch {
        Write-ColorOutput "❌ WAF is not running at $WAF_URL" "Red"
        Write-ColorOutput "Please start the WAF using: npm run dev or docker-compose up" "Yellow"
        exit 1
    }
    
    Write-ColorOutput "✅ WAF is running" "Green"
    
    # Test 1: Clean request (should pass)
    Test-Request -Description "Clean request" -Url "$WAF_URL/api/test/clean" -ExpectedStatus 200
    
    # Test 2: SQL Injection (should be blocked)
    Test-Request -Description "SQL Injection attempt" -Url "$WAF_URL/api/test/clean?id=1' OR '1'='1" -ExpectedStatus 403
    
    # Test 3: XSS Attack (should be blocked)
    Test-Request -Description "XSS attack attempt" -Url "$WAF_URL/api/test/clean" -Method "POST" -Data '{"comment":"<script>alert(\"xss\")</script>"}' -ExpectedStatus 403
    
    # Test 4: Path Traversal (should be blocked)
    Test-Request -Description "Path traversal attempt" -Url "$WAF_URL/api/test/clean?file=../../../etc/passwd" -ExpectedStatus 403
    
    # Test 5: Another SQL injection variant
    Test-Request -Description "SQL Injection (UNION)" -Url "$WAF_URL/api/test/clean?search=admin' UNION SELECT * FROM users--" -ExpectedStatus 403
    
    # Test 6: Command injection attempt
    Test-Request -Description "Command injection attempt" -Url "$WAF_URL/api/test/clean?cmd=; cat /etc/passwd" -ExpectedStatus 403
    
    # Test 7: Rate limiting
    Test-RateLimiting
    
    # Test 8: Attack simulation endpoints
    Test-Request -Description "SQL injection simulation" -Url "$WAF_URL/api/test/simulate-attack" -Method "POST" -Data '{"type":"sql_injection"}' -ExpectedStatus 403
    Test-Request -Description "XSS simulation" -Url "$WAF_URL/api/test/simulate-attack" -Method "POST" -Data '{"type":"xss"}' -ExpectedStatus 403
    Test-Request -Description "Path traversal simulation" -Url "$WAF_URL/api/test/simulate-attack" -Method "POST" -Data '{"type":"path_traversal"}' -ExpectedStatus 403
    
    # Test admin endpoints
    $adminToken = Get-AdminToken
    Test-AdminEndpoints -Token $adminToken
    
    Write-Host ""
    Write-ColorOutput "🎉 Demo completed!" "Green"
    Write-ColorOutput "📊 You can view the admin dashboard at: http://localhost:3000" "Blue"
    Write-ColorOutput "🔑 Login with: admin / admin123" "Yellow"
    
    Write-Host ""
    Write-ColorOutput "📝 Summary:" "Blue"
    Write-ColorOutput "  • Clean requests are allowed through" "Green"
    Write-ColorOutput "  • SQL injection attempts are blocked" "Red"
    Write-ColorOutput "  • XSS attacks are prevented" "Red"
    Write-ColorOutput "  • Path traversal is blocked" "Red"
    Write-ColorOutput "  • Rate limiting protects against abuse" "Yellow"
    Write-ColorOutput "  • Admin API is secured with JWT" "Blue"
}

# Parse command line arguments
param(
    [string]$Url = "http://localhost:3001",
    [switch]$Help
)

if ($Help) {
    Write-Host "WAF Demo Script Usage:"
    Write-Host "  .\demo.ps1                    Run full demo"
    Write-Host "  .\demo.ps1 -Url <url>         Use custom WAF URL"
    Write-Host "  .\demo.ps1 -Help              Show this help"
    exit 0
}

if ($Url -ne "http://localhost:3001") {
    $WAF_URL = $Url
}

# Run the demo
Start-Demo