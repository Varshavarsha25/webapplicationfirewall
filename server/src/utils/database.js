/**
 * Database Utility
 * 
 * Handles database initialization, migrations, and common queries
 * Supports both SQLite and PostgreSQL
 */

const sqlite3 = require('sqlite3').verbose();
const { Client: PgClient } = require('pg');
const path = require('path');
const fs = require('fs').promises;
const logger = require('./logger');

class Database {
  constructor() {
    this.db = null;
    this.dbType = process.env.DATABASE_TYPE || 'sqlite';
    this.isInitialized = false;
  }

  /**
   * Initialize database connection
   */
  async initialize() {
    try {
      if (this.dbType === 'sqlite') {
        await this.initializeSQLite();
      } else if (this.dbType === 'postgresql') {
        await this.initializePostgreSQL();
      } else {
        throw new Error(`Unsupported database type: ${this.dbType}`);
      }

      await this.runMigrations();
      await this.seedDefaultData();
      this.isInitialized = true;
      
      logger.startup('Database initialized successfully', { 
        type: this.dbType,
        migrated: true,
        seeded: true
      });
      
    } catch (error) {
      logger.error('Database initialization failed:', error);
      throw error;
    }
  }

  /**
   * Initialize SQLite database
   */
  async initializeSQLite() {
    const dbPath = process.env.SQLITE_PATH || './data/waf.db';
    const dbDir = path.dirname(dbPath);
    
    // Create data directory if it doesn't exist
    try {
      await fs.mkdir(dbDir, { recursive: true });
    } catch (error) {
      // Directory might already exist
    }

    return new Promise((resolve, reject) => {
      this.db = new sqlite3.Database(dbPath, (error) => {
        if (error) {
          reject(error);
        } else {
          logger.info(`Connected to SQLite database: ${dbPath}`);
          resolve();
        }
      });
    });
  }

  /**
   * Initialize PostgreSQL database
   */
  async initializePostgreSQL() {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error('DATABASE_URL is required for PostgreSQL');
    }

