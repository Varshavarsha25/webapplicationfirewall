/**
 * Security Event Logger
 * 
 * Specialized logging for WAF security events and database persistence
 */

const logger = require('./logger');
const { logSecurityEventToDb } = require('./database');

/**
 * Log security event to both file and database
 */
async function logSecurityEvent(eventData) {
  try {
    // Structure the event data
    const securityEvent = {
      timestamp: eventData.timestamp || new Date().toISOString(),
      srcIp: eventData.ip,
      method: eventData.method,
      path: eventData.path || eventData.url,
      userAgent: eventData.headers?.['user-agent'] || eventData.userAgent || '',
      headers: JSON.stringify(sanitizeHeaders(eventData.headers || {})),
      query: JSON.stringify(eventData.query || {}),
      body: sanitizeBody(eventData.body),
      action: eventData.action || 'unknown',
      reason: eventData.reason || '',
      details: eventData.details || '',
      score: eventData.score || 0,
      matchedRules: JSON.stringify(eventData.matchedRules || []),
      blocked: eventData.blocked || eventData.action !== 'allow',
      processingTime: eventData.processingTime || null
    };

    // Log to file/console
    logger.wafEvent(eventData.action || 'security_check', {
      ip: securityEvent.srcIp,
      path: securityEvent.path,
      action: securityEvent.action,
      score: securityEvent.score,
      matchedRules: eventData.matchedRules,
      blocked: securityEvent.blocked
    });

    // Log specific attack types with higher severity
    if (eventData.matchedRules && eventData.matchedRules.length > 0) {
      const criticalRules = eventData.matchedRules.filter(rule => 
        rule.includes('SQL_INJECTION') || 
        rule.includes('XSS') || 
        rule.includes('LFI') ||
        rule.includes('COMMAND_INJECTION')
      );

      if (criticalRules.length > 0) {
        logger.attack('CRITICAL_SECURITY_VIOLATION', {
          ip: securityEvent.srcIp,
          path: securityEvent.path,
          criticalRules,
          score: securityEvent.score,
          action: securityEvent.action
        });
      }
    }

    // Persist to database
    await logSecurityEventToDb(securityEvent);

  } catch (error) {
    logger.error('Failed to log security event:', {
      error: error.message,
      eventData: {
        ip: eventData.ip,
        path: eventData.path,
        action: eventData.action
      }
    });
  }
}

/**
 * Log rate limit violations
 */
async function logRateLimitViolation(ip, requestData, rateLimitInfo) {
  const eventData = {
    ...requestData,
    action: 'throttle',
    reason: 'Rate limit exceeded',
    details: `${rateLimitInfo.current}/${rateLimitInfo.limit} requests in ${rateLimitInfo.windowMs}ms`,
    score: 3,
    matchedRules: ['RATE_LIMIT_EXCEEDED'],
    blocked: true
  };

  await logSecurityEvent(eventData);
}

/**
 * Log IP blocking events
 */
async function logIpBlockEvent(ip, requestData, blockReason) {
  const eventData = {
    ...requestData,
    action: 'block',
    reason: 'IP blocked',
    details: blockReason,
    score: 10,
    matchedRules: ['IP_BLOCKED'],
    blocked: true
  };

  await logSecurityEvent(eventData);
}

/**
 * Log rule matches (even if not blocked)
 */
async function logRuleMatch(requestData, ruleResults) {
  if (ruleResults.matchedRules.length === 0) {
    return; // No rules matched, nothing to log
  }

  const eventData = {
    ...requestData,
    action: ruleResults.score >= (parseInt(process.env.WAF_SCORE_THRESHOLD) || 5) ? 'block' : 'allow',
    reason: 'Security rule match',
    details: ruleResults.details.join('; '),
    score: ruleResults.score,
    matchedRules: ruleResults.matchedRules,
    blocked: ruleResults.score >= (parseInt(process.env.WAF_SCORE_THRESHOLD) || 5)
  };

  await logSecurityEvent(eventData);
}

/**
 * Log admin actions
 */
async function logAdminAction(adminUser, action, target, details = {}) {
  try {
    logger.security('Admin Action', {
      admin: adminUser,
      action,
      target,
      details,
      timestamp: new Date().toISOString(),
      category: 'admin_action'
    });

    // Also log to database as a security event
    const eventData = {
      timestamp: new Date().toISOString(),
      srcIp: details.ip || 'admin_panel',
      method: 'ADMIN',
      path: `/admin/${action}`,
      userAgent: 'admin_panel',
      headers: JSON.stringify({ admin_user: adminUser }),
      query: JSON.stringify({}),
      body: JSON.stringify({ target, details }),
      action: 'admin_action',
      reason: `Admin ${action}`,
      details: `${adminUser} performed ${action} on ${target}`,
      score: 0,
      matchedRules: JSON.stringify([]),
      blocked: false,
      processingTime: null
    };

    await logSecurityEventToDb(eventData);

  } catch (error) {
    logger.error('Failed to log admin action:', error);
  }
}

/**
 * Get security event statistics
 */
async function getSecurityStats(timeframe = '24h') {
  try {
    // This would typically query the database for stats
    // For now, return basic info
    return {
      timeframe,
      timestamp: new Date().toISOString(),
      note: 'Implement database query for detailed statistics'
    };
  } catch (error) {
    logger.error('Failed to get security stats:', error);
    return null;
  }
}

/**
 * Sanitize headers for logging (remove sensitive information)
 */
function sanitizeHeaders(headers) {
  const sanitized = { ...headers };
  const sensitiveHeaders = [
    'authorization', 'cookie', 'x-api-key', 'x-auth-token', 
    'x-access-token', 'authentication', 'proxy-authorization'
  ];

  sensitiveHeaders.forEach(header => {
    if (sanitized[header]) {
      sanitized[header] = '[REDACTED]';
    }
    if (sanitized[header.toLowerCase()]) {
      sanitized[header.toLowerCase()] = '[REDACTED]';
    }
  });

  return sanitized;
}

/**
 * Sanitize request body for logging
 */
function sanitizeBody(body) {
  if (!body) return '';

  try {
    let bodyStr = typeof body === 'string' ? body : JSON.stringify(body);
    
    // Limit body size for logging
    if (bodyStr.length > 1000) {
      bodyStr = bodyStr.substring(0, 1000) + '... [TRUNCATED]';
    }

    // Remove potential sensitive data patterns
    bodyStr = bodyStr.replace(/password["\s]*[:=]["\s]*[^"'\s,}]+/gi, 'password":"[REDACTED]"');
    bodyStr = bodyStr.replace(/token["\s]*[:=]["\s]*[^"'\s,}]+/gi, 'token":"[REDACTED]"');
    bodyStr = bodyStr.replace(/key["\s]*[:=]["\s]*[^"'\s,}]+/gi, 'key":"[REDACTED]"');

    return bodyStr;
  } catch (error) {
    return '[BODY_PARSE_ERROR]';
  }
}

module.exports = {
  logSecurityEvent,
  logRateLimitViolation,
  logIpBlockEvent,
  logRuleMatch,
  logAdminAction,
  getSecurityStats
};