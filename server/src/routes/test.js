/**
 * Test Routes
 * 
 * Endpoints for simulating attacks and testing WAF functionality
 * Only enabled in development mode
 */

const express = require('express');
const { body, validationResult } = require('express-validator');
const logger = require('../utils/logger');

const router = express.Router();

// Only enable test routes in development
if (process.env.NODE_ENV !== 'development' || process.env.ENABLE_SIMULATOR !== 'true') {
  router.use((req, res) => {
    res.status(404).json({
      error: 'Test endpoints are not available in this environment'
    });
  });
  module.exports = router;
  return;
}

/**
 * Simulate various attack scenarios
 */
router.post('/simulate', [
  body('type').isIn(['sql_injection', 'xss', 'lfi', 'command_injection', 'rate_limit', 'mixed']).withMessage('Invalid attack type'),
  body('count').optional().isInt({ min: 1, max: 1000 }).withMessage('Count must be 1-1000'),
  body('delay').optional().isInt({ min: 0, max: 5000 }).withMessage('Delay must be 0-5000ms')
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const { type, count = 1, delay = 100 } = req.body;
    const clientIp = req.ip || req.connection.remoteAddress;

    logger.info('Attack simulation started', {
      type,
      count,
      delay,
      ip: clientIp
    });

    const results = [];
    const scenarios = getAttackScenarios();

    for (let i = 0; i < count; i++) {
      if (i > 0 && delay > 0) {
        await sleep(delay);
      }

      let scenario;
      if (type === 'mixed') {
        const scenarioTypes = Object.keys(scenarios);
        const randomType = scenarioTypes[Math.floor(Math.random() * scenarioTypes.length)];
        scenario = getRandomScenario(scenarios[randomType]);
      } else {
        scenario = getRandomScenario(scenarios[type]);
      }

      try {
        const result = await simulateRequest(scenario, clientIp);
        results.push({
          attempt: i + 1,
          scenario: scenario.name,
          type: scenario.type,
          blocked: result.blocked,
          statusCode: result.statusCode,
          response: result.response
        });
      } catch (error) {
        results.push({
          attempt: i + 1,
          scenario: scenario.name,
          type: scenario.type,
          error: error.message
        });
      }
    }

    const blockedCount = results.filter(r => r.blocked).length;
    const allowedCount = results.length - blockedCount;

    res.json({
      message: 'Attack simulation completed',
      summary: {
        total: results.length,
        blocked: blockedCount,
        allowed: allowedCount,
        blockRate: `${((blockedCount / results.length) * 100).toFixed(1)}%`
      },
      results
    });

  } catch (error) {
    logger.error('Attack simulation error:', error);
    res.status(500).json({
      error: 'Simulation failed',
      details: error.message
    });
  }
});

/**
 * Test specific payload against WAF
 */
router.post('/test-payload', [
  body('method').isIn(['GET', 'POST', 'PUT', 'DELETE']).withMessage('Invalid HTTP method'),
  body('path').isLength({ min: 1 }).withMessage('Path is required'),
  body('query').optional().isObject(),
  body('body').optional(),
  body('headers').optional().isObject()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const { method, path, query, body, headers } = req.body;
    const clientIp = req.ip || req.connection.remoteAddress;

    const scenario = {
      name: 'Custom Test Payload',
      type: 'custom',
      method,
      path,
      query: query || {},
      body: body || '',
      headers: headers || {}
    };

    const result = await simulateRequest(scenario, clientIp);

    res.json({
      message: 'Payload test completed',
      scenario,
      result: {
        blocked: result.blocked,
        statusCode: result.statusCode,
        response: result.response
      }
    });

  } catch (error) {
    logger.error('Payload test error:', error);
    res.status(500).json({
      error: 'Test failed',
      details: error.message
    });
  }
});

/**
 * Rate limit stress test
 */
router.post('/stress-test', [
  body('requests').isInt({ min: 1, max: 500 }).withMessage('Requests must be 1-500'),
  body('concurrent').optional().isInt({ min: 1, max: 50 }).withMessage('Concurrent must be 1-50'),
  body('path').optional().isString()
], async (req, res) => {
  try {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const { requests, concurrent = 10, path = '/api/protected' } = req.body;
    const clientIp = req.ip || req.connection.remoteAddress;

    logger.info('Rate limit stress test started', {
      requests,
      concurrent,
      path,
      ip: clientIp
    });

    const scenario = {
      name: 'Rate Limit Stress Test',
      type: 'rate_limit',
      method: 'GET',
      path,
      query: {},
      body: '',
      headers: {}
    };

    const results = [];
    const batches = Math.ceil(requests / concurrent);

    for (let batch = 0; batch < batches; batch++) {
      const batchSize = Math.min(concurrent, requests - (batch * concurrent));
      const promises = [];

      for (let i = 0; i < batchSize; i++) {
        promises.push(simulateRequest(scenario, clientIp));
      }

      const batchResults = await Promise.all(promises);
      results.push(...batchResults.map((result, index) => ({
        request: (batch * concurrent) + index + 1,
        blocked: result.blocked,
        statusCode: result.statusCode,
        timestamp: new Date().toISOString()
      })));

      // Small delay between batches
      if (batch < batches - 1) {
        await sleep(50);
      }
    }

    const blockedCount = results.filter(r => r.blocked).length;
    const allowedCount = results.length - blockedCount;

    res.json({
      message: 'Stress test completed',
      summary: {
        totalRequests: results.length,
        blocked: blockedCount,
        allowed: allowedCount,
        blockRate: `${((blockedCount / results.length) * 100).toFixed(1)}%`,
        firstBlockedAt: results.find(r => r.blocked)?.request || null
      },
      results: results.slice(0, 100) // Return first 100 results
    });

  } catch (error) {
    logger.error('Stress test error:', error);
    res.status(500).json({
      error: 'Stress test failed',
      details: error.message
    });
  }
});

