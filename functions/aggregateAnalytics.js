/**
 * SCHEDULED ANALYTICS AGGREGATION FUNCTIONS (Phase 6A.2)
 * 
 * Purpose: Automate analytics updates via Firebase Cloud Functions
 * 
 * Jobs:
 * 1. updateActiveCampaigns() - Every 5 minutes
 * 2. updateCompletedCampaigns() - Every hour
 * 3. updateGlobalStats() - Daily at midnight
 * 
 * These functions call analyticsService.js functions to aggregate
 * data from /sendLog into /analytics collection
 */

const functions = require('firebase-functions');
const admin = require('firebase-admin');

// Initialize Firebase Admin (if not already initialized)
if (!admin.apps.length) {
  admin.initializeApp();
}

const db = admin.firestore();

// Import analytics service functions
// Note: Using local copy of analyticsService in functions directory
const { 
  aggregateCampaignAnalytics, 
  aggregateUserAnalytics,
  aggregateGlobalStats 
} = require('./analyticsService');

/**
 * JOB 1: Update Active Campaigns Analytics
 * 
 * Schedule: Every 5 minutes
 * Purpose: Keep active campaign analytics up-to-date
 * 
 * Process:
 * 1. Query all campaigns with status='running' and paused=false
 * 2. For each active campaign, call aggregateCampaignAnalytics()
 * 3. Log results and errors
 * 
 * Firestore Cost:
 * - Reads: 1 per active campaign (to check status) + sendLog reads per campaign
 * - Writes: 1 per active campaign
 */
exports.updateActiveCampaigns = functions.pubsub
  .schedule('every 5 minutes')
  .timeZone('America/New_York') // Adjust to your timezone
  .onRun(async (context) => {
    const startTime = Date.now();
    console.log('🔄 [Analytics Job] Starting: updateActiveCampaigns');

    try {
      // Query all active campaigns
      const activeCampaignsSnapshot = await db.collection('campaigns')
        .where('status', '==', 'running')
        .where('paused', '==', false)
        .get();

      if (activeCampaignsSnapshot.empty) {
        console.log('ℹ️ [Analytics Job] No active campaigns found');
        return { success: true, campaignsUpdated: 0 };
      }

      console.log(`📊 [Analytics Job] Found ${activeCampaignsSnapshot.size} active campaigns`);

      // Aggregate analytics for each active campaign
      let successCount = 0;
      let errorCount = 0;
      const errors = [];

      for (const campaignDoc of activeCampaignsSnapshot.docs) {
        const campaignId = campaignDoc.id;
        const campaignData = campaignDoc.data();

        try {
          console.log(`🔄 [Analytics Job] Aggregating campaign: ${campaignId} (${campaignData.name || campaignData.campaignName || 'Unnamed'})`);
          
          await aggregateCampaignAnalytics(campaignId);
          successCount++;
          
          console.log(`✅ [Analytics Job] Successfully aggregated: ${campaignId}`);
        } catch (error) {
          errorCount++;
          const errorMsg = `Failed to aggregate ${campaignId}: ${error.message}`;
          console.error(`❌ [Analytics Job] ${errorMsg}`);
          errors.push({ campaignId, error: error.message });
        }
      }

      const duration = Date.now() - startTime;
      const result = {
        success: true,
        campaignsFound: activeCampaignsSnapshot.size,
        campaignsUpdated: successCount,
        campaignsFailed: errorCount,
        errors: errors.length > 0 ? errors : undefined,
        durationMs: duration
      };

      console.log(`✅ [Analytics Job] Completed: updateActiveCampaigns in ${duration}ms - ${successCount} succeeded, ${errorCount} failed`);
      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      console.error('❌ [Analytics Job] Error in updateActiveCampaigns:', error);
      return {
        success: false,
        error: error.message,
        durationMs: duration
      };
    }
  });

