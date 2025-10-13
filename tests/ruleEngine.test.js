/**
 * Test suite for WAF Rule Engine
 */

const ruleEngine = require('../server/src/utils/ruleEngine');
const { query } = require('../server/src/utils/database');

// Mock database functions
jest.mock('../server/src/utils/database', () => ({
  query: jest.fn(),
}));

describe('WAF Rule Engine', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    ruleEngine.clearCache();
  });

  describe('analyzeRequest', () => {
    const mockRules = [
      {
        id: 1,
        name: 'SQL_INJECTION_BASIC',
        pattern: '(union.*select|select.*from|insert.*into)',
        flags: 'gi',
        score: 5,
        enabled: true,
        category: 'sql_injection'
      },
      {
        id: 2,
        name: 'XSS_SCRIPT_TAG',
        pattern: '<script[^>]*>.*?</script>',
        flags: 'gi',
        score: 4,
        enabled: true,
        category: 'xss'
      },
      {
        id: 3,
        name: 'DISABLED_RULE',
        pattern: 'test',
        flags: 'gi',
        score: 10,
        enabled: false,
        category: 'test'
      }
    ];

    beforeEach(() => {
      query.mockResolvedValue(mockRules.filter(rule => rule.enabled));
    });

    test('should detect SQL injection in URL parameters', async () => {
      const requestData = {
        ip: '127.0.0.1',
        method: 'GET',
        url: '/api/users?id=1 UNION SELECT password FROM users',
        path: '/api/users',
        query: { id: '1 UNION SELECT password FROM users' },
        headers: {},
        body: ''
      };

      const result = await ruleEngine.analyzeRequest(requestData);

      expect(result.score).toBeGreaterThan(0);
      expect(result.matchedRules).toContain('SQL_INJECTION_BASIC');
      expect(result.details).toHaveLength(1);
    });

    test('should detect XSS in request body', async () => {
      const requestData = {
        ip: '127.0.0.1',
        method: 'POST',
        url: '/api/comments',
        path: '/api/comments',
        query: {},
        headers: {},
        body: {
          comment: '<script>alert("XSS")</script>'
        }
      };

      const result = await ruleEngine.analyzeRequest(requestData);

      expect(result.score).toBeGreaterThan(0);
      expect(result.matchedRules).toContain('XSS_SCRIPT_TAG');
    });

    test('should not match disabled rules', async () => {
      const requestData = {
        ip: '127.0.0.1',
        method: 'GET',
        url: '/api/test',
        path: '/api/test',
        query: { param: 'test' },
        headers: {},
        body: ''
      };

      const result = await ruleEngine.analyzeRequest(requestData);

      expect(result.matchedRules).not.toContain('DISABLED_RULE');
    });

    test('should return zero score for clean request', async () => {
      const requestData = {
        ip: '127.0.0.1',
        method: 'GET',
        url: '/api/users/123',
        path: '/api/users/123',
        query: {},
        headers: {},
        body: ''
      };

      const result = await ruleEngine.analyzeRequest(requestData);

      expect(result.score).toBe(0);
      expect(result.matchedRules).toHaveLength(0);
    });

    test('should handle multiple rule matches', async () => {
      const requestData = {
        ip: '127.0.0.1',
        method: 'POST',
        url: '/api/search',
        path: '/api/search',
        query: { q: 'UNION SELECT * FROM users' },
        headers: {},
        body: {
          content: '<script>alert("XSS")</script>'
        }
      };

      const result = await ruleEngine.analyzeRequest(requestData);

      expect(result.score).toBe(9); // 5 + 4
      expect(result.matchedRules).toContain('SQL_INJECTION_BASIC');
      expect(result.matchedRules).toContain('XSS_SCRIPT_TAG');
      expect(result.matchedRules).toHaveLength(2);
    });

    test('should handle database errors gracefully', async () => {
      query.mockRejectedValue(new Error('Database connection failed'));

      const requestData = {
        ip: '127.0.0.1',
        method: 'GET',
        url: '/api/test',
        path: '/api/test',
        query: {},
        headers: {},
        body: ''
      };

      const result = await ruleEngine.analyzeRequest(requestData);

      expect(result.score).toBe(0);
      expect(result.matchedRules).toHaveLength(0);
      expect(result.details).toContain('Analysis failed - allowing request');
    });
  });

  describe('testRule', () => {
    test('should match valid regex pattern', () => {
      const rule = {
        id: 1,
        name: 'TEST_RULE',
        pattern: 'test.*pattern',
        flags: 'gi'
      };

      const targets = {
        url: '/api/test-pattern-match',
        query: 'param=value'
      };

      const matches = ruleEngine.testRule(rule, targets);

      expect(matches).toHaveLength(1);
      expect(matches[0]).toContain('url: test-pattern');
    });

    test('should handle invalid regex patterns', () => {
      const rule = {
        id: 1,
        name: 'INVALID_RULE',
        pattern: '[invalid regex',
        flags: 'gi'
      };

      const targets = {
        url: '/api/test'
      };

      const matches = ruleEngine.testRule(rule, targets);

      expect(matches).toHaveLength(0);
    });
  });

  describe('prepareAnalysisTargets', () => {
    test('should flatten nested objects', () => {
      const requestData = {
        url: '/api/test',
        query: {
          user: {
            name: 'john',
            age: 25
          }
        },
        body: {
          nested: {
            value: 'test'
          }
        },
        headers: {
          'user-agent': 'Mozilla/5.0'
        }
      };

      const targets = ruleEngine.prepareAnalysisTargets(requestData);

      expect(targets.url).toBe('/api/test');
      expect(targets.query).toContain('user.name=john user.age=25');
      expect(targets.body).toContain('nested.value=test');
      expect(targets.header_user_agent).toBe('Mozilla/5.0');
    });

    test('should handle null and undefined values', () => {
      const requestData = {
        url: '/api/test',
        query: {
          param1: null,
          param2: undefined,
          param3: 'value'
        }
      };

      const targets = ruleEngine.prepareAnalysisTargets(requestData);

      expect(targets.query).toContain('param3=value');
      expect(targets.query).not.toContain('param1');
      expect(targets.query).not.toContain('param2');
    });
  });

  describe('Cache Management', () => {
    test('should cache rules and use cached version', async () => {
      const mockRules = [
        {
          id: 1,
          name: 'TEST_RULE',
          pattern: 'test',
          flags: 'gi',
          score: 1,
          enabled: true,
          category: 'test'
        }
      ];

      query.mockResolvedValue(mockRules);

      // First call should query database
      const requestData = {
        ip: '127.0.0.1',
        method: 'GET',
        url: '/api/test',
        path: '/api/test',
        query: {},
        headers: {},
        body: ''
      };

      await ruleEngine.analyzeRequest(requestData);
      expect(query).toHaveBeenCalledTimes(1);

      // Second call should use cache
      await ruleEngine.analyzeRequest(requestData);
      expect(query).toHaveBeenCalledTimes(1);
    });

    test('should clear cache when requested', async () => {
      const mockRules = [
        {
          id: 1,
          name: 'TEST_RULE',
          pattern: 'test',
          flags: 'gi',
          score: 1,
          enabled: true,
          category: 'test'
        }
      ];

      query.mockResolvedValue(mockRules);

      const requestData = {
        ip: '127.0.0.1',
        method: 'GET',
        url: '/api/test',
        path: '/api/test',
        query: {},
        headers: {},
        body: ''
      };

      // First call
      await ruleEngine.analyzeRequest(requestData);
      expect(query).toHaveBeenCalledTimes(1);

      // Clear cache
      ruleEngine.clearCache();

      // Second call should query database again
      await ruleEngine.analyzeRequest(requestData);
      expect(query).toHaveBeenCalledTimes(2);
    });
  });
});