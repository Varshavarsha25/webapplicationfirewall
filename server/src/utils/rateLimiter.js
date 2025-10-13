/**
 * WAF Rate Limiter
 * 
 * Implements per-IP rate limiting with support for both Redis and in-memory storage
 */

const redis = require('redis');
const logger = require('./logger');

class RateLimiter {
  constructor() {
    this.useRedis = process.env.USE_REDIS === 'true';
    this.memoryStore = new Map();
    this.redisClient = null;
    
    if (this.useRedis) {
      this.initRedis();
    }
    
    // Clean up memory store periodically
    setInterval(() => {
      this.cleanupMemoryStore();
    }, 60000); // Every minute
  }

  /**
   * Initialize Redis connection
   */
  async initRedis() {
    try {
      this.redisClient = redis.createClient({
        url: process.env.REDIS_URL || 'redis://localhost:6379'
      });
      
      this.redisClient.on('error', (err) => {
        logger.error('Redis error:', err);
        this.useRedis = false; // Fallback to memory
      });
      
      this.redisClient.on('connect', () => {
        logger.info('Connected to Redis for rate limiting');
      });
      
      await this.redisClient.connect();
    } catch (error) {
      logger.warn('Failed to connect to Redis, using memory store:', error.message);
      this.useRedis = false;
    }
  }

  /**
   * Check rate limit for an IP
   */
  async checkRateLimit(ip, req = null) {
    const windowMs = parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 60000;
    const maxRequests = parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100;
    
    try {
      if (this.useRedis && this.redisClient) {
        return await this.checkRateLimitRedis(ip, windowMs, maxRequests);
      } else {
        return await this.checkRateLimitMemory(ip, windowMs, maxRequests);
      }
    } catch (error) {
      logger.error('Rate limit check failed:', error);
      // In case of error, allow the request
      return {
        blocked: false,
        current: 0,
        limit: maxRequests,
        windowMs: windowMs,
        resetTime: Date.now() + windowMs
      };
    }
  }

  /**
   * Redis-based rate limiting
   */
  async checkRateLimitRedis(ip, windowMs, maxRequests) {
    const key = `rate_limit:${ip}`;
    const now = Date.now();
    const windowStart = now - windowMs;
    
    // Use Redis sorted set to track requests with timestamps
    const pipeline = this.redisClient.multi();
    
    // Remove old entries
    pipeline.zRemRangeByScore(key, 0, windowStart);
    
    // Add current request
    pipeline.zAdd(key, { score: now, value: `${now}-${Math.random()}` });
    
    // Count current requests
    pipeline.zCard(key);
    
    // Set expiry
    pipeline.expire(key, Math.ceil(windowMs / 1000));
    
    const results = await pipeline.exec();
    const currentCount = results[2][1]; // zCard result
    
    return {
      blocked: currentCount > maxRequests,
      current: currentCount,
      limit: maxRequests,
      windowMs: windowMs,
      resetTime: now + windowMs
    };
  }

  /**
   * Memory-based rate limiting
   */
  async checkRateLimitMemory(ip, windowMs, maxRequests) {
    const now = Date.now();
    const windowStart = now - windowMs;
    
    if (!this.memoryStore.has(ip)) {
      this.memoryStore.set(ip, []);
    }
    
    const requests = this.memoryStore.get(ip);
    
    // Remove old requests
    const validRequests = requests.filter(timestamp => timestamp > windowStart);
    
    // Add current request
    validRequests.push(now);
    
    // Update store
    this.memoryStore.set(ip, validRequests);
    
    return {
      blocked: validRequests.length > maxRequests,
      current: validRequests.length,
      limit: maxRequests,
      windowMs: windowMs,
      resetTime: now + windowMs
    };
  }

  /**
   * Get rate limit status for an IP (for monitoring)
   */
  async getRateLimitStatus(ip) {
    const windowMs = parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 60000;
    const maxRequests = parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100;
    
    try {
      if (this.useRedis && this.redisClient) {
        const key = `rate_limit:${ip}`;
        const now = Date.now();
        const windowStart = now - windowMs;
        
        const count = await this.redisClient.zCount(key, windowStart, now);
        
        return {
          ip,
          current: count,
          limit: maxRequests,
          windowMs: windowMs,
          blocked: count > maxRequests
        };
      } else {
        const now = Date.now();
        const windowStart = now - windowMs;
        const requests = this.memoryStore.get(ip) || [];
        const validRequests = requests.filter(timestamp => timestamp > windowStart);
        
        return {
          ip,
          current: validRequests.length,
          limit: maxRequests,
          windowMs: windowMs,
          blocked: validRequests.length > maxRequests
        };
      }
    } catch (error) {
      logger.error('Failed to get rate limit status:', error);
      return {
        ip,
        current: 0,
        limit: maxRequests,
        windowMs: windowMs,
        blocked: false,
        error: error.message
      };
    }
  }

  /**
   * Reset rate limit for an IP
   */
  async resetRateLimit(ip) {
    try {
      if (this.useRedis && this.redisClient) {
        const key = `rate_limit:${ip}`;
        await this.redisClient.del(key);
      } else {
        this.memoryStore.delete(ip);
      }
      
      logger.info(`Rate limit reset for IP: ${ip}`);
      return true;
    } catch (error) {
      logger.error('Failed to reset rate limit:', error);
      return false;
    }
  }

  /**
   * Clean up old entries from memory store
   */
  cleanupMemoryStore() {
    if (this.useRedis) return; // No cleanup needed for Redis
    
    const windowMs = parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 60000;
    const now = Date.now();
    const cutoff = now - windowMs;
    
    let cleanedCount = 0;
    
    for (const [ip, requests] of this.memoryStore.entries()) {
      const validRequests = requests.filter(timestamp => timestamp > cutoff);
      
      if (validRequests.length === 0) {
        this.memoryStore.delete(ip);
        cleanedCount++;
      } else if (validRequests.length !== requests.length) {
        this.memoryStore.set(ip, validRequests);
      }
    }
    
    if (cleanedCount > 0) {
      logger.debug(`Cleaned up ${cleanedCount} expired rate limit entries`);
    }
  }

  /**
   * Get statistics about rate limiting
   */
  getStats() {
    return {
      useRedis: this.useRedis,
      redisConnected: this.redisClient?.isReady || false,
      memoryStoreSize: this.memoryStore.size,
      windowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS) || 60000,
      maxRequests: parseInt(process.env.RATE_LIMIT_MAX_REQUESTS) || 100
    };
  }
}

// Export singleton instance
module.exports = new RateLimiter();