/**
 * CACHE MANAGER UTILITY
 * 
 * Purpose: Provide in-memory caching for frequently accessed data
 * to reduce Firestore reads and improve API response times.
 * 
 * Usage:
 * - Cache campaign summaries (TTL: 10 seconds)
 * - Cache user campaign lists (TTL: 10 seconds)
 * - Cache quota counts (TTL: 5 seconds)
 * 
 * Guardrails:
 * - Short TTL to ensure data freshness
 * - Cache is optional - failures don't break functionality
 * - Cache keys include user IDs for isolation
 * - Manual cache invalidation on writes
 */

const NodeCache = require('node-cache');

// ✅ PHASE 2: Create separate caches with different TTLs
const campaignSummaryCache = new NodeCache({
  stdTTL: 10, // 10 seconds - balance between freshness and performance
  checkperiod: 5, // Check for expired keys every 5 seconds
  useClones: false // Improve performance by not cloning objects
});

const quotaCache = new NodeCache({
  stdTTL: 5, // 5 seconds - quota needs to be more accurate
  checkperiod: 2,
  useClones: false
});

// Track cache stats for monitoring
let stats = {
  summaryHits: 0,
  summaryMisses: 0,
  quotaHits: 0,
  quotaMisses: 0
};

/**
 * Get campaign summaries from cache or execute fetch function
 * 
 * @param {string} userUid - User ID
 * @param {Object} options - Query options (limit, orderBy, etc.)
 * @param {Function} fetchFn - Function to fetch data if not cached
 * @returns {Promise<Object>} - Campaign summaries result
 */
async function getCachedSummaries(userUid, options, fetchFn) {
  const cacheKey = `summaries:${userUid}:${JSON.stringify(options)}`;
  
  // Try to get from cache
  const cached = campaignSummaryCache.get(cacheKey);
  
  if (cached) {
    stats.summaryHits++;
    console.log(`✅ Cache HIT: ${cacheKey} (${stats.summaryHits} hits, ${stats.summaryMisses} misses)`);
    return cached;
  }
  
  // Cache miss - fetch from Firestore
  stats.summaryMisses++;
  console.log(`⚠️ Cache MISS: ${cacheKey} (${stats.summaryHits} hits, ${stats.summaryMisses} misses)`);
  
  const data = await fetchFn();
  
  // Store in cache for next time
  campaignSummaryCache.set(cacheKey, data);
  
  return data;
}

/**
 * Get quota count from cache or execute fetch function
 * 
 * @param {string} gmailAccount - Gmail account email
 * @param {Function} fetchFn - Function to fetch data if not cached
 * @returns {Promise<number>} - Quota count
 */
async function getCachedQuota(gmailAccount, fetchFn) {
  const today = new Date().toISOString().split('T')[0];
  const cacheKey = `quota:${gmailAccount}:${today}`;
  
  // Try to get from cache
  const cached = quotaCache.get(cacheKey);
  
  if (cached !== undefined) {
    stats.quotaHits++;
    console.log(`✅ Quota cache HIT: ${gmailAccount} (${stats.quotaHits} hits, ${stats.quotaMisses} misses)`);
    return cached;
  }
  
  // Cache miss - fetch from Firestore
  stats.quotaMisses++;
  console.log(`⚠️ Quota cache MISS: ${gmailAccount} (${stats.quotaHits} hits, ${stats.quotaMisses} misses)`);
  
  const data = await fetchFn();
  
  // Store in cache for next time
  quotaCache.set(cacheKey, data);
  
  return data;
}

/**
 * Invalidate summary cache for a specific user
 * Call this after creating, updating, or deleting a campaign
 * 
 * @param {string} userUid - User ID
 */
function invalidateSummaryCache(userUid) {
  const keys = campaignSummaryCache.keys();
  const userKeys = keys.filter(key => key.startsWith(`summaries:${userUid}:`));
  
  userKeys.forEach(key => {
    campaignSummaryCache.del(key);
  });
  
  if (userKeys.length > 0) {
    console.log(`🗑️ Invalidated ${userKeys.length} summary cache entries for user ${userUid}`);
  }
}

/**
 * Invalidate quota cache for a specific Gmail account
 * Call this after sending an email
 * 
 * @param {string} gmailAccount - Gmail account email
 */
function invalidateQuotaCache(gmailAccount) {
  const today = new Date().toISOString().split('T')[0];
  const cacheKey = `quota:${gmailAccount}:${today}`;
  
  quotaCache.del(cacheKey);
  console.log(`🗑️ Invalidated quota cache for ${gmailAccount}`);
}

/**
 * Clear all caches (useful for debugging or manual refresh)
 */
function clearAllCaches() {
  campaignSummaryCache.flushAll();
  quotaCache.flushAll();
  
  console.log('🗑️ All caches cleared');
  
  // Reset stats
  stats = {
    summaryHits: 0,
    summaryMisses: 0,
    quotaHits: 0,
    quotaMisses: 0
  };
}

/**
 * Get cache statistics
 * 
 * @returns {Object} - Cache stats
 */
function getCacheStats() {
  const summaryHitRate = stats.summaryHits + stats.summaryMisses > 0
    ? ((stats.summaryHits / (stats.summaryHits + stats.summaryMisses)) * 100).toFixed(2)
    : 0;
    
  const quotaHitRate = stats.quotaHits + stats.quotaMisses > 0
    ? ((stats.quotaHits / (stats.quotaHits + stats.quotaMisses)) * 100).toFixed(2)
    : 0;
  
  return {
    summary: {
      hits: stats.summaryHits,
      misses: stats.summaryMisses,
      hitRate: `${summaryHitRate}%`,
      keys: campaignSummaryCache.keys().length
    },
    quota: {
      hits: stats.quotaHits,
      misses: stats.quotaMisses,
      hitRate: `${quotaHitRate}%`,
      keys: quotaCache.keys().length
    }
  };
}

module.exports = {
  getCachedSummaries,
  getCachedQuota,
  invalidateSummaryCache,
  invalidateQuotaCache,
  clearAllCaches,
  getCacheStats
};

