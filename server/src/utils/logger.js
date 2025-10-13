/**
 * Winston Logger Configuration
 */

const winston = require('winston');
const path = require('path');

// Define log levels
const logLevels = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3
};

// Create logs directory if it doesn't exist
const logDir = path.join(process.cwd(), 'logs');

// Define log format
const logFormat = winston.format.combine(
  winston.format.timestamp({
    format: 'YYYY-MM-DD HH:mm:ss'
  }),
  winston.format.errors({ stack: true }),
  winston.format.json()
);

// Console format for development
const consoleFormat = winston.format.combine(
  winston.format.colorize(),
  winston.format.timestamp({
    format: 'HH:mm:ss'
  }),
  winston.format.printf(({ timestamp, level, message, ...meta }) => {
    let msg = `${timestamp} [${level}] ${message}`;
    
    // Add metadata if present
    if (Object.keys(meta).length > 0) {
      msg += ` ${JSON.stringify(meta)}`;
    }
    
    return msg;
  })
);

// Create logger instance
const logger = winston.createLogger({
  levels: logLevels,
  level: process.env.WAF_LOG_LEVEL || 'info',
  format: logFormat,
  defaultMeta: { 
    service: 'waf-server',
    version: '1.0.0'
  },
  transports: [
    // Console transport
    new winston.transports.Console({
      format: process.env.NODE_ENV === 'production' ? logFormat : consoleFormat,
      handleExceptions: true
    })
  ],
  exitOnError: false
});

// Add file transports in production or when specified
if (process.env.NODE_ENV === 'production' || process.env.LOG_TO_FILE === 'true') {
  // General application logs
  logger.add(new winston.transports.File({
    filename: path.join(logDir, 'app.log'),
    maxsize: 5242880, // 5MB
    maxFiles: 5,
    format: logFormat
  }));

  // Error logs
  logger.add(new winston.transports.File({
    filename: path.join(logDir, 'error.log'),
    level: 'error',
    maxsize: 5242880, // 5MB
    maxFiles: 5,
    format: logFormat
  }));

  // Security logs (separate file for WAF events)
  logger.add(new winston.transports.File({
    filename: path.join(logDir, 'security.log'),
    maxsize: 10485760, // 10MB
    maxFiles: 10,
    format: logFormat
  }));
}

// Create separate security logger for WAF events
const securityLogger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  defaultMeta: { 
    service: 'waf-security',
    type: 'security_event'
  },
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      )
    })
  ]
});

// Add file transport for security events
if (process.env.NODE_ENV === 'production' || process.env.LOG_TO_FILE === 'true') {
  securityLogger.add(new winston.transports.File({
    filename: path.join(logDir, 'waf-events.log'),
    maxsize: 10485760, // 10MB
    maxFiles: 20,
    format: winston.format.json()
  }));
}

// Helper functions for structured logging
logger.security = (message, meta = {}) => {
  securityLogger.info(message, {
    ...meta,
    timestamp: new Date().toISOString(),
    category: 'security'
  });
};

logger.wafEvent = (eventType, data = {}) => {
  securityLogger.info(`WAF Event: ${eventType}`, {
    eventType,
    ...data,
    timestamp: new Date().toISOString(),
    category: 'waf'
  });
};

logger.attack = (attackType, data = {}) => {
  securityLogger.warn(`Attack Detected: ${attackType}`, {
    attackType,
    ...data,
    timestamp: new Date().toISOString(),
    category: 'attack',
    severity: 'high'
  });
};

// Request logging helper
logger.request = (req, res, responseTime) => {
  const logData = {
    method: req.method,
    url: req.url,
    ip: req.ip || req.connection.remoteAddress,
    userAgent: req.get('User-Agent'),
    statusCode: res.statusCode,
    responseTime: `${responseTime}ms`,
    timestamp: new Date().toISOString()
  };

  if (res.statusCode >= 400) {
    logger.warn('HTTP Request', logData);
  } else {
    logger.info('HTTP Request', logData);
  }
};

// Error logging helper
logger.httpError = (error, req, res) => {
  logger.error('HTTP Error', {
    error: error.message,
    stack: error.stack,
    url: req.url,
    method: req.method,
    ip: req.ip || req.connection.remoteAddress,
    userAgent: req.get('User-Agent'),
    timestamp: new Date().toISOString()
  });
};

// Startup logging
logger.startup = (message, data = {}) => {
  logger.info(`[STARTUP] ${message}`, {
    ...data,
    category: 'startup',
    timestamp: new Date().toISOString()
  });
};

module.exports = logger;