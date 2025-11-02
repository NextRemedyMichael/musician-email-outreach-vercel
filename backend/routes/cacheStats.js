/**
 * Cache Statistics API (Phase 3 Cleanup)
 * 
 * Purpose: Monitoring endpoint for quota cache performance
 * 
 * @route GET /api/cache/stats - Get cache statistics
 */

const express = require('express');
const router = express.Router();
const { getCacheStats } = require('../utils/quotaCache');

/**
 * GET /api/cache/stats
 * Returns cache hit/miss statistics for monitoring
 * 
 * Access: Development mode or admin token required
 */
router.get('/stats', (req, res) => {
  try {
    // ✅ Security: Only allow in development or with admin token
    const isDevelopment = process.env.NODE_ENV === 'development';
    const adminToken = req.headers['x-admin-token'];
    const isAdminAuthorized = adminToken && adminToken === process.env.ADMIN_TOKEN;
    
    if (!isDevelopment && !isAdminAuthorized) {
      return res.status(403).json({
        error: 'Forbidden',
        message: 'Cache stats endpoint is only accessible in development mode or with valid admin token'
      });
    }
    
    const stats = getCacheStats();
    
    res.json({
      success: true,
      stats: {
        hits: stats.hits,
        misses: stats.misses,
        totalRequests: stats.totalRequests,
        hitRate: stats.hitRate,
        cacheSize: stats.cacheSize,
        uptime: stats.uptime
      },
      timestamp: new Date().toISOString(),
      environment: process.env.NODE_ENV || 'production'
    });
  } catch (error) {
    console.error('❌ [CacheStats] Error:', error);
    res.status(500).json({
      error: 'Internal server error',
      details: error.message
    });
  }
});

module.exports = router;

