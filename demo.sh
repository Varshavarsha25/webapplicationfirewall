#!/bin/bash

# WAF Project Demo Script
# Demonstrates the Web Application Firewall capabilities

echo "🛡️  WAF Project Demo Script"
echo "=========================="
echo ""

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

# Configuration
WAF_URL="http://localhost:3001"
ADMIN_USER="admin"
ADMIN_PASS="admin123"

# Function to print colored output
print_color() {
    printf "${2}${1}${NC}\n"
}

# Function to make HTTP request and show result
test_request() {
    local description="$1"
    local url="$2"
    local method="${3:-GET}"
    local data="$4"
    local expected_status="$5"
    
    echo ""
    print_color "Testing: $description" "$BLUE"
    echo "URL: $url"
    
    if [ "$method" = "POST" ] && [ -n "$data" ]; then
        response=$(curl -s -w "HTTPSTATUS:%{http_code}" -X POST "$url" \
                   -H "Content-Type: application/json" \
                   -d "$data")
    else
        response=$(curl -s -w "HTTPSTATUS:%{http_code}" "$url")
    fi
    
    # Extract HTTP status code
    http_code=$(echo "$response" | grep -o "HTTPSTATUS:[0-9]*" | cut -d: -f2)
    response_body=$(echo "$response" | sed -E 's/HTTPSTATUS:[0-9]*$//')
    
    echo "Status: $http_code"
    
    if [ "$http_code" = "$expected_status" ]; then
        print_color "✅ PASS - Expected status $expected_status" "$GREEN"
    else
        print_color "❌ FAIL - Expected $expected_status, got $http_code" "$RED"
    fi
    
    # Show response if it's JSON and blocked
    if echo "$response_body" | jq -e . > /dev/null 2>&1; then
        if echo "$response_body" | jq -e '.blocked' > /dev/null 2>&1; then
            blocked=$(echo "$response_body" | jq -r '.blocked')
            reason=$(echo "$response_body" | jq -r '.reason // "N/A"')
            print_color "Blocked: $blocked, Reason: $reason" "$YELLOW"
        fi
    fi
}

# Function to get admin token
get_admin_token() {
    print_color "🔐 Getting admin authentication token..." "$BLUE"
    
    response=$(curl -s -X POST "$WAF_URL/api/auth/login" \
               -H "Content-Type: application/json" \
               -d "{\"username\":\"$ADMIN_USER\",\"password\":\"$ADMIN_PASS\"}")
    
    if echo "$response" | jq -e . > /dev/null 2>&1; then
        token=$(echo "$response" | jq -r '.token // empty')
        if [ -n "$token" ]; then
            print_color "✅ Authentication successful" "$GREEN"
            echo "$token"
        else
            print_color "❌ Authentication failed" "$RED"
            echo ""
        fi
    else
        print_color "❌ Failed to connect to WAF API" "$RED"
        echo ""
    fi
}

# Function to test admin endpoints
test_admin_endpoints() {
    local token="$1"
    
    if [ -z "$token" ]; then
        print_color "⚠️  Skipping admin tests - no token" "$YELLOW"
        return
    fi
    
    print_color "📊 Testing admin endpoints..." "$BLUE"
    
    # Test stats endpoint
    echo ""
    print_color "Getting system statistics..." "$BLUE"
    response=$(curl -s -w "HTTPSTATUS:%{http_code}" "$WAF_URL/api/admin/stats" \
               -H "Authorization: Bearer $token")
    
    http_code=$(echo "$response" | grep -o "HTTPSTATUS:[0-9]*" | cut -d: -f2)
    
    if [ "$http_code" = "200" ]; then
        print_color "✅ Admin stats accessible" "$GREEN"
        response_body=$(echo "$response" | sed -E 's/HTTPSTATUS:[0-9]*$//')
        if echo "$response_body" | jq -e . > /dev/null 2>&1; then
            total_requests=$(echo "$response_body" | jq -r '.totalRequests // 0')
            blocked_requests=$(echo "$response_body" | jq -r '.blockedRequests // 0')
            print_color "Total Requests: $total_requests, Blocked: $blocked_requests" "$YELLOW"
        fi
    else
        print_color "❌ Failed to access admin stats" "$RED"
    fi
}

