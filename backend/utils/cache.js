/**
 * Cache Utilities (In-Memory - No Redis)
 * 
 * Provides high-level caching functions using in-memory Map storage.
 * Handles JSON serialization/deserialization and TTL management.
 * 
 * Note: Cache is per-process (per-dyno). Not shared across instances.
 * This is intentional to keep MEO simple and match AFC's architecture.
 * 
 * Usage:
 *   const cache = require('./utils/cache');
 *   await cache.set('key', { data: 'value' }, 300); // 5-minute TTL
 *   const data = await cache.get('key');
 */

// In-memory cache storage (per-process)
const memoryCache = new Map();

// Feature flag: Allow disabling cache in production for emergency rollback
const CACHE_ENABLED = process.env.CACHE_ENABLED !== 'false'; // Default: true

const cache = {
  /**
   * Check if caching is enabled
   * @returns {boolean}
   */
  isEnabled() {
    return CACHE_ENABLED;
  },

  /**
   * Get value from cache
   * @param {string} key - Cache key
   * @returns {Promise<any|null>} Parsed value or null if not found
   */
  async get(key) {
    if (!CACHE_ENABLED) {
      return null;
    }

    try {
      const cached = memoryCache.get(key);
      
      if (!cached) {
        return null;
      }

      // Check if expired
      if (cached.expiresAt && Date.now() > cached.expiresAt) {
        memoryCache.delete(key);
        return null;
      }
      
      return cached.value;
    } catch (error) {
      console.error(`❌ [Cache] GET error for key "${key}":`, error.message);
      return null; // Graceful degradation
    }
  },

  /**
   * Set value in cache with TTL
   * @param {string} key - Cache key
   * @param {any} value - Value to cache
   * @param {number} ttlSeconds - Time to live in seconds (default: 300 = 5 minutes)
   * @returns {Promise<void>}
   */
  async set(key, value, ttlSeconds = 300) {
    if (!CACHE_ENABLED) {
      return;
    }

    try {
      const expiresAt = Date.now() + (ttlSeconds * 1000);
      memoryCache.set(key, {
        value,
        expiresAt
      });
    } catch (error) {
      console.error(`❌ [Cache] SET error for key "${key}":`, error.message);
      // Don't throw - caching is optional
    }
  },

  /**
   * Delete key from cache
   * @param {string} key - Cache key
   * @returns {Promise<number>} Number of keys deleted
   */
  async del(key) {
    try {
      const existed = memoryCache.has(key);
      memoryCache.delete(key);
      return existed ? 1 : 0;
    } catch (error) {
      console.error(`❌ [Cache] DEL error for key "${key}":`, error.message);
      return 0;
    }
  },

  /**
   * Delete multiple keys matching a pattern
   * @param {string} pattern - Key pattern (e.g., 'analytics:*')
   * @returns {Promise<number>} Number of keys deleted
   */
  async delPattern(pattern) {
    try {
      const regex = new RegExp('^' + pattern.replace(/\*/g, '.*') + '$');
      let deleted = 0;

      for (const key of memoryCache.keys()) {
        if (regex.test(key)) {
          memoryCache.delete(key);
          deleted++;
        }
      }

      return deleted;
    } catch (error) {
      console.error(`❌ [Cache] DEL PATTERN error for "${pattern}":`, error.message);
      return 0;
    }
  },

  /**
   * Check if a key exists in cache
   * @param {string} key - Cache key
   * @returns {Promise<boolean>}
   */
  async exists(key) {
    try {
      const cached = memoryCache.get(key);
      
      if (!cached) {
        return false;
      }

      // Check if expired
      if (cached.expiresAt && Date.now() > cached.expiresAt) {
        memoryCache.delete(key);
        return false;
      }

      return true;
    } catch (error) {
      console.error(`❌ [Cache] EXISTS error for key "${key}":`, error.message);
      return false;
    }
  },

  /**
   * Get cache statistics
   * @returns {Promise<object>}
   */
  async stats() {
    try {
      let activeKeys = 0;
      let expiredKeys = 0;
      const now = Date.now();

      for (const [key, cached] of memoryCache.entries()) {
        if (cached.expiresAt && now > cached.expiresAt) {
          expiredKeys++;
          memoryCache.delete(key); // Clean up expired
        } else {
          activeKeys++;
        }
      }

      return {
        enabled: CACHE_ENABLED,
        type: 'in-memory',
        totalKeys: activeKeys,
        expiredKeys,
        memorySize: memoryCache.size
      };
    } catch (error) {
      console.error(`❌ [Cache] STATS error:`, error.message);
      return { error: error.message };
    }
  },

  /**
   * Clear all cache entries
   * @returns {Promise<void>}
   */
  async flush() {
    try {
      memoryCache.clear();
      console.log(`🗑️ [Cache] FLUSH: All keys deleted`);
    } catch (error) {
      console.error(`❌ [Cache] FLUSH error:`, error.message);
    }
  },

  /**
   * Clean up expired entries (periodic maintenance)
   * @returns {Promise<number>} Number of expired keys removed
   */
  async cleanup() {
    try {
      const now = Date.now();
      let removed = 0;

      for (const [key, cached] of memoryCache.entries()) {
        if (cached.expiresAt && now > cached.expiresAt) {
          memoryCache.delete(key);
          removed++;
        }
      }

      if (removed > 0) {
        console.log(`🧹 [Cache] Cleanup: Removed ${removed} expired keys`);
      }

      return removed;
    } catch (error) {
      console.error(`❌ [Cache] CLEANUP error:`, error.message);
      return 0;
    }
  }
};

// Periodic cleanup every 5 minutes
setInterval(() => {
  cache.cleanup();
}, 5 * 60 * 1000);

module.exports = cache;
