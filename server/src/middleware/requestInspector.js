/**
 * WAF Request Inspector Middleware
 * 
 * This middleware runs on every HTTP request and performs:
 * 1. IP allow/deny check
 * 2. Rate limiting per IP
 * 3. Signature-based detection (SQLi, XSS, LFI, etc.)
 * 4. Scoring system with configurable thresholds
 * 5. Actions: block (403), throttle (429), or allow
 */

const ruleEngine = require('../utils/ruleEngine');
const rateLimiter = require('../utils/rateLimiter');
const ipManager = require('../utils/ipManager');
const logger = require('../utils/logger');
const { logSecurityEvent } = require('../utils/securityLogger');

/**
 * Main WAF middleware function
 */
const requestInspector = async (req, res, next) => {
  const startTime = Date.now();
  const clientIp = getClientIp(req);
  const requestData = {
    ip: clientIp,
    method: req.method,
    url: req.url,
    path: req.path,
    userAgent: req.get('User-Agent') || '',
    headers: sanitizeHeaders(req.headers),
    query: req.query,
    body: req.body,
    timestamp: new Date().toISOString()
  };

  try {
    // Step 1: Check IP allow/deny lists
    const ipCheckResult = await ipManager.checkIp(clientIp);
    if (ipCheckResult.action === 'block') {
      return handleSecurityAction(req, res, {
        action: 'block',
        reason: 'IP blocked',
        details: ipCheckResult.reason,
        score: 10,
        matchedRules: ['IP_BLOCKED']
      }, requestData);
    }

    // Step 2: Rate limiting check
    const rateLimitResult = await rateLimiter.checkRateLimit(clientIp, req);
    if (rateLimitResult.blocked) {
      return handleSecurityAction(req, res, {
        action: 'throttle',
        reason: 'Rate limit exceeded',
        details: `${rateLimitResult.current}/${rateLimitResult.limit} requests in ${rateLimitResult.windowMs}ms`,
        score: 5,
        matchedRules: ['RATE_LIMIT']
      }, requestData);
    }

    // Step 3: Signature-based detection
    const detectionResult = await ruleEngine.analyzeRequest(requestData);
    
    // Step 4: Score-based decision
    const action = determineAction(detectionResult.score, detectionResult.matchedRules);
    
    if (action !== 'allow') {
      return handleSecurityAction(req, res, {
        action,
        reason: 'Security rule violation',
        details: detectionResult.details,
        score: detectionResult.score,
        matchedRules: detectionResult.matchedRules
      }, requestData);
    }

    // Log allowed request if logging is enabled
    if (process.env.LOG_REQUESTS === 'true' && detectionResult.matchedRules.length > 0) {
      await logSecurityEvent({
        ...requestData,
        action: 'allow',
        score: detectionResult.score,
        matchedRules: detectionResult.matchedRules,
        processingTime: Date.now() - startTime
      });
    }

    // Request is clean, proceed
    next();

  } catch (error) {
    logger.error('WAF middleware error:', {
      error: error.message,
      stack: error.stack,
      ip: clientIp,
      url: req.url
    });
    
    // In case of WAF error, allow request but log the issue
    next();
  }
};

/**
 * Extract client IP address from request
 */
function getClientIp(req) {
  return req.ip || 
         req.connection.remoteAddress || 
         req.socket.remoteAddress ||
         (req.connection.socket ? req.connection.socket.remoteAddress : null) ||
         req.headers['x-forwarded-for']?.split(',')[0]?.trim() ||
         req.headers['x-real-ip'] ||
         '127.0.0.1';
}

/**
 * Sanitize headers for logging (remove sensitive data)
 */
function sanitizeHeaders(headers) {
  const sanitized = { ...headers };
  const sensitiveHeaders = ['authorization', 'cookie', 'x-api-key', 'x-auth-token'];
  
  sensitiveHeaders.forEach(header => {
    if (sanitized[header]) {
      sanitized[header] = '[REDACTED]';
    }
  });
  
  return sanitized;
}

/**
 * Determine action based on score and matched rules
 */
function determineAction(score, matchedRules) {
  const threshold = parseInt(process.env.WAF_SCORE_THRESHOLD) || 5;
  const defaultAction = process.env.WAF_BLOCK_ACTION || 'block';
  
  if (score >= threshold) {
    // Check if any critical rules were matched
    const criticalRules = matchedRules.filter(rule => 
      rule.includes('SQL_INJECTION') || 
      rule.includes('XSS') || 
      rule.includes('LFI') ||
      rule.includes('COMMAND_INJECTION')
    );
    
    if (criticalRules.length > 0) {
      return 'block';
    }
    
    return defaultAction;
  }
  
  return 'allow';
}

/**
 * Handle security action (block/throttle)
 */
async function handleSecurityAction(req, res, actionData, requestData) {
  const { action, reason, details, score, matchedRules } = actionData;
  
  // Log security event
  await logSecurityEvent({
    ...requestData,
    action,
    reason,
    details,
    score,
    matchedRules,
    blocked: action !== 'allow'
  });

  // Log to application logger
  logger.warn('WAF Security Action:', {
    ip: requestData.ip,
    action,
    reason,
    score,
    matchedRules,
    url: requestData.url,
    method: requestData.method
  });

  // Send appropriate response
  const statusCode = action === 'block' ? 403 : 429;
  const message = action === 'block' ? 'Access Denied' : 'Too Many Requests';
  
  res.status(statusCode).json({
    error: message,
    code: action.toUpperCase(),
    message: `Request ${action}ed by Web Application Firewall`,
    details: process.env.NODE_ENV === 'development' ? {
      reason,
      details,
      score,
      matchedRules,
      threshold: parseInt(process.env.WAF_SCORE_THRESHOLD) || 5
    } : undefined,
    timestamp: new Date().toISOString()
  });
}

module.exports = requestInspector;