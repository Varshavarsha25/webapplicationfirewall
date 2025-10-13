/**
 * Authentication Routes
 * 
 * Handles admin login/logout and JWT token management
 */

const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const { body, validationResult } = require('express-validator');
const { query } = require('../utils/database');
const logger = require('../utils/logger');
const { logAdminAction } = require('../utils/securityLogger');

const router = express.Router();

/**
 * Admin login
 */
router.post('/login', [
  body('username').trim().isLength({ min: 1 }).withMessage('Username is required'),
  body('password').isLength({ min: 1 }).withMessage('Password is required')
], async (req, res) => {
  try {
    // Validate input
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const { username, password } = req.body;
    const clientIp = req.ip || req.connection.remoteAddress;

    // Find admin user
    const users = await query(
      'SELECT id, username, email, password_hash, is_active FROM admin_users WHERE username = ?',
      [username]
    );

    if (users.length === 0) {
      logger.warn('Admin login attempt with invalid username', {
        username,
        ip: clientIp
      });
      
      return res.status(401).json({
        error: 'Invalid credentials'
      });
    }

    const user = users[0];

    // Check if user is active
    if (!user.is_active) {
      logger.warn('Admin login attempt for inactive user', {
        username,
        ip: clientIp
      });
      
      return res.status(401).json({
        error: 'Account is inactive'
      });
    }

    // Verify password
    const isValidPassword = await bcrypt.compare(password, user.password_hash);
    if (!isValidPassword) {
      logger.warn('Admin login attempt with invalid password', {
        username,
        ip: clientIp
      });
      
      return res.status(401).json({
        error: 'Invalid credentials'
      });
    }

    // Update last login
    await query(
      'UPDATE admin_users SET last_login = CURRENT_TIMESTAMP WHERE id = ?',
      [user.id]
    );

    // Generate JWT token
    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        email: user.email
      },
      process.env.JWT_SECRET || 'default-secret-change-me',
      {
        expiresIn: process.env.JWT_EXPIRES_IN || '24h'
      }
    );

    // Log successful login
    logger.info('Admin login successful', {
      username,
      ip: clientIp
    });

    await logAdminAction(username, 'login', 'system', {
      ip: clientIp,
      success: true
    });

    res.json({
      message: 'Login successful',
      user: {
        id: user.id,
        username: user.username,
        email: user.email
      },
      token
    });

  } catch (error) {
    logger.error('Admin login error:', error);
    res.status(500).json({
      error: 'Internal server error'
    });
  }
});

/**
 * Admin logout
 */
router.post('/logout', authenticateToken, async (req, res) => {
  try {
    const username = req.user.username;
    const clientIp = req.ip || req.connection.remoteAddress;

    // Log logout
    logger.info('Admin logout', {
      username,
      ip: clientIp
    });

    await logAdminAction(username, 'logout', 'system', {
      ip: clientIp
    });

    res.json({
      message: 'Logout successful'
    });

  } catch (error) {
    logger.error('Admin logout error:', error);
    res.status(500).json({
      error: 'Internal server error'
    });
  }
});

/**
 * Verify token and get user info
 */
router.get('/me', authenticateToken, async (req, res) => {
  try {
    // Get fresh user data
    const users = await query(
      'SELECT id, username, email, is_active, created_at, last_login FROM admin_users WHERE id = ?',
      [req.user.id]
    );

    if (users.length === 0 || !users[0].is_active) {
      return res.status(401).json({
        error: 'User not found or inactive'
      });
    }

    const user = users[0];
    res.json({
      user: {
        id: user.id,
        username: user.username,
        email: user.email,
        created_at: user.created_at,
        last_login: user.last_login
      }
    });

  } catch (error) {
    logger.error('Get user info error:', error);
    res.status(500).json({
      error: 'Internal server error'
    });
  }
});

/**
 * Change password
 */
router.post('/change-password', [
  authenticateToken,
  body('currentPassword').isLength({ min: 1 }).withMessage('Current password is required'),
  body('newPassword').isLength({ min: 6 }).withMessage('New password must be at least 6 characters')
], async (req, res) => {
  try {
    // Validate input
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({
        error: 'Validation failed',
        details: errors.array()
      });
    }

    const { currentPassword, newPassword } = req.body;
    const userId = req.user.id;
    const username = req.user.username;
    const clientIp = req.ip || req.connection.remoteAddress;

    // Get current password hash
    const users = await query(
      'SELECT password_hash FROM admin_users WHERE id = ?',
      [userId]
    );

    if (users.length === 0) {
      return res.status(404).json({
        error: 'User not found'
      });
    }

    // Verify current password
    const isValidPassword = await bcrypt.compare(currentPassword, users[0].password_hash);
    if (!isValidPassword) {
      logger.warn('Invalid current password in change password attempt', {
        username,
        ip: clientIp
      });
      
      return res.status(401).json({
        error: 'Invalid current password'
      });
    }

    // Hash new password
    const hashedNewPassword = await bcrypt.hash(newPassword, 12);

    // Update password
    await query(
      'UPDATE admin_users SET password_hash = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
      [hashedNewPassword, userId]
    );

    // Log password change
    logger.info('Admin password changed', {
      username,
      ip: clientIp
    });

    await logAdminAction(username, 'change_password', 'self', {
      ip: clientIp
    });

    res.json({
      message: 'Password changed successfully'
    });

  } catch (error) {
    logger.error('Change password error:', error);
    res.status(500).json({
      error: 'Internal server error'
    });
  }
});

/**
 * JWT Authentication Middleware
 */
function authenticateToken(req, res, next) {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1]; // Bearer TOKEN

  if (!token) {
    return res.status(401).json({
      error: 'Access token is required'
    });
  }

  jwt.verify(token, process.env.JWT_SECRET || 'default-secret-change-me', (error, user) => {
    if (error) {
      logger.warn('Invalid JWT token', {
        error: error.message,
        ip: req.ip
      });
      
      return res.status(403).json({
        error: 'Invalid or expired token'
      });
    }

    req.user = user;
    next();
  });
}

// Export middleware for use in other routes
router.authenticateToken = authenticateToken;

module.exports = router;