/**
 * Admin API Routes
 * 
 * JWT-authenticated endpoints for WAF management
 */

const express = require('express');
const { body, query: queryValidator, validationResult } = require('express-validator');
const { query } = require('../utils/database');
const { authenticateToken } = require('./auth');
const logger = require('../utils/logger');
const { logAdminAction } = require('../utils/securityLogger');
const rateLimiter = require('../utils/rateLimiter');
const ipManager = require('../utils/ipManager');
const ruleEngine = require('../utils/ruleEngine');

const router = express.Router();

// Apply authentication to all admin routes
router.use(authenticateToken);

// ==============================================================================
// RULES MANAGEMENT
// ==============================================================================

/**
 * Get all rules
 */
router.get('/rules', [
  queryValidator('page').optional().isInt({ min: 1 }),
  queryValidator('limit').optional().isInt({ min: 1, max: 100 }),
  queryValidator('category').optional().isString(),
  queryValidator('enabled').optional().isBoolean()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (page - 1) * limit;
    
    let sql = 'SELECT * FROM rules';
    let params = [];
    const conditions = [];

    if (req.query.category) {
      conditions.push('category = ?');
      params.push(req.query.category);
    }

    if (req.query.enabled !== undefined) {
      conditions.push('enabled = ?');
      params.push(req.query.enabled === 'true');
    }

    if (conditions.length > 0) {
      sql += ' WHERE ' + conditions.join(' AND ');
    }

    sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const rules = await query(sql, params);

    // Get total count
    let countSql = 'SELECT COUNT(*) as total FROM rules';
    let countParams = [];
    if (conditions.length > 0) {
      countSql += ' WHERE ' + conditions.join(' AND ');
      countParams = params.slice(0, -2); // Remove limit and offset
    }

    const countResult = await query(countSql, countParams);
    const total = countResult[0].total;

    res.json({
      rules,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    });

  } catch (error) {
    logger.error('Get rules error:', error);
    res.status(500).json({
      error: 'Failed to fetch rules'
    });
  }
});

/**
 * Get single rule
 */
router.get('/rules/:id', async (req, res) => {
  try {
    const ruleId = parseInt(req.params.id);
    const rules = await query('SELECT * FROM rules WHERE id = ?', [ruleId]);

    if (rules.length === 0) {
      return res.status(404).json({
        error: 'Rule not found'
      });
    }

    res.json({ rule: rules[0] });

  } catch (error) {
    logger.error('Get rule error:', error);
    res.status(500).json({
      error: 'Failed to fetch rule'
    });
  }
});

/**
 * Create new rule
 */
