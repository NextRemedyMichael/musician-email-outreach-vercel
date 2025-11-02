/**
 * Health Check Routes (Simplified - No Redis/BullMQ)
 * 
 * Lightweight health endpoints for monitoring system status.
 * Protected by authentication middleware for security.
 * 
 * Endpoints:
 * - GET /api/health/cache - Cache status (in-memory)
 * - GET /api/health/system - Overall system health
 * - GET /api/health - Simple health check (no auth)
 */

const express = require('express');
const router = express.Router();
const cache = require('../utils/cache');
const { authenticateToken } = require('../middlewares/authenticateToken');

/**
 * GET /api/health
 * Simple health check (no authentication required)
 */
router.get('/', async (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    uptime: process.uptime()
  });
});

/**
 * GET /api/health/cache
 * Check cache status (in-memory)
 */
router.get('/cache', authenticateToken, async (req, res) => {
  try {
    const stats = await cache.stats();

    res.json({
      enabled: cache.isEnabled(),
      type: 'in-memory',
      stats,
      timestamp: new Date().toISOString()
    });
  } catch (error) {
    console.error('❌ [Health] Cache check failed:', error.message);
    res.status(503).json({
      enabled: cache.isEnabled(),
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

/**
 * GET /api/health/system
 * Overall system health check (cache + server)
 */
router.get('/system', authenticateToken, async (req, res) => {
  try {
    const health = {
      status: 'healthy',
      timestamp: new Date().toISOString(),
      uptime: process.uptime(),
      memory: {
        used: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        total: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
        unit: 'MB'
      },
      cache: {
        enabled: cache.isEnabled(),
        type: 'in-memory',
        stats: await cache.stats()
      },
      environment: {
        node: process.version,
        platform: process.platform,
        arch: process.arch
      }
    };

    res.status(200).json(health);
  } catch (error) {
    console.error('❌ [Health] System check failed:', error.message);
    res.status(503).json({
      status: 'unhealthy',
      error: error.message,
      timestamp: new Date().toISOString()
    });
  }
});

module.exports = router;
