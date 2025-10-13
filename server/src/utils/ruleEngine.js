/**
 * WAF Rule Engine
 * 
 * Analyzes requests against signature-based detection rules
 * Supports regex patterns for SQLi, XSS, LFI, and other attacks
 */

const { getRules } = require('./database');
const logger = require('./logger');

class RuleEngine {
  constructor() {
    this.rulesCache = new Map();
    this.cacheExpiry = 5 * 60 * 1000; // 5 minutes
    this.lastCacheUpdate = 0;
  }

  /**
   * Analyze request against all active rules
   */
  async analyzeRequest(requestData) {
    try {
      const rules = await this.getCachedRules();
      const results = {
        score: 0,
        matchedRules: [],
        details: [],
        ruleMatches: []
      };

      // Prepare request content for analysis
      const analysisTargets = this.prepareAnalysisTargets(requestData);

      // Test each rule against the request
      for (const rule of rules) {
        if (!rule.enabled) continue;

        const matches = this.testRule(rule, analysisTargets);
        if (matches.length > 0) {
          results.score += rule.score || 1;
          results.matchedRules.push(rule.name);
          results.details.push(`Rule '${rule.name}' matched: ${matches.join(', ')}`);
          results.ruleMatches.push({
            rule: rule.name,
            matches: matches,
            score: rule.score || 1,
            category: rule.category
          });
        }
      }

      return results;
    } catch (error) {
      logger.error('Rule engine analysis error:', error);
      return {
        score: 0,
        matchedRules: [],
        details: ['Analysis failed - allowing request'],
        ruleMatches: []
      };
    }
  }

  /**
   * Test a single rule against analysis targets
   */
  testRule(rule, targets) {
    const matches = [];
    
    try {
      const regex = new RegExp(rule.pattern, rule.flags || 'gi');
      
      for (const [targetName, content] of Object.entries(targets)) {
        if (typeof content !== 'string') continue;
        
        const ruleMatches = content.match(regex);
        if (ruleMatches) {
          matches.push(`${targetName}: ${ruleMatches.join(', ')}`);
        }
      }
    } catch (error) {
      logger.warn(`Invalid regex in rule '${rule.name}':`, error.message);
    }
    
    return matches;
  }

  /**
   * Prepare request data for analysis
   */
  prepareAnalysisTargets(requestData) {
    const targets = {};
    
    // URL components
    targets.url = requestData.url || '';
    targets.path = requestData.path || '';
    
    // Query parameters
    if (requestData.query && typeof requestData.query === 'object') {
      targets.query = this.flattenObject(requestData.query);
    }
    
    // POST body
    if (requestData.body) {
      if (typeof requestData.body === 'string') {
        targets.body = requestData.body;
      } else if (typeof requestData.body === 'object') {
        targets.body = this.flattenObject(requestData.body);
      }
    }
    
    // Headers (selected ones)
    if (requestData.headers) {
      const suspiciousHeaders = [
        'user-agent', 'referer', 'x-forwarded-for', 
        'x-real-ip', 'x-originating-ip', 'cookie'
      ];
      
      for (const header of suspiciousHeaders) {
        if (requestData.headers[header] && requestData.headers[header] !== '[REDACTED]') {
          targets[`header_${header}`] = requestData.headers[header];
        }
      }
    }
    
    return targets;
  }

  /**
   * Flatten nested objects into strings for analysis
   */
  flattenObject(obj, prefix = '') {
    let result = '';
    
    for (const [key, value] of Object.entries(obj)) {
      if (value === null || value === undefined) continue;
      
      if (typeof value === 'object') {
        result += this.flattenObject(value, `${prefix}${key}.`);
      } else {
        result += `${prefix}${key}=${String(value)} `;
      }
    }
    
    return result;
  }

  /**
   * Get rules with caching
   */
  async getCachedRules() {
    const now = Date.now();
    
    if (now - this.lastCacheUpdate > this.cacheExpiry || this.rulesCache.size === 0) {
      try {
        const rules = await getRules();
        this.rulesCache.clear();
        rules.forEach(rule => {
          this.rulesCache.set(rule.id, rule);
        });
        this.lastCacheUpdate = now;
        
        logger.debug(`Rules cache updated: ${rules.length} rules loaded`);
      } catch (error) {
        logger.error('Failed to load rules:', error);
        // Return empty array if we can't load rules
        return [];
      }
    }
    
    return Array.from(this.rulesCache.values());
  }

  /**
   * Clear rules cache (for testing or manual refresh)
   */
  clearCache() {
    this.rulesCache.clear();
    this.lastCacheUpdate = 0;
  }
}

// Export singleton instance
module.exports = new RuleEngine();