router.post('/rules', [
  body('name').trim().isLength({ min: 1, max: 100 }).withMessage('Name is required (1-100 chars)'),
  body('description').optional().trim().isLength({ max: 500 }),
  body('category').isIn(['sql_injection', 'xss', 'lfi', 'command_injection', 'custom']).withMessage('Invalid category'),
  body('pattern').isLength({ min: 1 }).withMessage('Pattern is required'),
  body('flags').optional().matches(/^[gimuy]*$/).withMessage('Invalid regex flags'),
  body('score').isInt({ min: 1, max: 10 }).withMessage('Score must be 1-10'),
  body('enabled').optional().isBoolean()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const { name, description, category, pattern, flags, score, enabled } = req.body;

    // Test regex pattern
    try {
      new RegExp(pattern, flags || 'gi');
    } catch (regexError) {
      return res.status(400).json({
        error: 'Invalid regex pattern',
        details: regexError.message
      });
    }

    // Check for duplicate name
    const existing = await query('SELECT id FROM rules WHERE name = ?', [name]);
    if (existing.length > 0) {
      return res.status(409).json({
        error: 'Rule name already exists'
      });
    }

    const result = await query(`
      INSERT INTO rules (name, description, category, pattern, flags, score, enabled, created_by)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      name,
      description || null,
      category,
      pattern,
      flags || 'gi',
      score,
      enabled !== false,
      req.user.username
    ]);

    // Clear rule engine cache
    ruleEngine.clearCache();

    await logAdminAction(req.user.username, 'create_rule', name, {
      ip: req.ip,
      rule: { name, category, pattern, score }
    });

    logger.info('Rule created', {
      admin: req.user.username,
      ruleName: name,
      category,
      ip: req.ip
    });

    res.status(201).json({
      message: 'Rule created successfully',
      rule: {
        id: result.lastID,
        name,
        description,
        category,
        pattern,
        flags: flags || 'gi',
        score,
        enabled: enabled !== false
      }
    });

  } catch (error) {
    logger.error('Create rule error:', error);
    res.status(500).json({
      error: 'Failed to create rule'
    });
  }
});

/**
 * Update rule
 */
router.put('/rules/:id', [
  body('name').optional().trim().isLength({ min: 1, max: 100 }),
  body('description').optional().trim().isLength({ max: 500 }),
  body('category').optional().isIn(['sql_injection', 'xss', 'lfi', 'command_injection', 'custom']),
  body('pattern').optional().isLength({ min: 1 }),
  body('flags').optional().matches(/^[gimuy]*$/),
  body('score').optional().isInt({ min: 1, max: 10 }),
  body('enabled').optional().isBoolean()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const ruleId = parseInt(req.params.id);
    const updates = req.body;

    // Check if rule exists
    const existingRules = await query('SELECT * FROM rules WHERE id = ?', [ruleId]);
    if (existingRules.length === 0) {
      return res.status(404).json({
        error: 'Rule not found'
      });
    }

    const existingRule = existingRules[0];

    // Test regex pattern if provided
    if (updates.pattern) {
      try {
        new RegExp(updates.pattern, updates.flags || existingRule.flags || 'gi');
      } catch (regexError) {
        return res.status(400).json({
          error: 'Invalid regex pattern',
          details: regexError.message
        });
      }
    }

    // Check for duplicate name if name is being changed
    if (updates.name && updates.name !== existingRule.name) {
      const existing = await query('SELECT id FROM rules WHERE name = ? AND id != ?', [updates.name, ruleId]);
      if (existing.length > 0) {
        return res.status(409).json({
          error: 'Rule name already exists'
        });
      }
    }

    // Build update query
    const updateFields = [];
    const updateParams = [];

    for (const [field, value] of Object.entries(updates)) {
      if (['name', 'description', 'category', 'pattern', 'flags', 'score', 'enabled'].includes(field)) {
        updateFields.push(`${field} = ?`);
        updateParams.push(value);
      }
    }

    if (updateFields.length === 0) {
      return res.status(400).json({
        error: 'No valid fields to update'
      });
    }

    updateFields.push('updated_at = CURRENT_TIMESTAMP');
    updateParams.push(ruleId);

    await query(`
      UPDATE rules SET ${updateFields.join(', ')} WHERE id = ?
    `, updateParams);

    // Clear rule engine cache
    ruleEngine.clearCache();

    await logAdminAction(req.user.username, 'update_rule', existingRule.name, {
      ip: req.ip,
      changes: updates
    });

    logger.info('Rule updated', {
      admin: req.user.username,
      ruleId,
      ruleName: existingRule.name,
      changes: updates,
      ip: req.ip
    });

    res.json({
      message: 'Rule updated successfully'
    });

  } catch (error) {
    logger.error('Update rule error:', error);
    res.status(500).json({
      error: 'Failed to update rule'
    });
  }
});

/**
 * Delete rule
 */
router.delete('/rules/:id', async (req, res) => {
  try {
    const ruleId = parseInt(req.params.id);

    // Check if rule exists
    const existingRules = await query('SELECT * FROM rules WHERE id = ?', [ruleId]);
    if (existingRules.length === 0) {
      return res.status(404).json({
        error: 'Rule not found'
      });
    }

    const rule = existingRules[0];

    // Don't allow deletion of system rules
    if (rule.created_by === 'system') {
      return res.status(403).json({
        error: 'Cannot delete system rules'
      });
    }

    await query('DELETE FROM rules WHERE id = ?', [ruleId]);

    // Clear rule engine cache
    ruleEngine.clearCache();

    await logAdminAction(req.user.username, 'delete_rule', rule.name, {
      ip: req.ip,
      rule: { id: ruleId, name: rule.name, category: rule.category }
    });

    logger.info('Rule deleted', {
      admin: req.user.username,
      ruleId,
      ruleName: rule.name,
      ip: req.ip
    });

    res.json({
      message: 'Rule deleted successfully'
    });

  } catch (error) {
    logger.error('Delete rule error:', error);
    res.status(500).json({
      error: 'Failed to delete rule'
    });
  }
});

// ==============================================================================
// IP MANAGEMENT
// ==============================================================================

/**
 * Get IP lists
 */
router.get('/ips', [
  queryValidator('type').optional().isIn(['blocked', 'allowed']),
  queryValidator('page').optional().isInt({ min: 1 }),
  queryValidator('limit').optional().isInt({ min: 1, max: 100 })
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const offset = (page - 1) * limit;
    
    let sql = 'SELECT * FROM ip_lists WHERE (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)';
    let params = [];

    if (req.query.type) {
      sql += ' AND list_type = ?';
      params.push(req.query.type);
    }

    sql += ' ORDER BY created_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);

    const ips = await query(sql, params);

    // Get total count
    let countSql = 'SELECT COUNT(*) as total FROM ip_lists WHERE (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)';
    let countParams = [];
    if (req.query.type) {
      countSql += ' AND list_type = ?';
      countParams.push(req.query.type);
    }

    const countResult = await query(countSql, countParams);
    const total = countResult[0].total;

    res.json({
      ips,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      }
    });

  } catch (error) {
    logger.error('Get IPs error:', error);
    res.status(500).json({
      error: 'Failed to fetch IP lists'
    });
  }
});

/**
 * Add IP to list
 */
router.post('/ips', [
  body('ip').isIP().withMessage('Valid IP address is required'),
  body('listType').isIn(['blocked', 'allowed']).withMessage('List type must be blocked or allowed'),
  body('reason').optional().trim().isLength({ max: 255 }),
  body('expiresAt').optional().isISO8601()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const { ip, listType, reason, expiresAt } = req.body;

    // Check if IP already exists in any list
    const existing = await query(
      'SELECT * FROM ip_lists WHERE ip = ? AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)',
      [ip]
    );

    if (existing.length > 0) {
      return res.status(409).json({
        error: `IP ${ip} already exists in ${existing[0].list_type} list`
      });
    }

    const result = await query(`
      INSERT INTO ip_lists (ip, list_type, reason, expires_at, created_by)
      VALUES (?, ?, ?, ?, ?)
    `, [
      ip,
      listType,
      reason || null,
      expiresAt || null,
      req.user.username
    ]);

    // Clear IP manager cache
    ipManager.clearCache();

    await logAdminAction(req.user.username, `add_ip_${listType}`, ip, {
      ip: req.ip,
      targetIp: ip,
      reason
    });

    logger.info(`IP added to ${listType} list`, {
      admin: req.user.username,
      targetIp: ip,
      listType,
      reason,
      ip: req.ip
    });

    res.status(201).json({
      message: `IP added to ${listType} list successfully`,
      entry: {
        id: result.lastID,
        ip,
        listType,
        reason,
        expiresAt
      }
    });

  } catch (error) {
    logger.error('Add IP error:', error);
    res.status(500).json({
      error: 'Failed to add IP to list'
    });
  }
});

/**
 * Remove IP from list
 */
router.delete('/ips/:id', async (req, res) => {
  try {
    const ipId = parseInt(req.params.id);

    // Check if IP entry exists
    const existingIps = await query('SELECT * FROM ip_lists WHERE id = ?', [ipId]);
    if (existingIps.length === 0) {
      return res.status(404).json({
        error: 'IP entry not found'
      });
    }

    const ipEntry = existingIps[0];

    await query('DELETE FROM ip_lists WHERE id = ?', [ipId]);

    // Clear IP manager cache
    ipManager.clearCache();

    await logAdminAction(req.user.username, `remove_ip_${ipEntry.list_type}`, ipEntry.ip, {
      ip: req.ip,
      targetIp: ipEntry.ip
    });

    logger.info(`IP removed from ${ipEntry.list_type} list`, {
      admin: req.user.username,
      targetIp: ipEntry.ip,
      listType: ipEntry.list_type,
      ip: req.ip
    });

    res.json({
      message: `IP removed from ${ipEntry.list_type} list successfully`
    });

  } catch (error) {
    logger.error('Remove IP error:', error);
    res.status(500).json({
      error: 'Failed to remove IP from list'
    });
  }
});

// ==============================================================================
// SECURITY LOGS
// ==============================================================================

/**
 * Get security logs
 */
router.get('/logs', [
  queryValidator('page').optional().isInt({ min: 1 }),
  queryValidator('limit').optional().isInt({ min: 1, max: 1000 }),
  queryValidator('ip').optional().isIP(),
  queryValidator('action').optional().isIn(['allow', 'block', 'throttle']),
  queryValidator('blocked').optional().isBoolean(),
  queryValidator('startDate').optional().isISO8601(),
  queryValidator('endDate').optional().isISO8601()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 50;
    const offset = (page - 1) * limit;

    const filters = {};
    if (req.query.ip) filters.ip = req.query.ip;
    if (req.query.action) filters.action = req.query.action;
    if (req.query.blocked !== undefined) filters.blocked = req.query.blocked === 'true';
    if (req.query.startDate) filters.startDate = req.query.startDate;
    if (req.query.endDate) filters.endDate = req.query.endDate;

    const { getSecurityLogs } = require('../utils/database');
    const logs = await getSecurityLogs(limit, offset, filters);

    // Get total count for pagination
    let countSql = 'SELECT COUNT(*) as total FROM security_logs';
    let countParams = [];
    const conditions = [];

    if (filters.ip) {
      conditions.push('src_ip = ?');
      countParams.push(filters.ip);
    }
    if (filters.action) {
      conditions.push('action = ?');
      countParams.push(filters.action);
    }
    if (filters.blocked !== undefined) {
      conditions.push('blocked = ?');
      countParams.push(filters.blocked);
    }
    if (filters.startDate) {
      conditions.push('timestamp >= ?');
      countParams.push(filters.startDate);
    }
    if (filters.endDate) {
      conditions.push('timestamp <= ?');
      countParams.push(filters.endDate);
    }

    if (conditions.length > 0) {
      countSql += ' WHERE ' + conditions.join(' AND ');
    }

    const countResult = await query(countSql, countParams);
    const total = countResult[0].total;

    res.json({
      logs,
      pagination: {
        page,
        limit,
        total,
        pages: Math.ceil(total / limit)
      },
      filters
    });

  } catch (error) {
    logger.error('Get logs error:', error);
    res.status(500).json({
      error: 'Failed to fetch security logs'
    });
  }
});

/**
 * Get security statistics
 */
router.get('/stats', [
  queryValidator('period').optional().isIn(['1h', '24h', '7d', '30d'])
], async (req, res) => {
  try {
    const period = req.query.period || '24h';
    let periodHours;

    switch (period) {
      case '1h': periodHours = 1; break;
      case '24h': periodHours = 24; break;
      case '7d': periodHours = 24 * 7; break;
      case '30d': periodHours = 24 * 30; break;
      default: periodHours = 24;
    }

    const startTime = new Date(Date.now() - (periodHours * 60 * 60 * 1000)).toISOString();

    // Get statistics
    const stats = {};

    // Total requests
    const totalResult = await query(
      'SELECT COUNT(*) as count FROM security_logs WHERE timestamp >= ?',
      [startTime]
    );
    stats.totalRequests = totalResult[0].count;

    // Blocked requests
    const blockedResult = await query(
      'SELECT COUNT(*) as count FROM security_logs WHERE timestamp >= ? AND blocked = ?',
      [startTime, true]
    );
    stats.blockedRequests = blockedResult[0].count;

    // Allowed requests
    stats.allowedRequests = stats.totalRequests - stats.blockedRequests;

    // Top attacked IPs
    const topIpsResult = await query(`
      SELECT src_ip, COUNT(*) as count 
      FROM security_logs 
      WHERE timestamp >= ? AND blocked = ? 
      GROUP BY src_ip 
      ORDER BY count DESC 
      LIMIT 10
    `, [startTime, true]);
    stats.topBlockedIps = topIpsResult;

    // Top attack types
    const topRulesResult = await query(`
      SELECT matched_rules, COUNT(*) as count
      FROM security_logs 
      WHERE timestamp >= ? AND blocked = ? AND matched_rules != '[]'
      GROUP BY matched_rules 
      ORDER BY count DESC 
      LIMIT 10
    `, [startTime, true]);
    stats.topAttackTypes = topRulesResult.map(row => ({
      rules: JSON.parse(row.matched_rules || '[]'),
      count: row.count
    }));

    // Requests by action
    const actionResult = await query(`
      SELECT action, COUNT(*) as count 
      FROM security_logs 
      WHERE timestamp >= ? 
      GROUP BY action
    `, [startTime]);
    stats.requestsByAction = actionResult;

    // Hourly request distribution
    const hourlyResult = await query(`
      SELECT 
        strftime('%Y-%m-%d %H:00:00', timestamp) as hour,
        COUNT(*) as total,
        SUM(CASE WHEN blocked = 1 THEN 1 ELSE 0 END) as blocked
      FROM security_logs 
      WHERE timestamp >= ? 
      GROUP BY strftime('%Y-%m-%d %H:00:00', timestamp)
      ORDER BY hour
    `, [startTime]);
    stats.hourlyDistribution = hourlyResult;

    // System stats
    stats.systemStats = {
      rateLimiterStats: rateLimiter.getStats(),
      ipManagerStats: await ipManager.getIpStats(),
      period,
      generatedAt: new Date().toISOString()
    };

    res.json({
      stats,
      period,
      startTime
    });

  } catch (error) {
    logger.error('Get stats error:', error);
    res.status(500).json({
      error: 'Failed to fetch statistics'
    });
  }
});

/**
 * Export security logs as CSV
 */
router.get('/logs/export', [
  queryValidator('format').optional().isIn(['csv', 'json']),
  queryValidator('startDate').optional().isISO8601(),
  queryValidator('endDate').optional().isISO8601()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const format = req.query.format || 'csv';
    const filters = {};
    if (req.query.startDate) filters.startDate = req.query.startDate;
    if (req.query.endDate) filters.endDate = req.query.endDate;

    const { getSecurityLogs } = require('../utils/database');
    const logs = await getSecurityLogs(1000, 0, filters); // Max 1000 records

    await logAdminAction(req.user.username, 'export_logs', 'security_logs', {
      ip: req.ip,
      format,
      recordCount: logs.length,
      filters
    });

    if (format === 'csv') {
      // Generate CSV
      const csvHeader = 'Timestamp,Source IP,Method,Path,Action,Reason,Score,Matched Rules,Blocked\n';
      const csvRows = logs.map(log => [
        log.timestamp,
        log.src_ip,
        log.method,
        log.path,
        log.action,
        `"${(log.reason || '').replace(/"/g, '""')}"`,
        log.score,
        `"${(log.matched_rules || '[]').replace(/"/g, '""')}"`,
        log.blocked ? 'Yes' : 'No'
      ].join(','));

      const csv = csvHeader + csvRows.join('\n');
      
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename=waf-logs-${Date.now()}.csv`);
      res.send(csv);
    } else {
      // JSON format
      res.setHeader('Content-Type', 'application/json');
      res.setHeader('Content-Disposition', `attachment; filename=waf-logs-${Date.now()}.json`);
      res.json({
        exportedAt: new Date().toISOString(),
        recordCount: logs.length,
        filters,
        logs
      });
    }

  } catch (error) {
    logger.error('Export logs error:', error);
    res.status(500).json({
      error: 'Failed to export logs'
    });
  }
});

// ==============================================================================
// SYSTEM MANAGEMENT
// ==============================================================================

/**
 * Get system status
 */
router.get('/system/status', async (req, res) => {
  try {
    const status = {
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      memory: process.memoryUsage(),
      environment: process.env.NODE_ENV || 'development',
      database: {
        type: process.env.DATABASE_TYPE || 'sqlite',
        connected: true // TODO: Add actual connection check
      },
      redis: {
        enabled: process.env.USE_REDIS === 'true',
        connected: rateLimiter.getStats().redisConnected
      },
      waf: {
        enabled: true,
        scoreThreshold: parseInt(process.env.WAF_SCORE_THRESHOLD) || 5,
        rateLimitWindow: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 60000,
        rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100
      }
    };

    res.json({ status });

  } catch (error) {
    logger.error('Get system status error:', error);
    res.status(500).json({
      error: 'Failed to get system status'
    });
  }
});

/**
 * Clear rate limit for IP
 */
router.post('/system/clear-rate-limit', [
  body('ip').isIP().withMessage('Valid IP address is required')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const { ip } = req.body;
    const success = await rateLimiter.resetRateLimit(ip);

    await logAdminAction(req.user.username, 'clear_rate_limit', ip, {
      ip: req.ip,
      targetIp: ip,
      success
    });

    if (success) {
      res.json({
        message: `Rate limit cleared for IP ${ip}`
      });
    } else {
      res.status(500).json({
        error: 'Failed to clear rate limit'
      });
    }

  } catch (error) {
    logger.error('Clear rate limit error:', error);
    res.status(500).json({
      error: 'Failed to clear rate limit'
    });
  }
});

/**
 * Clear caches
 */
router.post('/system/clear-cache', [
  body('cache').isIn(['rules', 'ips', 'all']).withMessage('Cache type must be rules, ips, or all')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const { cache } = req.body;

    if (cache === 'rules' || cache === 'all') {
      ruleEngine.clearCache();
    }
    
    if (cache === 'ips' || cache === 'all') {
      ipManager.clearCache();
    }

    await logAdminAction(req.user.username, 'clear_cache', cache, {
      ip: req.ip
    });

    logger.info('Cache cleared', {
      admin: req.user.username,
      cache,
      ip: req.ip
    });

    res.json({
      message: `${cache} cache cleared successfully`
    });

  } catch (error) {
    logger.error('Clear cache error:', error);
    res.status(500).json({
      error: 'Failed to clear cache'
    });
  }
});

module.exports = router;