/**
 * Get available attack scenarios
 */
router.get('/scenarios', (req, res) => {
  const scenarios = getAttackScenarios();
  const scenarioList = {};

  for (const [type, typeScenarios] of Object.entries(scenarios)) {
    scenarioList[type] = typeScenarios.map(s => ({
      name: s.name,
      description: s.description || 'No description available'
    }));
  }

  res.json({
    message: 'Available attack scenarios',
    scenarios: scenarioList
  });
});

// Helper functions

function getAttackScenarios() {
  return {
    sql_injection: [
      {
        name: 'SQL Injection - UNION SELECT',
        type: 'sql_injection',
        method: 'GET',
        path: '/api/protected',
        query: { id: "1' UNION SELECT username,password FROM users--" },
        body: '',
        headers: {}
      },
      {
        name: 'SQL Injection - DROP TABLE',
        type: 'sql_injection',
        method: 'POST',
        path: '/api/protected',
        query: {},
        body: { search: "'; DROP TABLE users; --" },
        headers: {}
      },
      {
        name: 'SQL Injection - Boolean Blind',
        type: 'sql_injection',
        method: 'GET',
        path: '/api/protected',
        query: { user: "admin' AND 1=1--" },
        body: '',
        headers: {}
      }
    ],
    xss: [
      {
        name: 'XSS - Script Tag',
        type: 'xss',
        method: 'GET',
        path: '/api/protected',
        query: { comment: '<script>alert("XSS")</script>' },
        body: '',
        headers: {}
      },
      {
        name: 'XSS - Event Handler',
        type: 'xss',
        method: 'POST',
        path: '/api/protected',
        query: {},
        body: { name: '<img src=x onerror=alert("XSS")>' },
        headers: {}
      },
      {
        name: 'XSS - JavaScript Protocol',
        type: 'xss',
        method: 'GET',
        path: '/api/protected',
        query: { redirect: 'javascript:alert("XSS")' },
        body: '',
        headers: {}
      }
    ],
    lfi: [
      {
        name: 'LFI - Path Traversal',
        type: 'lfi',
        method: 'GET',
        path: '/api/protected',
        query: { file: '../../../etc/passwd' },
        body: '',
        headers: {}
      },
      {
        name: 'LFI - Windows Path',
        type: 'lfi',
        method: 'GET',
        path: '/api/protected',
        query: { include: '..\\..\\..\\windows\\system32\\drivers\\etc\\hosts' },
        body: '',
        headers: {}
      },
      {
        name: 'LFI - Proc Access',
        type: 'lfi',
        method: 'GET',
        path: '/api/protected',
        query: { page: '/proc/self/environ' },
        body: '',
        headers: {}
      }
    ],
    command_injection: [
      {
        name: 'Command Injection - Pipe',
        type: 'command_injection',
        method: 'POST',
        path: '/api/protected',
        query: {},
        body: { cmd: 'ls -la | cat /etc/passwd' },
        headers: {}
      },
      {
        name: 'Command Injection - Semicolon',
        type: 'command_injection',
        method: 'GET',
        path: '/api/protected',
        query: { exec: 'ping 127.0.0.1; rm -rf /' },
        body: '',
        headers: {}
      }
    ],
    rate_limit: [
      {
        name: 'High Frequency Requests',
        type: 'rate_limit',
        method: 'GET',
        path: '/api/protected',
        query: { t: Date.now() },
        body: '',
        headers: {}
      }
    ]
  };
}

function getRandomScenario(scenarios) {
  return scenarios[Math.floor(Math.random() * scenarios.length)];
}

async function simulateRequest(scenario, clientIp) {
  const axios = require('axios');
  
  try {
    const url = `http://localhost:${process.env.PORT || 3001}${scenario.path}`;
    const config = {
      method: scenario.method.toLowerCase(),
      url,
      params: scenario.query,
      data: scenario.body,
      headers: {
        ...scenario.headers,
        'User-Agent': 'WAF-Simulator/1.0',
        'X-Forwarded-For': clientIp
      },
      timeout: 5000,
      validateStatus: () => true // Don't throw on any status code
    };

    const response = await axios(config);
    
    return {
      blocked: response.status === 403 || response.status === 429,
      statusCode: response.status,
      response: response.data
    };

  } catch (error) {
    // If request fails due to network issues, assume it was blocked
    return {
      blocked: true,
      statusCode: 0,
      response: { error: error.message }
    };
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

module.exports = router;