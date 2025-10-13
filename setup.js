#!/usr/bin/env node

/**
 * WAF Project Setup Script
 * Automates the setup process for the Web Application Firewall project
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

console.log('🛡️  WAF Project Setup Script');
console.log('==============================\n');

// Colors for console output
const colors = {
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  red: '\x1b[31m',
  blue: '\x1b[34m',
  reset: '\x1b[0m'
};

function log(message, color = 'reset') {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

function checkCommand(command) {
  try {
    execSync(`${command} --version`, { stdio: 'pipe' });
    return true;
  } catch (error) {
    return false;
  }
}

function runCommand(command, description) {
  try {
    log(`📋 ${description}...`, 'blue');
    execSync(command, { stdio: 'inherit' });
    log(`✅ ${description} completed`, 'green');
    return true;
  } catch (error) {
    log(`❌ Failed: ${description}`, 'red');
    log(`Error: ${error.message}`, 'red');
    return false;
  }
}

function createEnvFile() {
  const envPath = path.join(__dirname, '.env');
  const envExamplePath = path.join(__dirname, '.env.example');
  
  if (!fs.existsSync(envPath) && fs.existsSync(envExamplePath)) {
    fs.copyFileSync(envExamplePath, envPath);
    log('✅ Created .env file from .env.example', 'green');
    log('⚠️  Please review and update .env file with your settings', 'yellow');
  } else if (fs.existsSync(envPath)) {
    log('ℹ️  .env file already exists', 'blue');
  }
}

function createDirectories() {
  const dirs = [
    'server/data',
    'server/logs',
    'client/dist',
    'nginx/conf.d',
    'monitoring'
  ];
  
  dirs.forEach(dir => {
    const dirPath = path.join(__dirname, dir);
    if (!fs.existsSync(dirPath)) {
      fs.mkdirSync(dirPath, { recursive: true });
      log(`✅ Created directory: ${dir}`, 'green');
    }
  });
}

async function main() {
  try {
    // Check prerequisites
    log('🔍 Checking prerequisites...', 'blue');
    
    const requirements = [
      { command: 'node', name: 'Node.js' },
      { command: 'npm', name: 'npm' },
      { command: 'docker', name: 'Docker' },
      { command: 'docker-compose', name: 'Docker Compose' }
    ];
    
    let missingRequirements = [];
    
    requirements.forEach(req => {
      if (checkCommand(req.command)) {
        log(`✅ ${req.name} is installed`, 'green');
      } else {
        log(`❌ ${req.name} is not installed`, 'red');
        missingRequirements.push(req.name);
      }
    });
    
    if (missingRequirements.length > 0) {
      log(`\n⚠️  Missing requirements: ${missingRequirements.join(', ')}`, 'yellow');
      log('Please install the missing requirements and run this script again.', 'yellow');
      process.exit(1);
    }
    
    // Create necessary directories
    log('\n📁 Creating directories...', 'blue');
    createDirectories();
    
    // Create .env file
    log('\n⚙️  Setting up environment...', 'blue');
    createEnvFile();
    
    // Install backend dependencies
    log('\n📦 Installing backend dependencies...', 'blue');
    process.chdir(path.join(__dirname, 'server'));
    if (!runCommand('npm install', 'Backend dependency installation')) {
      process.exit(1);
    }
    
    // Install frontend dependencies
    log('\n📦 Installing frontend dependencies...', 'blue');
    process.chdir(path.join(__dirname, 'client'));
    if (!runCommand('npm install --legacy-peer-deps', 'Frontend dependency installation')) {
      process.exit(1);
    }
    
    // Build frontend
    log('\n🏗️  Building frontend...', 'blue');
    if (!runCommand('npm run build', 'Frontend build')) {
      log('⚠️  Frontend build failed, but continuing...', 'yellow');
    }
    
    // Return to root directory
    process.chdir(__dirname);
    
    // Run tests
    log('\n🧪 Running tests...', 'blue');
    process.chdir(path.join(__dirname, 'server'));
    if (!runCommand('npm test', 'Test execution')) {
      log('⚠️  Some tests failed, but continuing...', 'yellow');
    }
    
    process.chdir(__dirname);
    
    // Success message
    log('\n🎉 Setup completed successfully!', 'green');
    log('\n📖 Next steps:', 'blue');
    log('1. Review and update the .env file with your configuration', 'reset');
    log('2. Start the application:', 'reset');
    log('   • Development: npm run dev', 'reset');
    log('   • Production: docker-compose up -d', 'reset');
    log('3. Access the application:', 'reset');
    log('   • Frontend: http://localhost:3000 (dev) or http://localhost (prod)', 'reset');
    log('   • Backend API: http://localhost:3001', 'reset');
    log('   • Admin Dashboard: Login with admin/admin123', 'reset');
    log('\n📚 Documentation:', 'blue');
    log('   • README.md - Project overview and setup', 'reset');
    log('   • docs/ - Detailed documentation', 'reset');
    log('   • API endpoints: http://localhost:3001/api/docs', 'reset');
    
  } catch (error) {
    log(`\n💥 Setup failed: ${error.message}`, 'red');
    process.exit(1);
  }
}

// Handle process termination
process.on('SIGINT', () => {
  log('\n\n⏹️  Setup interrupted by user', 'yellow');
  process.exit(0);
});

process.on('uncaughtException', (error) => {
  log(`\n💥 Unexpected error: ${error.message}`, 'red');
  process.exit(1);
});

// Run setup
main();