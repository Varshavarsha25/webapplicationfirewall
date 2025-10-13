/**
 * Test suite for WAF IP Manager
 */

const ipManager = require('../server/src/utils/ipManager');

// Mock database module
jest.mock('../server/src/utils/database', () => ({
  query: jest.fn(),
  initialize: jest.fn(() => Promise.resolve()),
  seedDefaultData: jest.fn(() => Promise.resolve())
}));

const mockDb = require('../server/src/utils/database');

describe('WAF IP Manager', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Clear memory caches
    ipManager.clearCache();
  });

  describe('IP List Loading', () => {
    test('should load IP lists from database', async () => {
      mockDb.query.mockResolvedValueOnce([
        { ip: '192.168.1.100', type: 'blacklist', enabled: 1 },
        { ip: '10.0.0.0/8', type: 'blacklist', enabled: 1 },
        { ip: '172.16.0.0/12', type: 'whitelist', enabled: 1 }
      ]);

      await ipManager.loadIPLists();

      expect(mockDb.query).toHaveBeenCalledWith(
        'SELECT ip, type, enabled FROM ip_lists WHERE enabled = 1'
      );
    });

    test('should handle database errors gracefully', async () => {
      mockDb.query.mockRejectedValueOnce(new Error('Database connection failed'));

      // Should not throw error
      await expect(ipManager.loadIPLists()).resolves.not.toThrow();
    });
  });

  describe('IP Checking', () => {
    beforeEach(async () => {
      mockDb.query.mockResolvedValueOnce([
        { ip: '192.168.1.100', type: 'blacklist', enabled: 1 },
        { ip: '10.0.0.0/8', type: 'blacklist', enabled: 1 },
        { ip: '172.16.0.0/12', type: 'whitelist', enabled: 1 },
        { ip: '203.0.113.1', type: 'whitelist', enabled: 1 }
      ]);
      await ipManager.loadIPLists();
    });

    test('should identify blacklisted IPs', () => {
      const result = ipManager.checkIP('192.168.1.100');
      
      expect(result.action).toBe('block');
      expect(result.reason).toBe('IP in blacklist');
      expect(result.listType).toBe('blacklist');
    });

    test('should identify whitelisted IPs', () => {
      const result = ipManager.checkIP('203.0.113.1');
      
      expect(result.action).toBe('allow');
      expect(result.reason).toBe('IP in whitelist');
      expect(result.listType).toBe('whitelist');
    });

    test('should allow unlisted IPs', () => {
      const result = ipManager.checkIP('8.8.8.8');
      
      expect(result.action).toBe('allow');
      expect(result.reason).toBe('IP not in any list');
      expect(result.listType).toBe(null);
    });

    test('should handle CIDR ranges in blacklist', () => {
      const result = ipManager.checkIP('10.5.5.5');
      
      expect(result.action).toBe('block');
      expect(result.reason).toBe('IP in blacklist');
      expect(result.listType).toBe('blacklist');
    });

    test('should handle CIDR ranges in whitelist', () => {
      const result = ipManager.checkIP('172.16.10.50');
      
      expect(result.action).toBe('allow');
      expect(result.reason).toBe('IP in whitelist');
      expect(result.listType).toBe('whitelist');
    });

    test('should prioritize whitelist over blacklist', async () => {
      // Add same IP to both lists
      mockDb.query.mockResolvedValueOnce([
        { ip: '192.168.1.200', type: 'blacklist', enabled: 1 },
        { ip: '192.168.1.200', type: 'whitelist', enabled: 1 }
      ]);
      await ipManager.loadIPLists();

      const result = ipManager.checkIP('192.168.1.200');
      
      expect(result.action).toBe('allow');
      expect(result.listType).toBe('whitelist');
    });
  });

  describe('CIDR Validation', () => {
    test('should validate correct CIDR notation', () => {
      expect(ipManager.isValidCidr('192.168.1.0/24')).toBe(true);
      expect(ipManager.isValidCidr('10.0.0.0/8')).toBe(true);
      expect(ipManager.isValidCidr('172.16.0.0/12')).toBe(true);
      expect(ipManager.isValidCidr('203.0.113.0/24')).toBe(true);
    });

    test('should reject invalid CIDR notation', () => {
      expect(ipManager.isValidCidr('192.168.1.0/33')).toBe(false);
      expect(ipManager.isValidCidr('256.256.256.256/24')).toBe(false);
      expect(ipManager.isValidCidr('192.168.1/24')).toBe(false);
      expect(ipManager.isValidCidr('not-an-ip/24')).toBe(false);
    });

    test('should handle single IPs (no CIDR)', () => {
      expect(ipManager.isValidCidr('192.168.1.1')).toBe(true);
      expect(ipManager.isValidCidr('10.0.0.1')).toBe(true);
      expect(ipManager.isValidCidr('256.256.256.256')).toBe(false);
    });
  });

  describe('IP Validation', () => {
    test('should validate correct IPv4 addresses', () => {
      expect(ipManager.isValidIP('192.168.1.1')).toBe(true);
      expect(ipManager.isValidIP('10.0.0.1')).toBe(true);
      expect(ipManager.isValidIP('172.16.0.1')).toBe(true);
      expect(ipManager.isValidIP('8.8.8.8')).toBe(true);
    });

    test('should reject invalid IPv4 addresses', () => {
      expect(ipManager.isValidIP('256.256.256.256')).toBe(false);
      expect(ipManager.isValidIP('192.168.1')).toBe(false);
      expect(ipManager.isValidIP('192.168.1.1.1')).toBe(false);
      expect(ipManager.isValidIP('not-an-ip')).toBe(false);
    });
  });

  describe('IP Management Operations', () => {
    test('should add IP to blacklist', async () => {
      mockDb.query.mockResolvedValueOnce({ lastID: 1 });

      const result = await ipManager.addIP('192.168.1.50', 'blacklist');

      expect(result.success).toBe(true);
      expect(mockDb.query).toHaveBeenCalledWith(
        'INSERT INTO ip_lists (ip, type, description, enabled) VALUES (?, ?, ?, ?)',
        ['192.168.1.50', 'blacklist', 'Added via API', 1]
      );
    });

    test('should add IP to whitelist with description', async () => {
      mockDb.query.mockResolvedValueOnce({ lastID: 2 });

      const result = await ipManager.addIP('203.0.113.10', 'whitelist', 'Trusted server');

      expect(result.success).toBe(true);
      expect(mockDb.query).toHaveBeenCalledWith(
        'INSERT INTO ip_lists (ip, type, description, enabled) VALUES (?, ?, ?, ?)',
        ['203.0.113.10', 'whitelist', 'Trusted server', 1]
      );
    });

    test('should reject invalid IP addresses', async () => {
      const result = await ipManager.addIP('invalid-ip', 'blacklist');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Invalid IP address or CIDR range');
    });

    test('should reject invalid list types', async () => {
      const result = await ipManager.addIP('192.168.1.60', 'graylist');

      expect(result.success).toBe(false);
      expect(result.error).toBe('Invalid list type. Must be "blacklist" or "whitelist"');
    });

    test('should remove IP from list', async () => {
      mockDb.query.mockResolvedValueOnce({ changes: 1 });

      const result = await ipManager.removeIP('192.168.1.70');

      expect(result.success).toBe(true);
      expect(mockDb.query).toHaveBeenCalledWith(
        'DELETE FROM ip_lists WHERE ip = ?',
        ['192.168.1.70']
      );
    });

    test('should handle removal of non-existent IP', async () => {
      mockDb.query.mockResolvedValueOnce({ changes: 0 });

      const result = await ipManager.removeIP('192.168.1.80');

      expect(result.success).toBe(false);
      expect(result.error).toBe('IP not found in lists');
    });
  });

  describe('List Retrieval', () => {
    test('should get all IP lists', async () => {
      const mockLists = [
        { id: 1, ip: '192.168.1.100', type: 'blacklist', description: 'Suspicious IP', enabled: 1 },
        { id: 2, ip: '203.0.113.1', type: 'whitelist', description: 'Trusted server', enabled: 1 }
      ];
      mockDb.query.mockResolvedValueOnce(mockLists);

      const result = await ipManager.getAllIPLists();

      expect(result).toEqual(mockLists);
      expect(mockDb.query).toHaveBeenCalledWith(
        'SELECT * FROM ip_lists ORDER BY type, ip'
      );
    });

    test('should get blacklist only', async () => {
      const mockBlacklist = [
        { id: 1, ip: '192.168.1.100', type: 'blacklist', description: 'Suspicious IP', enabled: 1 }
      ];
      mockDb.query.mockResolvedValueOnce(mockBlacklist);

      const result = await ipManager.getBlacklist();

      expect(result).toEqual(mockBlacklist);
      expect(mockDb.query).toHaveBeenCalledWith(
        'SELECT * FROM ip_lists WHERE type = "blacklist" ORDER BY ip'
      );
    });

    test('should get whitelist only', async () => {
      const mockWhitelist = [
        { id: 2, ip: '203.0.113.1', type: 'whitelist', description: 'Trusted server', enabled: 1 }
      ];
      mockDb.query.mockResolvedValueOnce(mockWhitelist);

      const result = await ipManager.getWhitelist();

      expect(result).toEqual(mockWhitelist);
      expect(mockDb.query).toHaveBeenCalledWith(
        'SELECT * FROM ip_lists WHERE type = "whitelist" ORDER BY ip'
      );
    });
  });

  describe('Cache Management', () => {
    test('should clear cache', () => {
      // Add some data to cache first
      ipManager.addToCache('192.168.1.1', { action: 'block', type: 'blacklist' });
      
      ipManager.clearCache();
      
      // Cache should be empty
      const stats = ipManager.getStats();
      expect(stats.cacheSize).toBe(0);
    });

    test('should provide statistics', () => {
      const stats = ipManager.getStats();
      
      expect(stats).toHaveProperty('blacklistCount');
      expect(stats).toHaveProperty('whitelistCount');
      expect(stats).toHaveProperty('cacheSize');
      expect(stats).toHaveProperty('lastUpdated');
    });
  });

  describe('Error Handling', () => {
    test('should handle database errors during IP addition', async () => {
      mockDb.query.mockRejectedValueOnce(new Error('Database constraint violation'));

      const result = await ipManager.addIP('192.168.1.90', 'blacklist');

      expect(result.success).toBe(false);
      expect(result.error).toContain('Database constraint violation');
    });

    test('should handle database errors during IP removal', async () => {
      mockDb.query.mockRejectedValueOnce(new Error('Database connection lost'));

      const result = await ipManager.removeIP('192.168.1.95');

      expect(result.success).toBe(false);
      expect(result.error).toContain('Database connection lost');
    });
  });

  describe('Bulk Operations', () => {
    test('should handle bulk IP addition', async () => {
      const ips = ['192.168.1.10', '192.168.1.11', '192.168.1.12'];
      mockDb.query.mockResolvedValue({ lastID: 1 });

      const results = await Promise.all(
        ips.map(ip => ipManager.addIP(ip, 'blacklist'))
      );

      expect(results.every(r => r.success)).toBe(true);
      expect(mockDb.query).toHaveBeenCalledTimes(3);
    });

    test('should handle mixed results in bulk operations', async () => {
      const validIP = '192.168.1.20';
      const invalidIP = 'invalid-ip';
      
      mockDb.query.mockResolvedValueOnce({ lastID: 1 });

      const results = await Promise.all([
        ipManager.addIP(validIP, 'blacklist'),
        ipManager.addIP(invalidIP, 'blacklist')
      ]);

      expect(results[0].success).toBe(true);
      expect(results[1].success).toBe(false);
    });
  });
});