    this.db = new PgClient({ connectionString });
    await this.db.connect();
    logger.info('Connected to PostgreSQL database');
  }

  /**
   * Run database migrations
   */
  async runMigrations() {
    const migrations = [
      this.createAdminUsersTable,
      this.createRulesTable,
      this.createIpListsTable,
      this.createSecurityLogsTable,
      this.createIndexes
    ];

    for (const migration of migrations) {
      await migration.call(this);
    }

    logger.info('Database migrations completed');
  }

  /**
   * Create admin_users table
   */
  async createAdminUsersTable() {
    const sql = this.dbType === 'sqlite' ? `
      CREATE TABLE IF NOT EXISTS admin_users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username VARCHAR(50) UNIQUE NOT NULL,
        email VARCHAR(100) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        is_active BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        last_login DATETIME
      )
    ` : `
      CREATE TABLE IF NOT EXISTS admin_users (
        id SERIAL PRIMARY KEY,
        username VARCHAR(50) UNIQUE NOT NULL,
        email VARCHAR(100) UNIQUE NOT NULL,
        password_hash VARCHAR(255) NOT NULL,
        is_active BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        last_login TIMESTAMP
      )
    `;

    await this.query(sql);
  }

  /**
   * Create rules table
   */
  async createRulesTable() {
    const sql = this.dbType === 'sqlite' ? `
      CREATE TABLE IF NOT EXISTS rules (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name VARCHAR(100) NOT NULL,
        description TEXT,
        category VARCHAR(50) NOT NULL,
        pattern TEXT NOT NULL,
        flags VARCHAR(10) DEFAULT 'gi',
        score INTEGER DEFAULT 1,
        enabled BOOLEAN DEFAULT 1,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        updated_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        created_by VARCHAR(50)
      )
    ` : `
      CREATE TABLE IF NOT EXISTS rules (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100) NOT NULL,
        description TEXT,
        category VARCHAR(50) NOT NULL,
        pattern TEXT NOT NULL,
        flags VARCHAR(10) DEFAULT 'gi',
        score INTEGER DEFAULT 1,
        enabled BOOLEAN DEFAULT TRUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_by VARCHAR(50)
      )
    `;

    await this.query(sql);
  }

  /**
   * Create ip_lists table
   */
  async createIpListsTable() {
    const sql = this.dbType === 'sqlite' ? `
      CREATE TABLE IF NOT EXISTS ip_lists (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        ip VARCHAR(45) NOT NULL,
        list_type VARCHAR(20) NOT NULL CHECK (list_type IN ('blocked', 'allowed')),
        reason TEXT,
        expires_at DATETIME,
        created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
        created_by VARCHAR(50)
      )
    ` : `
      CREATE TABLE IF NOT EXISTS ip_lists (
        id SERIAL PRIMARY KEY,
        ip VARCHAR(45) NOT NULL,
        list_type VARCHAR(20) NOT NULL CHECK (list_type IN ('blocked', 'allowed')),
        reason TEXT,
        expires_at TIMESTAMP,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        created_by VARCHAR(50)
      )
    `;

    await this.query(sql);
  }

  /**
   * Create security_logs table
   */
  async createSecurityLogsTable() {
    const sql = this.dbType === 'sqlite' ? `
      CREATE TABLE IF NOT EXISTS security_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        timestamp DATETIME NOT NULL,
        src_ip VARCHAR(45) NOT NULL,
        method VARCHAR(10) NOT NULL,
        path TEXT NOT NULL,
        user_agent TEXT,
        headers TEXT,
        query TEXT,
        body TEXT,
        action VARCHAR(20) NOT NULL,
        reason TEXT,
        details TEXT,
        score INTEGER DEFAULT 0,
        matched_rules TEXT,
        blocked BOOLEAN DEFAULT 0,
        processing_time INTEGER
      )
    ` : `
      CREATE TABLE IF NOT EXISTS security_logs (
        id SERIAL PRIMARY KEY,
        timestamp TIMESTAMP NOT NULL,
        src_ip VARCHAR(45) NOT NULL,
        method VARCHAR(10) NOT NULL,
        path TEXT NOT NULL,
        user_agent TEXT,
        headers TEXT,
        query TEXT,
        body TEXT,
        action VARCHAR(20) NOT NULL,
        reason TEXT,
        details TEXT,
        score INTEGER DEFAULT 0,
        matched_rules TEXT,
        blocked BOOLEAN DEFAULT FALSE,
        processing_time INTEGER
      )
    `;

    await this.query(sql);
  }

  /**
   * Create database indexes
   */
  async createIndexes() {
    const indexes = [
      'CREATE INDEX IF NOT EXISTS idx_security_logs_timestamp ON security_logs(timestamp)',
      'CREATE INDEX IF NOT EXISTS idx_security_logs_src_ip ON security_logs(src_ip)',
      'CREATE INDEX IF NOT EXISTS idx_security_logs_action ON security_logs(action)',
      'CREATE INDEX IF NOT EXISTS idx_security_logs_blocked ON security_logs(blocked)',
      'CREATE INDEX IF NOT EXISTS idx_ip_lists_ip ON ip_lists(ip)',
      'CREATE INDEX IF NOT EXISTS idx_ip_lists_type ON ip_lists(list_type)',
      'CREATE INDEX IF NOT EXISTS idx_rules_enabled ON rules(enabled)',
      'CREATE INDEX IF NOT EXISTS idx_rules_category ON rules(category)'
    ];

    for (const indexSql of indexes) {
      try {
        await this.query(indexSql);
      } catch (error) {
        // Index might already exist
        logger.debug(`Index creation skipped: ${error.message}`);
      }
    }
  }

  /**
   * Seed default data
   */
  async seedDefaultData() {
    await this.seedDefaultAdmin();
    await this.seedDefaultRules();
    await this.seedDefaultIpLists();
  }

  /**
   * Seed default admin user
   */
  async seedDefaultAdmin() {
    try {
      const existingAdmin = await this.query(
        'SELECT id FROM admin_users WHERE username = ?',
        ['admin']
      );

      if (existingAdmin.length === 0) {
        const bcrypt = require('bcryptjs');
        const hashedPassword = await bcrypt.hash(
          process.env.ADMIN_PASSWORD || 'admin123',
          12
        );

        await this.query(`
          INSERT INTO admin_users (username, email, password_hash)
          VALUES (?, ?, ?)
        `, [
          process.env.ADMIN_USERNAME || 'admin',
          process.env.ADMIN_EMAIL || 'admin@waf.local',
          hashedPassword
        ]);

        logger.info('Default admin user created');
      }
    } catch (error) {
      logger.warn('Failed to seed default admin:', error.message);
    }
  }

  /**
   * Seed default WAF rules
   */
  async seedDefaultRules() {
    const defaultRules = [
      {
        name: 'SQL_INJECTION_BASIC',
        description: 'Detects basic SQL injection patterns',
        category: 'sql_injection',
        pattern: '(union.*select|select.*from|insert.*into|delete.*from|drop.*table|exec.*sp_|xp_cmdshell)',
        score: 5
      },
      {
        name: 'XSS_SCRIPT_TAG',
        description: 'Detects XSS via script tags',
        category: 'xss',
        pattern: '<script[^>]*>.*?</script>',
        score: 4
      },
      {
        name: 'XSS_EVENT_HANDLERS',
        description: 'Detects XSS via event handlers',
        category: 'xss',
        pattern: '(onload|onerror|onclick|onmouseover|onfocus)\\s*=',
        score: 3
      },
      {
        name: 'LFI_PATH_TRAVERSAL',
        description: 'Detects Local File Inclusion attempts',
        category: 'lfi',
        pattern: '(\\.\\.[\\/\\\\]|[\\/\\\\]etc[\\/\\\\]passwd|[\\/\\\\]proc[\\/\\\\])',
        score: 4
      },
      {
        name: 'COMMAND_INJECTION',
        description: 'Detects command injection attempts',
        category: 'command_injection',
        pattern: '(;\\s*(rm|cat|ls|ps|kill|nc|telnet|wget|curl)\\s|\\|\\s*(rm|cat|ls|ps))',
        score: 5
      }
    ];

    for (const rule of defaultRules) {
      try {
        const existing = await this.query(
          'SELECT id FROM rules WHERE name = ?',
          [rule.name]
        );

        if (existing.length === 0) {
          await this.query(`
            INSERT INTO rules (name, description, category, pattern, score, created_by)
            VALUES (?, ?, ?, ?, ?, ?)
          `, [
            rule.name,
            rule.description,
            rule.category,
            rule.pattern,
            rule.score,
            'system'
          ]);
        }
      } catch (error) {
        logger.warn(`Failed to seed rule ${rule.name}:`, error.message);
      }
    }

    logger.info('Default WAF rules seeded');
  }

  /**
   * Seed default IP lists
   */
  async seedDefaultIpLists() {
    // Add localhost to allowed list
    const allowedIps = ['127.0.0.1', '::1'];
    
    for (const ip of allowedIps) {
      try {
        const existing = await this.query(
          'SELECT id FROM ip_lists WHERE ip = ? AND list_type = ?',
          [ip, 'allowed']
        );

        if (existing.length === 0) {
          await this.query(`
            INSERT INTO ip_lists (ip, list_type, reason, created_by)
            VALUES (?, ?, ?, ?)
          `, [ip, 'allowed', 'System default localhost', 'system']);
        }
      } catch (error) {
        logger.warn(`Failed to seed IP ${ip}:`, error.message);
      }
    }
  }

  /**
   * Execute SQL query
   */
  async query(sql, params = []) {
    if (!this.db) {
      throw new Error('Database not initialized');
    }

    if (this.dbType === 'sqlite') {
      return new Promise((resolve, reject) => {
        const method = sql.trim().toLowerCase().startsWith('select') ? 'all' : 'run';
        
        this.db[method](sql, params, function(error, result) {
          if (error) {
            reject(error);
          } else {
            resolve(method === 'all' ? result : { changes: this.changes, lastID: this.lastID });
          }
        });
      });
    } else {
      // PostgreSQL
      const result = await this.db.query(sql, params);
      return result.rows;
    }
  }

  /**
   * Close database connection
   */
  async close() {
    if (this.db) {
      if (this.dbType === 'sqlite') {
        return new Promise((resolve) => {
          this.db.close(resolve);
        });
      } else {
        await this.db.end();
      }
    }
  }
}

