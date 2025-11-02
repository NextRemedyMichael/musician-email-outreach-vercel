/**
 * QUOTA CACHE UTILITY (Phase 2 Optimization)
 * 
 * Purpose: Reduce redundant Firestore reads by caching Gmail quota calculations
 * 
 * Features:
 * - In-memory Map() cache with 60-second TTL
 * - Automatic cleanup of stale entries (5-minute interval)
 * - Logs cache hits for monitoring
 * - Falls back to getDailyQuotaHybrid() on cache miss
 * 
 * Expected Savings:
 * - 40-60% reduction in emailQuotas Firestore reads
 * - Faster response times for /api/campaign-data/summary and /api/accounts-v2/current
 * - Reduced server load during active usage
 * 
 * Usage:
 * const { getCachedQuota } = require('../utils/quotaCache');
 * const quotaData = await getCachedQuota('user@gmail.com');
 */

const { getDailyQuotaHybrid } = require('./quotaCounter');

// In-memory cache: Map<email, { data, timestamp }>
const quotaCache = new Map();

// Cache statistics for monitoring
let cacheStats = {
  hits: 0,
  misses: 0,
  totalRequests: 0,
  lastCleanup: Date.now()
};

/**
 * Get quota data with 60-second caching
 * 
 * @param {string} email - Gmail account email
 * @returns {Promise<Object>} Quota data with emailsSent, remaining, source
 */
async function getCachedQuota(email) {
  if (!email) {
    throw new Error('Email is required for quota lookup');
  }

  cacheStats.totalRequests++;

  // Check if cached entry exists and is fresh
  const cached = quotaCache.get(email);
  const now = Date.now();
  const CACHE_TTL = 60 * 1000; // 60 seconds

  if (cached && (now - cached.timestamp) < CACHE_TTL) {
    // Cache hit!
    cacheStats.hits++;
    const age = Math.round((now - cached.timestamp) / 1000);
    console.log(`💾 [QuotaCache] Using cached quota for ${email} (age: ${age}s, hit rate: ${getCacheHitRate()}%)`);
    return cached.data;
  }

  // Cache miss - fetch fresh data
  cacheStats.misses++;
  console.log(`🔄 [QuotaCache] Cache miss for ${email}, fetching fresh data...`);
  
  try {
    const fresh = await getDailyQuotaHybrid(email);
    
    // Store in cache
    quotaCache.set(email, { 
      data: fresh, 
      timestamp: now 
    });
    
    console.log(`✅ [QuotaCache] Cached quota for ${email}: ${fresh.emailsSent || 0}/40 (source: ${fresh.source || 'hybrid'})`);
    
    return fresh;
  } catch (error) {
    console.error(`❌ [QuotaCache] Error fetching quota for ${email}:`, error.message);
    
    // If we have stale cache data, return it as fallback
    if (cached) {
      console.log(`⚠️ [QuotaCache] Returning stale cache for ${email} (fallback)`);
      return cached.data;
    }
    
    // No cache, return safe default
    console.log(`⚠️ [QuotaCache] No cache available, returning default quota for ${email}`);
    return {
      emailsSent: 0,
      remaining: 40,
      source: 'default',
      error: error.message
    };
  }
}

/**
 * ⚡ BATCH QUOTA FETCHING (Phase 2E Optimization - AFC Parity)
 * 
 * Fetch quotas for multiple Gmail accounts in parallel with caching
 * This is the PRIMARY method for email campaigns page optimization
 * 
 * Expected Impact:
 * - 122 campaigns with 5 Gmail accounts: 122 queries → 5 queries (96% reduction)
 * - Subsequent loads within 60s: 0 queries (100% cache hit rate)
 * - Faster page load: ~360ms → ~200ms
 * 
 * @param {string[]} gmailAccounts - Array of Gmail email addresses
 * @returns {Promise<Map<string, number>>} Map of gmailAccount => dailyEmailsSent
 */
async function batchGetQuotas(gmailAccounts) {
  console.log(`⚡ [QuotaCache] Batch quota request for ${gmailAccounts.length} accounts`);
  const now = Date.now();
  const CACHE_TTL = 60 * 1000; // 60 seconds
  const quotaMap = new Map();
  const accountsToFetch = [];
  
  // Step 1: Check cache for all accounts
  for (const gmailAccount of gmailAccounts) {
    if (!gmailAccount || gmailAccount === 'N/A') {
      quotaMap.set(gmailAccount, 0);
      continue;
    }
    
    const cached = quotaCache.get(gmailAccount);
    
    if (cached && now - cached.timestamp < CACHE_TTL) {
      cacheStats.hits++;
      cacheStats.totalRequests++;
      quotaMap.set(gmailAccount, cached.data.emailsSent || 0);
    } else {
      accountsToFetch.push(gmailAccount);
    }
  }
  
  console.log(`📊 [QuotaCache] Batch: ${quotaMap.size} cache hits, ${accountsToFetch.length} accounts to fetch`);
  
  // Step 2: Batch fetch uncached accounts in parallel
  if (accountsToFetch.length > 0) {
    const fetchPromises = accountsToFetch.map(async (gmailAccount) => {
      cacheStats.misses++;
      cacheStats.totalRequests++;
      
      try {
        const quotaData = await getDailyQuotaHybrid(gmailAccount);
        
        // Cache the result
        quotaCache.set(gmailAccount, {
          data: quotaData,
          timestamp: now
        });
        
        console.log(`✅ [QuotaCache] Batch cached quota for ${gmailAccount}: ${quotaData.emailsSent || 0}/40`);
        
        return { gmailAccount, count: quotaData.emailsSent || 0 };
      } catch (error) {
        console.error(`❌ [QuotaCache] Batch error fetching quota for ${gmailAccount}:`, error.message);
        return { gmailAccount, count: 0 };
      }
    });
    
    const results = await Promise.all(fetchPromises);
    
    // Add fetched results to map
    results.forEach(({ gmailAccount, count }) => {
      quotaMap.set(gmailAccount, count);
    });
    
    console.log(`✅ [QuotaCache] Batch fetched quotas for ${accountsToFetch.length} accounts (hit rate: ${getCacheHitRate()}%)`);
  }
  
  return quotaMap;
}