# Function to test rate limiting
test_rate_limiting() {
    print_color "⏱️  Testing rate limiting (making 12 rapid requests)..." "$BLUE"
    
    blocked_count=0
    allowed_count=0
    
    for i in {1..12}; do
        response=$(curl -s -w "HTTPSTATUS:%{http_code}" \
                   -H "X-Forwarded-For: 192.168.100.1" \
                   "$WAF_URL/api/test/clean")
        
        http_code=$(echo "$response" | grep -o "HTTPSTATUS:[0-9]*" | cut -d: -f2)
        
        if [ "$http_code" = "200" ]; then
            allowed_count=$((allowed_count + 1))
        elif [ "$http_code" = "429" ]; then
            blocked_count=$((blocked_count + 1))
        fi
        
        # Small delay to avoid overwhelming the server
        sleep 0.1
    done
    
    echo ""
    print_color "Rate limiting results:" "$YELLOW"
    print_color "  Allowed requests: $allowed_count" "$GREEN"
    print_color "  Blocked requests: $blocked_count" "$RED"
    
    if [ "$blocked_count" -gt 0 ]; then
        print_color "✅ Rate limiting is working" "$GREEN"
    else
        print_color "⚠️  Rate limiting may not be configured or limit is high" "$YELLOW"
    fi
}

# Main demo function
run_demo() {
    print_color "Starting WAF demonstration..." "$GREEN"
    print_color "WAF URL: $WAF_URL" "$BLUE"
    
    # Check if WAF is running
    if ! curl -s "$WAF_URL/health" > /dev/null; then
        print_color "❌ WAF is not running at $WAF_URL" "$RED"
        print_color "Please start the WAF using: npm run dev or docker-compose up" "$YELLOW"
        exit 1
    fi
    
    print_color "✅ WAF is running" "$GREEN"
    
    # Test 1: Clean request (should pass)
    test_request "Clean request" "$WAF_URL/api/test/clean" "GET" "" "200"
    
    # Test 2: SQL Injection (should be blocked)
    test_request "SQL Injection attempt" "$WAF_URL/api/test/clean?id=1' OR '1'='1" "GET" "" "403"
    
    # Test 3: XSS Attack (should be blocked)
    test_request "XSS attack attempt" "$WAF_URL/api/test/clean" "POST" '{"comment":"<script>alert(\"xss\")</script>"}' "403"
    
    # Test 4: Path Traversal (should be blocked)
    test_request "Path traversal attempt" "$WAF_URL/api/test/clean?file=../../../etc/passwd" "GET" "" "403"
    
    # Test 5: Another SQL injection variant
    test_request "SQL Injection (UNION)" "$WAF_URL/api/test/clean?search=admin' UNION SELECT * FROM users--" "GET" "" "403"
    
    # Test 6: Command injection attempt
    test_request "Command injection attempt" "$WAF_URL/api/test/clean?cmd=; cat /etc/passwd" "GET" "" "403"
    
    # Test 7: Rate limiting
    test_rate_limiting
    
    # Test 8: Attack simulation endpoints
    test_request "SQL injection simulation" "$WAF_URL/api/test/simulate-attack" "POST" '{"type":"sql_injection"}' "403"
    test_request "XSS simulation" "$WAF_URL/api/test/simulate-attack" "POST" '{"type":"xss"}' "403"
    test_request "Path traversal simulation" "$WAF_URL/api/test/simulate-attack" "POST" '{"type":"path_traversal"}' "403"
    
    # Test admin endpoints
    admin_token=$(get_admin_token)
    test_admin_endpoints "$admin_token"
    
    echo ""
    print_color "🎉 Demo completed!" "$GREEN"
    print_color "📊 You can view the admin dashboard at: http://localhost:3000" "$BLUE"
    print_color "🔑 Login with: admin / admin123" "$YELLOW"
    
    echo ""
    print_color "📝 Summary:" "$BLUE"
    print_color "  • Clean requests are allowed through" "$GREEN"
    print_color "  • SQL injection attempts are blocked" "$RED"
    print_color "  • XSS attacks are prevented" "$RED"
    print_color "  • Path traversal is blocked" "$RED"
    print_color "  • Rate limiting protects against abuse" "$YELLOW"
    print_color "  • Admin API is secured with JWT" "$BLUE"
}

# Parse command line arguments
case "${1:-}" in
    "--help"|"-h")
        echo "WAF Demo Script Usage:"
        echo "  $0                    Run full demo"
        echo "  $0 --url <url>        Use custom WAF URL"
        echo "  $0 --help             Show this help"
        exit 0
        ;;
    "--url")
        if [ -n "$2" ]; then
            WAF_URL="$2"
        else
            print_color "Error: --url requires a URL argument" "$RED"
            exit 1
        fi
        ;;
esac

# Run the demo
run_demo