# Quick Start Guide - WAF Project

## 🚀 Get Started in 5 Minutes

### Step 1: Download and Setup
```bash
# Clone the project
git clone <your-repo-url>
cd waf-project

# One-command setup (installs everything)
node setup.js
```

### Step 2: Start the Application
```bash
# Method A: Development mode (recommended for learning)
npm run dev

# Method B: Production mode with Docker
docker-compose up -d
```

### Step 3: Open and Test
1. **Dashboard**: http://localhost:3000 (Login: admin/admin123)
2. **API**: http://localhost:3001
3. **Test it works**: Run `.\demo.ps1` (Windows) or `./demo.sh` (Linux/Mac)

## 📋 What You Can Do

### Explore the Dashboard
- View real-time security statistics
- Manage security rules
- Check blocked attacks in logs
- Add IPs to blacklist/whitelist

### Test Security Features
```bash
# These should be BLOCKED:
curl "http://localhost:3001/api/test/clean?id=1' OR '1'='1"  # SQL injection
curl -X POST http://localhost:3001/api/test/clean -d '{"comment":"<script>alert(1)</script>"}' -H "Content-Type: application/json"  # XSS

# This should WORK:
curl http://localhost:3001/api/test/clean  # Clean request
```

### Make Changes
- Edit security rules in the dashboard
- Modify code in `server/src/` for backend changes
- Update UI in `client/src/` for frontend changes
- Run `npm test` to test your changes

## 🛠️ Common Commands

```bash
# Development
npm run dev              # Start both frontend & backend
npm run server:dev       # Backend only
npm run client:dev       # Frontend only

# Testing
npm test                 # Run tests
.\demo.ps1              # Demo script (Windows)
./demo.sh               # Demo script (Linux/Mac)

# Production
docker-compose up -d     # Start with Docker
docker-compose down      # Stop Docker
```

## ❓ Need Help?

### Quick Fixes
- **Port in use**: `npx kill-port 3000 3001`
- **Install issues**: `npm run clean` then `node setup.js`
- **Can't connect**: Check http://localhost:3001/health

### Project Structure
```
waf-project/
├── server/          # Backend (Node.js + Express)
├── client/          # Frontend (React + TypeScript)  
├── tests/           # Test files
├── setup.js         # Automated setup script
└── demo.ps1/.sh     # Demo scripts
```

**That's it! You're ready to explore and learn from the WAF project.** 🎉