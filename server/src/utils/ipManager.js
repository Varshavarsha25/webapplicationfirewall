/**
 * WAF IP Manager
 * 
 * Manages IP allow/deny lists and IP-based blocking
 */

const { getBlockedIps, getAllowedIps } = require('./database');
const logger = require('./logger');

class IpManager {
  constructor() {
    this.blockedIpsCache = new Set();
    this.allowedIpsCache = new Set();
    this.cacheExpiry = 2 * 60 * 1000; // 2 minutes
    this.lastCacheUpdate = 0;
  }

  /**
   * Check if an IP should be blocked or allowed
   */
  async checkIp(ip) {
    try {
      await this.updateCacheIfNeeded();
      
      // Check if IP is explicitly allowed (whitelist takes precedence)
      if (this.isIpInList(ip, this.allowedIpsCache)) {
        return {
          action: 'allow',
          reason: 'IP is whitelisted',
          list: 'allowed'
        };
      }
      
      // Check if IP is blocked
      if (this.isIpInList(ip, this.blockedIpsCache)) {
        return {
          action: 'block',
          reason: 'IP is blacklisted',
          list: 'blocked'
        };
      }
      
      // Check localhost/private IPs
      if (this.isLocalhost(ip) || this.isPrivateIp(ip)) {
        return {
          action: 'allow',
          reason: 'Local/private IP',
          list: 'system_allowed'
        };
      }
      
      // Default allow
      return {
        action: 'allow',
        reason: 'IP not in any list',
        list: 'default'
      };
      
    } catch (error) {
      logger.error('IP check failed:', error);
      // In case of error, allow the request
      return {
        action: 'allow',
        reason: 'IP check failed - allowing by default',
        error: error.message
      };
    }
  }

  /**
   * Check if IP matches any entry in the given list
   */
  isIpInList(ip, ipList) {
    for (const listEntry of ipList) {
      if (this.matchesIpPattern(ip, listEntry)) {
        return true;
      }
    }
    return false;
  }

  /**
   * Check if IP matches a pattern (supports CIDR, wildcards, etc.)
   */
  matchesIpPattern(ip, pattern) {
    // Exact match
    if (ip === pattern) {
      return true;
    }
    
    // CIDR notation support (basic)
    if (pattern.includes('/')) {
      return this.matchesCidr(ip, pattern);
    }
    
    // Wildcard support (e.g., 192.168.1.*)
    if (pattern.includes('*')) {
      const regexPattern = pattern.replace(/\./g, '\\.').replace(/\*/g, '.*');
      const regex = new RegExp(`^${regexPattern}$`);
      return regex.test(ip);
    }
    
    return false;
  }

  /**
   * Basic CIDR matching
   */
  matchesCidr(ip, cidr) {
    try {
      const [network, prefixLength] = cidr.split('/');
      const prefix = parseInt(prefixLength, 10);
      
      // Convert IPs to integers for comparison
      const ipInt = this.ipToInt(ip);
      const networkInt = this.ipToInt(network);
      
      // Create subnet mask
      const mask = (0xffffffff << (32 - prefix)) >>> 0;
      
      return (ipInt & mask) === (networkInt & mask);
    } catch (error) {
      logger.warn(`Invalid CIDR pattern: ${cidr}`, error);
      return false;
    }
  }

  /**
   * Convert IP address to integer
   */
  ipToInt(ip) {
    return ip.split('.').reduce((acc, octet) => (acc << 8) + parseInt(octet, 10), 0) >>> 0;
  }

  /**
   * Check if IP is localhost
   */
  isLocalhost(ip) {
    const localhostIps = ['127.0.0.1', '::1', 'localhost'];
    return localhostIps.includes(ip);
  }

  /**
   * Check if IP is in private range
   */
  isPrivateIp(ip) {
    // IPv4 private ranges
    const privateRanges = [
      { start: this.ipToInt('10.0.0.0'), end: this.ipToInt('10.255.255.255') },
      { start: this.ipToInt('172.16.0.0'), end: this.ipToInt('172.31.255.255') },
      { start: this.ipToInt('192.168.0.0'), end: this.ipToInt('192.168.255.255') }
    ];
    
    try {
      const ipInt = this.ipToInt(ip);
      return privateRanges.some(range => ipInt >= range.start && ipInt <= range.end);
    } catch (error) {
      // Might be IPv6 or invalid IP
      return false;
    }
  }

  /**
   * Update cache if needed
   */
  async updateCacheIfNeeded() {
    const now = Date.now();
    
    if (now - this.lastCacheUpdate > this.cacheExpiry) {
      try {
        // Load blocked IPs
        const blockedIps = await getBlockedIps();
        this.blockedIpsCache.clear();
        blockedIps.forEach(entry => {
          this.blockedIpsCache.add(entry.ip);
        });
        
        // Load allowed IPs
        const allowedIps = await getAllowedIps();
        this.allowedIpsCache.clear();
        allowedIps.forEach(entry => {
          this.allowedIpsCache.add(entry.ip);
        });
        
        // Add system allowed IPs from environment
        const systemAllowed = (process.env.ALLOWED_IPS || '').split(',').filter(ip => ip.trim());
        systemAllowed.forEach(ip => {
          this.allowedIpsCache.add(ip.trim());
        });
        
        this.lastCacheUpdate = now;
        
        logger.debug(`IP cache updated: ${this.blockedIpsCache.size} blocked, ${this.allowedIpsCache.size} allowed`);
        
      } catch (error) {
        logger.error('Failed to update IP cache:', error);
      }
    }
  }

  /**
   * Get IP statistics
   */
  async getIpStats() {
    await this.updateCacheIfNeeded();
    
    return {
      blockedCount: this.blockedIpsCache.size,
      allowedCount: this.allowedIpsCache.size,
      lastUpdate: new Date(this.lastCacheUpdate).toISOString(),
      cacheExpiry: this.cacheExpiry
    };
  }

  /**
   * Clear cache (for testing or manual refresh)
   */
  clearCache() {
    this.blockedIpsCache.clear();
    this.allowedIpsCache.clear();
    this.lastCacheUpdate = 0;
  }

  /**
   * Add IP to blocked list (runtime only, doesn't persist)
   */
  addToBlockedCache(ip) {
    this.blockedIpsCache.add(ip);
    logger.info(`IP ${ip} added to runtime blocked cache`);
  }

  /**
   * Remove IP from blocked list (runtime only)
   */
  removeFromBlockedCache(ip) {
    this.blockedIpsCache.delete(ip);
    logger.info(`IP ${ip} removed from runtime blocked cache`);
  }

  /**
   * Check if IP is currently blocked in cache
   */
  isBlockedInCache(ip) {
    return this.isIpInList(ip, this.blockedIpsCache);
  }

  /**
   * Check if IP is currently allowed in cache
   */
  isAllowedInCache(ip) {
    return this.isIpInList(ip, this.allowedIpsCache);
  }
}

// Export singleton instance
module.exports = new IpManager();