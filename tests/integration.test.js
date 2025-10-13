/**
 * Integration test suite for WAF System
 * Tests the complete WAF functionality end-to-end
 */

const request = require('supertest');
const express = require('express');
const path = require('path');

// Set test environment
process.env.NODE_ENV = 'test';
process.env.USE_REDIS = 'false';
process.env.RATE_LIMIT_WINDOW_MS = '1000';
process.env.RATE_LIMIT_MAX_REQUESTS = '5';
process.env.DB_PATH = ':memory:';

const app = require('../server/app');
const database = require('../server/src/utils/database');
const ipManager = require('../server/src/utils/ipManager');
const rateLimiter = require('../server/src/utils/rateLimiter');

describe('WAF Integration Tests', () => {
  let server;
  let adminToken;

  beforeAll(async () => {
    // Initialize database for testing
    await database.initialize();
    await database.seedDefaultData();
    
    // Load IP lists
    await ipManager.loadIPLists();
    
    // Start server
    server = app.listen(0);
    
    // Get admin token for authenticated requests
    const loginResponse = await request(server)
      .post('/api/auth/login')
      .send({
        username: 'admin',
        password: 'admin123'
      });
    
    adminToken = loginResponse.body.token;
  });

  afterAll(async () => {
    if (server) {
      server.close();
    }
  });

  beforeEach(() => {
    // Clear rate limiting cache between tests
    rateLimiter.clearCache();
  });

  describe('Basic Request Processing', () => {
    test('should allow clean requests', async () => {
      const response = await request(server)
        .get('/api/test/clean')
        .expect(200);

      expect(response.body.message).toBe('Clean request processed');
    });

    test('should block SQL injection attempts', async () => {
      const response = await request(server)
        .get('/api/test/clean?id=1\' OR \'1\'=\'1')
        .expect(403);

      expect(response.body.blocked).toBe(true);
      expect(response.body.reason).toContain('Security rule violation');
    });

    test('should block XSS attempts', async () => {
      const response = await request(server)
        .post('/api/test/clean')
        .send({ comment: '<script>alert("xss")</script>' })
        .expect(403);

      expect(response.body.blocked).toBe(true);
      expect(response.body.reason).toContain('Security rule violation');
    });

    test('should block path traversal attempts', async () => {
      const response = await request(server)
        .get('/api/test/clean?file=../../../etc/passwd')
        .expect(403);

      expect(response.body.blocked).toBe(true);
      expect(response.body.reason).toContain('Security rule violation');
    });
  });

  describe('Rate Limiting', () => {
    test('should allow requests within rate limit', async () => {
      for (let i = 0; i < 5; i++) {
        const response = await request(server)
          .get('/api/test/clean')
          .expect(200);
      }
    });

    test('should block requests exceeding rate limit', async () => {
      // Make requests up to the limit
      for (let i = 0; i < 5; i++) {
        await request(server)
          .get('/api/test/clean')
          .set('X-Forwarded-For', '10.0.0.100');
      }

      // Next request should be blocked
      const response = await request(server)
        .get('/api/test/clean')
        .set('X-Forwarded-For', '10.0.0.100')
        .expect(429);

      expect(response.body.blocked).toBe(true);
      expect(response.body.reason).toContain('Rate limit exceeded');
    });

    test('should handle multiple IPs independently', async () => {
      // Fill rate limit for first IP
      for (let i = 0; i < 5; i++) {
        await request(server)
          .get('/api/test/clean')
          .set('X-Forwarded-For', '10.0.0.101');
      }

      // First IP should be blocked
      await request(server)
        .get('/api/test/clean')
        .set('X-Forwarded-For', '10.0.0.101')
        .expect(429);

      // Second IP should still work
      await request(server)
        .get('/api/test/clean')
        .set('X-Forwarded-For', '10.0.0.102')
        .expect(200);
    });
  });

  describe('IP Blacklist/Whitelist', () => {
    test('should block blacklisted IPs', async () => {
      // Add IP to blacklist
      await request(server)
        .post('/api/admin/ip-lists')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ip: '192.168.1.100',
          type: 'blacklist',
          description: 'Test blacklist'
        })
        .expect(201);

      // Reload IP lists
      await ipManager.loadIPLists();

      // Request from blacklisted IP should be blocked
      const response = await request(server)
        .get('/api/test/clean')
        .set('X-Forwarded-For', '192.168.1.100')
        .expect(403);

      expect(response.body.blocked).toBe(true);
      expect(response.body.reason).toBe('IP in blacklist');
    });

    test('should allow whitelisted IPs even if they exceed rate limits', async () => {
      // Add IP to whitelist
      await request(server)
        .post('/api/admin/ip-lists')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ip: '192.168.1.200',
          type: 'whitelist',
          description: 'Test whitelist'
        })
        .expect(201);

      // Reload IP lists
      await ipManager.loadIPLists();

      // Make requests beyond rate limit
      for (let i = 0; i < 10; i++) {
        const response = await request(server)
          .get('/api/test/clean')
          .set('X-Forwarded-For', '192.168.1.200');
        
        expect(response.status).toBe(200);
      }
    });
  });

  describe('Attack Simulation', () => {
    test('should handle SQL injection simulation', async () => {
      const response = await request(server)
        .post('/api/test/simulate-attack')
        .send({ type: 'sql_injection' })
        .expect(403);

      expect(response.body.blocked).toBe(true);
      expect(response.body.details.attackType).toBe('sql_injection');
    });

    test('should handle XSS simulation', async () => {
      const response = await request(server)
        .post('/api/test/simulate-attack')
        .send({ type: 'xss' })
        .expect(403);

      expect(response.body.blocked).toBe(true);
      expect(response.body.details.attackType).toBe('xss');
    });

    test('should handle path traversal simulation', async () => {
      const response = await request(server)
        .post('/api/test/simulate-attack')
        .send({ type: 'path_traversal' })
        .expect(403);

      expect(response.body.blocked).toBe(true);
      expect(response.body.details.attackType).toBe('path_traversal');
    });
  });

  describe('Admin API', () => {
    test('should require authentication for admin endpoints', async () => {
      await request(server)
        .get('/api/admin/stats')
        .expect(401);
    });

    test('should return system statistics', async () => {
      const response = await request(server)
        .get('/api/admin/stats')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(response.body).toHaveProperty('totalRequests');
      expect(response.body).toHaveProperty('blockedRequests');
      expect(response.body).toHaveProperty('ruleStats');
    });

    test('should manage security rules', async () => {
      // Add new rule
      const addResponse = await request(server)
        .post('/api/admin/rules')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Test Rule',
          pattern: 'test-pattern',
          description: 'Test security rule',
          severity: 'medium',
          enabled: true
        })
        .expect(201);

      const ruleId = addResponse.body.id;

      // Get rule
      const getResponse = await request(server)
        .get(`/api/admin/rules/${ruleId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(getResponse.body.name).toBe('Test Rule');

      // Update rule
      await request(server)
        .put(`/api/admin/rules/${ruleId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          name: 'Updated Test Rule',
          pattern: 'updated-pattern',
          description: 'Updated test security rule',
          severity: 'high',
          enabled: false
        })
        .expect(200);

      // Delete rule
      await request(server)
        .delete(`/api/admin/rules/${ruleId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
    });

    test('should manage IP lists', async () => {
      // Add IP to blacklist
      const addResponse = await request(server)
        .post('/api/admin/ip-lists')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ip: '10.0.0.50',
          type: 'blacklist',
          description: 'Test IP'
        })
        .expect(201);

      // Get IP lists
      const listResponse = await request(server)
        .get('/api/admin/ip-lists')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(listResponse.body.some(ip => ip.ip === '10.0.0.50')).toBe(true);

      // Remove IP
      await request(server)
        .delete('/api/admin/ip-lists/10.0.0.50')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);
    });
  });

  describe('Security Logging', () => {
    test('should log blocked requests', async () => {
      // Make a malicious request
      await request(server)
        .get('/api/test/clean?id=1\' OR \'1\'=\'1')
        .set('X-Forwarded-For', '10.0.0.200');

      // Check logs
      const logsResponse = await request(server)
        .get('/api/admin/logs')
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(logsResponse.body.length).toBeGreaterThan(0);
      
      const logEntry = logsResponse.body.find(log => 
        log.ip === '10.0.0.200' && log.action === 'blocked'
      );
      
      expect(logEntry).toBeDefined();
      expect(logEntry.reason).toContain('Security rule violation');
    });

    test('should filter logs by IP', async () => {
      const testIP = '10.0.0.201';
      
      // Make request from specific IP
      await request(server)
        .get('/api/test/clean?attack=<script>alert(1)</script>')
        .set('X-Forwarded-For', testIP);

      // Get logs for specific IP
      const logsResponse = await request(server)
        .get(`/api/admin/logs?ip=${testIP}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .expect(200);

      expect(logsResponse.body.every(log => log.ip === testIP)).toBe(true);
    });
  });

  describe('Performance Test', () => {
    test('should handle concurrent requests', async () => {
      const concurrentRequests = 20;
      const promises = [];

      for (let i = 0; i < concurrentRequests; i++) {
        promises.push(
          request(server)
            .get('/api/test/clean')
            .set('X-Forwarded-For', `10.0.1.${i}`)
        );
      }

      const responses = await Promise.all(promises);
      
      // All requests should complete
      expect(responses.length).toBe(concurrentRequests);
      
      // Most should succeed (some might be rate limited)
      const successfulRequests = responses.filter(r => r.status === 200);
      expect(successfulRequests.length).toBeGreaterThan(concurrentRequests * 0.7);
    });

    test('should handle rapid successive requests', async () => {
      const rapidRequests = 50;
      const responses = [];

      for (let i = 0; i < rapidRequests; i++) {
        const response = await request(server)
          .get('/api/test/clean')
          .set('X-Forwarded-For', `10.0.2.${i % 10}`);
        
        responses.push(response);
      }

      expect(responses.length).toBe(rapidRequests);
      
      // Should have a mix of allowed and rate-limited responses
      const allowedCount = responses.filter(r => r.status === 200).length;
      const rateLimitedCount = responses.filter(r => r.status === 429).length;
      
      expect(allowedCount).toBeGreaterThan(0);
      expect(rateLimitedCount).toBeGreaterThan(0);
    });
  });

  describe('Error Handling', () => {
    test('should handle malformed requests gracefully', async () => {
      const response = await request(server)
        .post('/api/test/clean')
        .send('invalid-json')
        .set('Content-Type', 'application/json')
        .expect(400);
    });

    test('should handle very long requests', async () => {
      const longString = 'A'.repeat(10000);
      
      const response = await request(server)
        .post('/api/test/clean')
        .send({ data: longString });

      // Should either process or block, but not crash
      expect([200, 403, 413]).toContain(response.status);
    });

    test('should handle special characters in requests', async () => {
      const specialChars = '!@#$%^&*()_+-=[]{}|;:,.<>?';
      
      const response = await request(server)
        .get(`/api/test/clean?data=${encodeURIComponent(specialChars)}`);

      expect([200, 403]).toContain(response.status);
    });
  });
});