/**
 * JOB 2: Update Completed Campaigns Analytics
 * 
 * Schedule: Every hour
 * Purpose: Ensure completed/paused campaigns have final analytics
 * 
 * Process:
 * 1. Query campaigns completed/paused in last 24 hours
 * 2. For each campaign, call aggregateCampaignAnalytics()
 * 3. Also update user-level analytics for affected users
 * 
 * Firestore Cost:
 * - Reads: Campaigns in last 24h + sendLog reads per campaign
 * - Writes: 1 per campaign + 1 per unique user
 */
exports.updateCompletedCampaigns = functions.pubsub
  .schedule('every 60 minutes')
  .timeZone('America/New_York')
  .onRun(async (context) => {
    const startTime = Date.now();
    console.log('🔄 [Analytics Job] Starting: updateCompletedCampaigns');

    try {
      // Query campaigns completed or paused in last 24 hours
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);

      const completedCampaignsSnapshot = await db.collection('campaigns')
        .where('status', 'in', ['completed', 'paused', 'stopped'])
        .where('lastSent', '>=', yesterday)
        .get();

      if (completedCampaignsSnapshot.empty) {
        console.log('ℹ️ [Analytics Job] No recently completed campaigns found');
        return { success: true, campaignsUpdated: 0, usersUpdated: 0 };
      }

      console.log(`📊 [Analytics Job] Found ${completedCampaignsSnapshot.size} recently completed campaigns`);

      // Aggregate analytics for each completed campaign
      let campaignSuccessCount = 0;
      let campaignErrorCount = 0;
      const uniqueUserIds = new Set();
      const errors = [];

      for (const campaignDoc of completedCampaignsSnapshot.docs) {
        const campaignId = campaignDoc.id;
        const campaignData = campaignDoc.data();
        const userId = campaignData.userId;

        try {
          console.log(`🔄 [Analytics Job] Aggregating completed campaign: ${campaignId}`);
          
          await aggregateCampaignAnalytics(campaignId);
          campaignSuccessCount++;
          
          // Track unique users for user-level aggregation
          if (userId) {
            uniqueUserIds.add(userId);
          }
          
          console.log(`✅ [Analytics Job] Successfully aggregated: ${campaignId}`);
        } catch (error) {
          campaignErrorCount++;
          const errorMsg = `Failed to aggregate ${campaignId}: ${error.message}`;
          console.error(`❌ [Analytics Job] ${errorMsg}`);
          errors.push({ campaignId, error: error.message });
        }
      }

      // Update user-level analytics for affected users
      console.log(`📊 [Analytics Job] Updating user analytics for ${uniqueUserIds.size} users`);
      let userSuccessCount = 0;
      let userErrorCount = 0;

      for (const userId of uniqueUserIds) {
        try {
          console.log(`🔄 [Analytics Job] Aggregating user analytics: ${userId}`);
          await aggregateUserAnalytics(userId);
          userSuccessCount++;
          console.log(`✅ [Analytics Job] Successfully aggregated user: ${userId}`);
        } catch (error) {
          userErrorCount++;
          const errorMsg = `Failed to aggregate user ${userId}: ${error.message}`;
          console.error(`❌ [Analytics Job] ${errorMsg}`);
          errors.push({ userId, error: error.message });
        }
      }

      const duration = Date.now() - startTime;
      const result = {
        success: true,
        campaignsFound: completedCampaignsSnapshot.size,
        campaignsUpdated: campaignSuccessCount,
        campaignsFailed: campaignErrorCount,
        usersUpdated: userSuccessCount,
        usersFailed: userErrorCount,
        errors: errors.length > 0 ? errors : undefined,
        durationMs: duration
      };

      console.log(`✅ [Analytics Job] Completed: updateCompletedCampaigns in ${duration}ms - ${campaignSuccessCount} campaigns, ${userSuccessCount} users`);
      return result;
    } catch (error) {
      const duration = Date.now() - startTime;
      console.error('❌ [Analytics Job] Error in updateCompletedCampaigns:', error);
      return {
        success: false,
        error: error.message,
        durationMs: duration
      };
    }
  });

