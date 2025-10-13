/**
 * Test suite for WAF Rate Limiter
 */

const rateLimiter = require('../server/src/utils/rateLimiter');

// Mock Redis client
jest.mock('redis', () => ({
  createClient: jest.fn(() => ({
    connect: jest.fn(),
    multi: jest.fn(() => ({
      zRemRangeByScore: jest.fn(),
      zAdd: jest.fn(),
      zCard: jest.fn(),
      expire: jest.fn(),
      exec: jest.fn(() => Promise.resolve([
        [null, 0], // zRemRangeByScore
        [null, 1], // zAdd
        [null, 5], // zCard
        [null, 1]  // expire
      ]))
    })),
    zCount: jest.fn(() => Promise.resolve(3)),
    del: jest.fn(() => Promise.resolve(1)),
    isReady: true,
    on: jest.fn()
  }))
}));

describe('WAF Rate Limiter', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Reset environment variables
    process.env.USE_REDIS = 'false';
    process.env.RATE_LIMIT_WINDOW_MS = '60000';
    process.env.RATE_LIMIT_MAX_REQUESTS = '10';
  });

  describe('Memory-based Rate Limiting', () => {
    test('should allow requests within limit', async () => {
      const ip = '192.168.1.1';
      
      const result = await rateLimiter.checkRateLimit(ip);
      
      expect(result.blocked).toBe(false);
      expect(result.current).toBe(1);
      expect(result.limit).toBe(10);
    });

    test('should block requests exceeding limit', async () => {
      const ip = '192.168.1.2';
      
      // Make requests up to the limit
      for (let i = 0; i < 10; i++) {
        await rateLimiter.checkRateLimit(ip);
      }
      
      // Next request should be blocked
      const result = await rateLimiter.checkRateLimit(ip);
      
      expect(result.blocked).toBe(true);
      expect(result.current).toBe(11);
      expect(result.limit).toBe(10);
    });

    test('should reset counts after window expires', async () => {
      const ip = '192.168.1.3';
      
      // Set a very short window for testing
      process.env.RATE_LIMIT_WINDOW_MS = '100';
      
      // Make requests up to limit
      for (let i = 0; i < 10; i++) {
        await rateLimiter.checkRateLimit(ip);
      }
      
      // Wait for window to expire
      await new Promise(resolve => setTimeout(resolve, 150));
      
      // Next request should be allowed
      const result = await rateLimiter.checkRateLimit(ip);
      
      expect(result.blocked).toBe(false);
      expect(result.current).toBe(1);
    });

    test('should handle multiple IPs independently', async () => {
      const ip1 = '192.168.1.4';
      const ip2 = '192.168.1.5';
      
      // Make requests from first IP up to limit
      for (let i = 0; i < 10; i++) {
        await rateLimiter.checkRateLimit(ip1);
      }
      
      // First IP should be blocked
      let result1 = await rateLimiter.checkRateLimit(ip1);
      expect(result1.blocked).toBe(true);
      
      // Second IP should still be allowed
      let result2 = await rateLimiter.checkRateLimit(ip2);
      expect(result2.blocked).toBe(false);
      expect(result2.current).toBe(1);
    });
  });

  describe('Redis-based Rate Limiting', () => {
    beforeEach(() => {
      process.env.USE_REDIS = 'true';
    });

    test('should use Redis for rate limiting when enabled', async () => {
      const ip = '192.168.1.6';
      
      const result = await rateLimiter.checkRateLimit(ip);
      
      expect(result.blocked).toBe(false);
      expect(result.current).toBe(5); // From mocked Redis response
      expect(result.limit).toBe(10);
    });

    test('should block when Redis indicates limit exceeded', async () => {
      const ip = '192.168.1.7';
      
      // Mock Redis to return count above limit
      const mockRedisClient = rateLimiter.redisClient;
      if (mockRedisClient && mockRedisClient.multi) {
        mockRedisClient.multi().exec.mockResolvedValue([
          [null, 0],  // zRemRangeByScore
          [null, 1],  // zAdd
          [null, 15], // zCard - above limit
          [null, 1]   // expire
        ]);
      }
      
      const result = await rateLimiter.checkRateLimit(ip);
      
      expect(result.blocked).toBe(true);
      expect(result.current).toBe(15);
    });
  });

  describe('Rate Limit Status', () => {
    test('should return correct status for IP', async () => {
      const ip = '192.168.1.8';
      
      // Make some requests
      await rateLimiter.checkRateLimit(ip);
      await rateLimiter.checkRateLimit(ip);
      await rateLimiter.checkRateLimit(ip);
      
      const status = await rateLimiter.getRateLimitStatus(ip);
      
      expect(status.ip).toBe(ip);
      expect(status.current).toBe(3);
      expect(status.limit).toBe(10);
      expect(status.blocked).toBe(false);
    });
  });

  describe('Rate Limit Reset', () => {
    test('should reset rate limit for IP', async () => {
      const ip = '192.168.1.9';
      
      // Make requests up to limit
      for (let i = 0; i < 10; i++) {
        await rateLimiter.checkRateLimit(ip);
      }
      
      // Verify blocked
      let result = await rateLimiter.checkRateLimit(ip);
      expect(result.blocked).toBe(true);
      
      // Reset rate limit
      const resetResult = await rateLimiter.resetRateLimit(ip);
      expect(resetResult).toBe(true);
      
      // Should be allowed again
      result = await rateLimiter.checkRateLimit(ip);
      expect(result.blocked).toBe(false);
      expect(result.current).toBe(1);
    });
  });

  describe('Memory Store Cleanup', () => {
    test('should clean up expired entries', async () => {
      // Set short window for testing
      process.env.RATE_LIMIT_WINDOW_MS = '100';
      
      const ip = '192.168.1.10';
      
      // Make some requests
      await rateLimiter.checkRateLimit(ip);
      await rateLimiter.checkRateLimit(ip);
      
      // Verify entries exist
      let status = await rateLimiter.getRateLimitStatus(ip);
      expect(status.current).toBe(2);
      
      // Wait for expiry
      await new Promise(resolve => setTimeout(resolve, 150));
      
      // Trigger cleanup
      rateLimiter.cleanupMemoryStore();
      
      // Check status again
      status = await rateLimiter.getRateLimitStatus(ip);
      expect(status.current).toBe(0);
    });
  });

  describe('Configuration', () => {
    test('should use environment variables for configuration', async () => {
      process.env.RATE_LIMIT_WINDOW_MS = '30000';
      process.env.RATE_LIMIT_MAX_REQUESTS = '5';
      
      const ip = '192.168.1.11';
      
      const result = await rateLimiter.checkRateLimit(ip);
      
      expect(result.limit).toBe(5);
      expect(result.windowMs).toBe(30000);
    });

    test('should use default values when environment variables are not set', async () => {
      delete process.env.RATE_LIMIT_WINDOW_MS;
      delete process.env.RATE_LIMIT_MAX_REQUESTS;
      
      const ip = '192.168.1.12';
      
      const result = await rateLimiter.checkRateLimit(ip);
      
      expect(result.limit).toBe(100);
      expect(result.windowMs).toBe(60000);
    });
  });

  describe('Error Handling', () => {
    test('should handle Redis connection errors gracefully', async () => {
      process.env.USE_REDIS = 'true';
      
      // Mock Redis error
      const mockRedisClient = rateLimiter.redisClient;
      if (mockRedisClient && mockRedisClient.multi) {
        mockRedisClient.multi().exec.mockRejectedValue(new Error('Redis connection failed'));
      }
      
      const ip = '192.168.1.13';
      
      const result = await rateLimiter.checkRateLimit(ip);
      
      // Should not throw error and allow request
      expect(result.blocked).toBe(false);
      expect(result.current).toBe(0);
    });
  });

  describe('Statistics', () => {
    test('should return correct statistics', () => {
      const stats = rateLimiter.getStats();
      
      expect(stats).toHaveProperty('useRedis');
      expect(stats).toHaveProperty('redisConnected');
      expect(stats).toHaveProperty('memoryStoreSize');
      expect(stats).toHaveProperty('windowMs');
      expect(stats).toHaveProperty('maxRequests');
    });
  });
});