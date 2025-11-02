#!/usr/bin/env node
/**
 * Analytics Cache Warming Script
 * 
 * Purpose: Pre-populate Redis cache with analytics data to improve first-load performance
 * 
 * Usage:
 *   node scripts/warmAnalyticsCache.js
 *   node scripts/warmAnalyticsCache.js --users 10
 *   node scripts/warmAnalyticsCache.js --all
 * 
 * Options:
 *   --users N  Warm cache for top N users by campaign count (default: 5)
 *   --all      Warm cache for all users (slow, use with caution)
 *   --dry-run  Show what would be cached without actually caching
 */

const admin = require('firebase-admin');
const cache = require('../utils/cache');

// Parse command line arguments
const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const warmAll = args.includes('--all');
const userLimitIndex = args.indexOf('--users');
const userLimit = userLimitIndex !== -1 ? parseInt(args[userLimitIndex + 1], 10) : 5;

console.log('🔥 [Cache Warmer] Starting analytics cache warming...');
console.log(`📊 [Cache Warmer] Mode: ${warmAll ? 'ALL USERS' : `TOP ${userLimit} USERS`}`);
console.log(`🧪 [Cache Warmer] Dry Run: ${dryRun ? 'YES' : 'NO'}`);
console.log('');

// Initialize Firestore
const db = admin.firestore();

/**
 * Warm cache for a single user
 */
async function warmUserCache(userId) {
  const startTime = Date.now();
  let keysPopulated = 0;

  try {
    console.log(`  👤 [User ${userId}] Warming cache...`);

    // 1. Fetch user's campaigns
    const campaignsSnapshot = await db.collection('campaigns')
      .where('userId', '==', userId)
      .orderBy('createdAt', 'desc')
      .limit(10)
      .get();

    console.log(`     📋 Found ${campaignsSnapshot.size} campaigns`);

    // 2. Warm dashboard cache
    const dashboardKey = `analytics:dashboard:${userId}`;
    
    if (!dryRun) {
      // Build minimal dashboard data
      const dashboardData = {
        overview: {
          totalCampaigns: campaignsSnapshot.size,
          activeCampaigns: 0,
          totalEmailsSent: 0,
        },
        recentCampaigns: [],
        _warmed: true,
        _warmedAt: new Date().toISOString()
      };

      await cache.set(dashboardKey, dashboardData, 300); // 5-minute TTL
      keysPopulated++;
      console.log(`     ✅ Warmed: ${dashboardKey}`);
    } else {
      console.log(`     🧪 Would warm: ${dashboardKey}`);
      keysPopulated++;
    }

    // 3. Warm individual campaign caches
    for (const campaignDoc of campaignsSnapshot.docs) {
      const campaignId = campaignDoc.id;
      const campaignKey = `analytics:campaign:${campaignId}`;

      if (!dryRun) {
        const campaignData = {
          campaignId,
          totalSent: 0,
          totalDelivered: 0,
          totalBounced: 0,
          totalFailed: 0,
          openRate: 0,
          _warmed: true,
          _warmedAt: new Date().toISOString()
        };

        await cache.set(campaignKey, campaignData, 300); // 5-minute TTL
        keysPopulated++;
      } else {
        keysPopulated++;
      }
    }

    const duration = Date.now() - startTime;
    console.log(`     ✅ Warmed ${keysPopulated} keys in ${duration}ms`);
    console.log('');

    return { userId, keysPopulated, duration, success: true };
  } catch (error) {
    console.error(`     ❌ Error warming cache for user ${userId}:`, error.message);
    return { userId, keysPopulated, duration: Date.now() - startTime, success: false, error: error.message };
  }
}

/**
 * Get top users by campaign count
 */
async function getTopUsers(limit) {
  console.log(`🔍 [Cache Warmer] Finding top ${limit} users by campaign count...`);

  const campaignsSnapshot = await db.collection('campaigns')
    .orderBy('createdAt', 'desc')
    .limit(1000) // Sample last 1000 campaigns
    .get();

  // Count campaigns per user
  const userCounts = new Map();
  campaignsSnapshot.forEach(doc => {
    const userId = doc.data().userId;
    userCounts.set(userId, (userCounts.get(userId) || 0) + 1);
  });

  // Sort by campaign count
  const sortedUsers = Array.from(userCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([userId, count]) => ({ userId, campaignCount: count }));

  console.log(`✅ [Cache Warmer] Found ${sortedUsers.length} users:`);
  sortedUsers.forEach(({ userId, campaignCount }, index) => {
    console.log(`   ${index + 1}. User ${userId.substring(0, 8)}... (${campaignCount} campaigns)`);
  });
  console.log('');

  return sortedUsers.map(u => u.userId);
}

/**
 * Get all users
 */
async function getAllUsers() {
  console.log(`🔍 [Cache Warmer] Finding all users...`);

  const campaignsSnapshot = await db.collection('campaigns')
    .select('userId')
    .get();

  const uniqueUsers = new Set();
  campaignsSnapshot.forEach(doc => {
    uniqueUsers.add(doc.data().userId);
  });

  const users = Array.from(uniqueUsers);
  console.log(`✅ [Cache Warmer] Found ${users.length} unique users`);
  console.log('');

  return users;
}

/**
 * Main execution
 */
async function main() {
  const overallStart = Date.now();

  try {
    // Check if cache is enabled
    if (!cache.isEnabled()) {
      console.error('❌ [Cache Warmer] Cache is disabled (CACHE_ENABLED=false)');
      console.error('   Cannot warm cache. Enable caching and try again.');
      process.exit(1);
    }

    // Get list of users to warm
    const users = warmAll ? await getAllUsers() : await getTopUsers(userLimit);

    if (users.length === 0) {
      console.log('⚠️ [Cache Warmer] No users found to warm');
      process.exit(0);
    }

    console.log(`🔥 [Cache Warmer] Warming cache for ${users.length} users...`);
    console.log('');

    // Warm cache for each user
    const results = [];
    for (const userId of users) {
      const result = await warmUserCache(userId);
      results.push(result);
    }

    // Summary
    const overallDuration = Date.now() - overallStart;
    const successful = results.filter(r => r.success).length;
    const failed = results.filter(r => !r.success).length;
    const totalKeys = results.reduce((sum, r) => sum + r.keysPopulated, 0);

    console.log('');
    console.log('═══════════════════════════════════════════════════════════');
    console.log('🎉 [Cache Warmer] WARMING COMPLETE');
    console.log('═══════════════════════════════════════════════════════════');
    console.log(`   Users Processed: ${results.length}`);
    console.log(`   ✅ Successful: ${successful}`);
    console.log(`   ❌ Failed: ${failed}`);
    console.log(`   🔑 Keys Populated: ${totalKeys}`);
    console.log(`   ⏱️  Total Duration: ${overallDuration}ms (${(overallDuration / 1000).toFixed(2)}s)`);
    console.log(`   📊 Avg per User: ${(overallDuration / results.length).toFixed(0)}ms`);
    console.log('═══════════════════════════════════════════════════════════');

    if (dryRun) {
      console.log('');
      console.log('ℹ️ This was a DRY RUN. No cache keys were actually populated.');
      console.log('   Run without --dry-run to actually warm the cache.');
    }

    process.exit(failed > 0 ? 1 : 0);
  } catch (error) {
    console.error('');
    console.error('❌ [Cache Warmer] FATAL ERROR:', error.message);
    console.error(error.stack);
    process.exit(1);
  }
}

// Run if executed directly
if (require.main === module) {
  main();
}

module.exports = { warmUserCache, getTopUsers, getAllUsers };