// Create singleton instance
const database = new Database();

// Export convenience functions
const initializeDatabase = () => database.initialize();
const query = (sql, params) => database.query(sql, params);
const closeDatabase = () => database.close();

// Specific query functions for WAF components
const getRules = async () => {
  return await query('SELECT * FROM rules WHERE enabled = ?', [true]);
};

const getBlockedIps = async () => {
  return await query(`
    SELECT * FROM ip_lists 
    WHERE list_type = ? AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
  `, ['blocked']);
};

const getAllowedIps = async () => {
  return await query(`
    SELECT * FROM ip_lists 
    WHERE list_type = ? AND (expires_at IS NULL OR expires_at > CURRENT_TIMESTAMP)
  `, ['allowed']);
};

const logSecurityEventToDb = async (eventData) => {
  return await query(`
    INSERT INTO security_logs (
      timestamp, src_ip, method, path, user_agent, headers, query, body,
      action, reason, details, score, matched_rules, blocked, processing_time
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `, [
    eventData.timestamp,
    eventData.srcIp,
    eventData.method,
    eventData.path,
    eventData.userAgent,
    eventData.headers,
    eventData.query,
    eventData.body,
    eventData.action,
    eventData.reason,
    eventData.details,
    eventData.score,
    eventData.matchedRules,
    eventData.blocked,
    eventData.processingTime
  ]);
};

const getSecurityLogs = async (limit = 100, offset = 0, filters = {}) => {
  let sql = 'SELECT * FROM security_logs';
  let params = [];
  const conditions = [];

  if (filters.ip) {
    conditions.push('src_ip = ?');
    params.push(filters.ip);
  }

  if (filters.action) {
    conditions.push('action = ?');
    params.push(filters.action);
  }

  if (filters.blocked !== undefined) {
    conditions.push('blocked = ?');
    params.push(filters.blocked);
  }

  if (filters.startDate) {
    conditions.push('timestamp >= ?');
    params.push(filters.startDate);
  }

  if (filters.endDate) {
    conditions.push('timestamp <= ?');
    params.push(filters.endDate);
  }

  if (conditions.length > 0) {
    sql += ' WHERE ' + conditions.join(' AND ');
  }

  sql += ' ORDER BY timestamp DESC';
  
  if (limit) {
    sql += ' LIMIT ?';
    params.push(limit);
  }

  if (offset) {
    sql += ' OFFSET ?';
    params.push(offset);
  }

  return await query(sql, params);
};

module.exports = {
  initializeDatabase,
  query,
  closeDatabase,
  getRules,
  getBlockedIps,
  getAllowedIps,
  logSecurityEventToDb,
  getSecurityLogs,
  database
};