/**
 * JOB 3: Update Global Platform Stats
 * 
 * Schedule: Daily at midnight (00:00 America/New_York)
 * Purpose: Calculate platform-wide metrics for the previous day
 * 
 * Process:
 * 1. Calculate stats for yesterday's date
 * 2. Call aggregateGlobalStats(yesterday)
 * 3. Store in /analytics/aggregates/daily/{date}
 * 
 * Firestore Cost:
 * - Reads: All sendLog entries for that day
 * - Writes: 1 document
 */
exports.updateGlobalStats = functions.pubsub
  .schedule('0 0 * * *') // Every day at midnight
  .timeZone('America/New_York')
  .onRun(async (context) => {
    const startTime = Date.now();
    console.log('🔄 [Analytics Job] Starting: updateGlobalStats');

    try {
      // Calculate stats for yesterday (completed day)
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      yesterday.setHours(0, 0, 0, 0); // Start of yesterday

      const dateStr = yesterday.toISOString().split('T')[0];
      console.log(`📊 [Analytics Job] Calculating global stats for: ${dateStr}`);

      const result = await aggregateGlobalStats(yesterday);

      const duration = Date.now() - startTime;
      console.log(`✅ [Analytics Job] Completed: updateGlobalStats for ${dateStr} in ${duration}ms`);
      console.log(`📊 [Analytics Job] Stats: ${result.totalEmailsSent} emails, ${result.totalCampaigns} campaigns, ${result.activeUsers} users`);

      return {
        success: true,
        date: dateStr,
        stats: result,
        durationMs: duration
      };
    } catch (error) {
      const duration = Date.now() - startTime;
      console.error('❌ [Analytics Job] Error in updateGlobalStats:', error);
      return {
        success: false,
        error: error.message,
        durationMs: duration
      };
    }
  });

/**
 * HELPER: Manual Trigger (for testing)
 * 
 * This function can be called manually via Firebase Console
 * or gcloud CLI for testing purposes
 * 
 * Usage:
 * gcloud functions call updateAnalyticsManual --data '{"campaignId":"abc123"}'
 */
exports.updateAnalyticsManual = functions.https.onCall(async (data, context) => {
  // Verify authentication
  if (!context.auth) {
    throw new functions.https.HttpsError('unauthenticated', 'User must be authenticated');
  }

  const { campaignId, userId, type } = data;

  console.log(`🔄 [Analytics Manual] Trigger received: type=${type}, campaignId=${campaignId}, userId=${userId}`);

  try {
    let result;

    if (type === 'campaign' && campaignId) {
      result = await aggregateCampaignAnalytics(campaignId);
      console.log(`✅ [Analytics Manual] Campaign ${campaignId} aggregated`);
    } else if (type === 'user' && userId) {
      result = await aggregateUserAnalytics(userId);
      console.log(`✅ [Analytics Manual] User ${userId} aggregated`);
    } else if (type === 'global') {
      const yesterday = new Date();
      yesterday.setDate(yesterday.getDate() - 1);
      result = await aggregateGlobalStats(yesterday);
      console.log(`✅ [Analytics Manual] Global stats aggregated`);
    } else {
      throw new functions.https.HttpsError('invalid-argument', 'Invalid type or missing parameters');
    }

    return {
      success: true,
      result
    };
  } catch (error) {
    console.error('❌ [Analytics Manual] Error:', error);
    throw new functions.https.HttpsError('internal', error.message);
  }
});

// Export all functions
module.exports = {
  updateActiveCampaigns: exports.updateActiveCampaigns,
  updateCompletedCampaigns: exports.updateCompletedCampaigns,
  updateGlobalStats: exports.updateGlobalStats,
  updateAnalyticsManual: exports.updateAnalyticsManual
};