/**
 * Calculate cache hit rate as percentage
 * @returns {number} Hit rate percentage (0-100)
 */
function getCacheHitRate() {
  if (cacheStats.totalRequests === 0) return 0;
  return Math.round((cacheStats.hits / cacheStats.totalRequests) * 100);
}

/**
 * Get cache statistics for monitoring
 * @returns {Object} Cache stats
 */
function getCacheStats() {
  return {
    ...cacheStats,
    cacheSize: quotaCache.size,
    hitRate: getCacheHitRate(),
    uptime: Math.round((Date.now() - cacheStats.lastCleanup) / 1000)
  };
}

/**
 * Clear entire cache (for testing or manual refresh)
 */
function clearCache() {
  const previousSize = quotaCache.size;
  quotaCache.clear();
  cacheStats = {
    hits: 0,
    misses: 0,
    totalRequests: 0,
    lastCleanup: Date.now()
  };
  console.log(`🧹 [QuotaCache] Cache cleared (removed ${previousSize} entries)`);
}

/**
 * Invalidate cache entry for specific email
 * @param {string} email - Email to invalidate
 */
function invalidateCache(email) {
  const existed = quotaCache.delete(email);
  if (existed) {
    console.log(`🗑️ [QuotaCache] Invalidated cache for ${email}`);
  }
}

/**
 * Cleanup old cache entries (> 5 minutes)
 * Called automatically every 5 minutes
 */
function cleanupStaleEntries() {
  const now = Date.now();
  const STALE_THRESHOLD = 5 * 60 * 1000; // 5 minutes
  let removedCount = 0;

  for (const [email, entry] of quotaCache.entries()) {
    if (now - entry.timestamp > STALE_THRESHOLD) {
      quotaCache.delete(email);
      removedCount++;
    }
  }

  if (removedCount > 0) {
    console.log(`🧹 [QuotaCache] Cleanup removed ${removedCount} stale entries (cache size: ${quotaCache.size})`);
  }

  cacheStats.lastCleanup = now;
}

/**
 * Reset daily quota cache at midnight UTC
 * Called automatically via scheduled interval
 */
function resetDailyQuotaCache() {
  const now = new Date();
  const utcTime = now.toISOString().substring(11, 16); // HH:mm format
  
  console.log(`🕛 [QuotaCache] Daily reset executed at ${utcTime} UTC`);
  console.log(`🧹 [QuotaCache] Clearing all cached quota data (daily reset)`);
  
  // Clear all quota cache
  const previousSize = quotaCache.size;
  quotaCache.clear();
  
  // Reset statistics (keep uptime)
  const oldUptime = cacheStats.lastCleanup;
  cacheStats = {
    hits: 0,
    misses: 0,
    totalRequests: 0,
    lastCleanup: now.getTime()
  };
  
  console.log(`✅ [QuotaCache] Daily reset complete: cleared ${previousSize} entries, statistics reset`);
}

/**
 * Calculate milliseconds until next midnight UTC
 * @returns {number} Milliseconds until next UTC midnight
 */
function getMillisecondsUntilMidnightUTC() {
  const now = new Date();
  const tomorrow = new Date(Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
    0, 0, 0, 0
  ));
  return tomorrow.getTime() - now.getTime();
}

/**
 * Schedule the next midnight UTC cache reset
 */
function scheduleMidnightReset() {
  const msUntilMidnight = getMillisecondsUntilMidnightUTC();
  const hoursUntilMidnight = (msUntilMidnight / (1000 * 60 * 60)).toFixed(2);
  
  console.log(`⏰ [QuotaCache] Next daily reset scheduled in ${hoursUntilMidnight} hours (at next UTC midnight)`);
  
  setTimeout(() => {
    resetDailyQuotaCache();
    // Recursively schedule the next reset
    scheduleMidnightReset();
  }, msUntilMidnight);
}

// Start automatic cleanup interval (every 5 minutes)
const cleanupInterval = setInterval(() => {
  cleanupStaleEntries();
}, 5 * 60 * 1000);

// Ensure cleanup interval doesn't prevent process exit
cleanupInterval.unref();

// ✅ Phase 3: Schedule midnight UTC cache reset
if (process.env.NODE_ENV !== 'test') {
  scheduleMidnightReset();
}

// Log cache statistics every 10 minutes (optional monitoring)
if (process.env.NODE_ENV !== 'test') {
  setInterval(() => {
    const stats = getCacheStats();
    if (stats.totalRequests > 0) {
      console.log(`📊 [QuotaCache] Stats: ${stats.hits} hits / ${stats.misses} misses (${stats.hitRate}% hit rate, ${stats.cacheSize} entries)`);
    }
  }, 10 * 60 * 1000).unref();
}

module.exports = {
  getCachedQuota,
  batchGetQuotas, // ⚡ Phase 2E: Batch quota fetching (AFC parity)
  getCacheStats,
  clearCache,
  invalidateCache,
  cleanupStaleEntries,
  resetDailyQuotaCache // ✅ Phase 3: Export for manual testing
};

