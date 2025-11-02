/**
 * ANALYTICS SERVICE (DRAFT - Phase 6A)
 * 
 * Purpose: Aggregate sendLog data into analytics collection
 * 
 * Features:
 * - Campaign-level analytics aggregation
 * - User-level analytics aggregation
 * - Real-time incremental updates
 * - Scheduled batch aggregation
 * 
 * Safety: Read-only from sendLog, write to analytics
 */

const admin = require('firebase-admin');
const db = admin.firestore();

/**
 * Aggregate analytics for a single campaign
 * 
 * @param {string} campaignId - Campaign ID to aggregate
 * @returns {Promise<Object>} Aggregated analytics
 */
async function aggregateCampaignAnalytics(campaignId) {
  console.log(`📊 [Analytics] Aggregating campaign: ${campaignId}`);

  try {
    // 1. Query all sendLog entries for this campaign
    const sendLogsSnapshot = await db.collection('sendLog')
      .where('campaignId', '==', campaignId)
      .get();

    if (sendLogsSnapshot.empty) {
      console.log(`⚠️ [Analytics] No sendLog entries found for campaign: ${campaignId}`);
      return null;
    }

    // 2. Initialize counters
    const stats = {
      totalSent: 0,
      totalDelivered: 0,
      totalBounced: 0,
      totalFailed: 0,
      totalOpened: 0,
      totalClicked: 0,
      dailyQuotaUsed: {},
      hourlyStats: {},
      gmailAccounts: new Set(),
      recipients: new Set(),
      timestamps: {
        firstSent: null,
        lastSent: null
      },
      errors: []
    };

    // 3. Iterate through logs and aggregate
    sendLogsSnapshot.forEach(doc => {
      const data = doc.data();

      // Count by status
      stats.totalSent++;

      switch (data.status) {
        case 'sent':
        case 'delivered':
          stats.totalDelivered++;
          break;
        case 'bounced':
          stats.totalBounced++;
          break;
        case 'failed':
        case 'error':
          stats.totalFailed++;
          if (data.error) {
            stats.errors.push({
              recipient: data.recipient,
              error: data.error,
              timestamp: data.timestamp
            });
          }
          break;
      }

      // Track opens and clicks (if tracking enabled)
      if (data.opened) stats.totalOpened++;
      if (data.clicked) stats.totalClicked++;

      // Track Gmail accounts
      if (data.gmailAccount) {
        stats.gmailAccounts.add(data.gmailAccount);
      }

      // Track recipients
      if (data.recipient) {
        stats.recipients.add(data.recipient);
      }

      // Daily quota aggregation
      if (data.timestamp) {
        const date = data.timestamp.toDate().toISOString().split('T')[0];
        if (!stats.dailyQuotaUsed[date]) {
          stats.dailyQuotaUsed[date] = {
            sent: 0,
            delivered: 0,
            bounced: 0,
            failed: 0
          };
        }
        stats.dailyQuotaUsed[date].sent++;
        if (data.status === 'sent' || data.status === 'delivered') {
          stats.dailyQuotaUsed[date].delivered++;
        } else if (data.status === 'bounced') {
          stats.dailyQuotaUsed[date].bounced++;
        } else if (data.status === 'failed' || data.status === 'error') {
          stats.dailyQuotaUsed[date].failed++;
        }
      }

      // Hourly stats (last 24 hours)
      if (data.timestamp) {
        const hour = data.timestamp.toDate().toISOString().substring(0, 13); // YYYY-MM-DDTHH
        if (!stats.hourlyStats[hour]) {
          stats.hourlyStats[hour] = { sent: 0, delivered: 0, bounced: 0, failed: 0 };
        }
        stats.hourlyStats[hour].sent++;
        if (data.status === 'sent' || data.status === 'delivered') {
          stats.hourlyStats[hour].delivered++;
        } else if (data.status === 'bounced') {
          stats.hourlyStats[hour].bounced++;
        } else if (data.status === 'failed' || data.status === 'error') {
          stats.hourlyStats[hour].failed++;
        }
      }

      // Timestamps
      if (data.timestamp) {
        const timestamp = data.timestamp.toDate();
        if (!stats.timestamps.firstSent || timestamp < stats.timestamps.firstSent) {
          stats.timestamps.firstSent = timestamp;
        }
        if (!stats.timestamps.lastSent || timestamp > stats.timestamps.lastSent) {
          stats.timestamps.lastSent = timestamp;
        }
      }
    });

    // 4. Calculate derived metrics
    stats.openRate = stats.totalDelivered > 0
      ? (stats.totalOpened / stats.totalDelivered) * 100
      : 0;

    stats.clickRate = stats.totalDelivered > 0
      ? (stats.totalClicked / stats.totalDelivered) * 100
      : 0;

    stats.bounceRate = stats.totalSent > 0
      ? (stats.totalBounced / stats.totalSent) * 100
      : 0;

    stats.failureRate = stats.totalSent > 0
      ? (stats.totalFailed / stats.totalSent) * 100
      : 0;

    stats.deliveryRate = stats.totalSent > 0
      ? (stats.totalDelivered / stats.totalSent) * 100
      : 0;

    // 5. Convert Sets to Arrays
    stats.gmailAccounts = Array.from(stats.gmailAccounts);
    const totalRecipients = stats.recipients.size;
    delete stats.recipients; // Don't store recipient list (privacy)

    // 6. Add recipient stats
    stats.recipientStats = {
      totalRecipients,
      successfulSends: stats.totalDelivered,
      failedSends: stats.totalFailed + stats.totalBounced,
      averagePerRecipient: totalRecipients > 0
        ? stats.totalSent / totalRecipients
        : 0
    };

    // 7. Calculate performance metrics
    if (stats.timestamps.firstSent && stats.timestamps.lastSent) {
      const durationMs = stats.timestamps.lastSent - stats.timestamps.firstSent;
      const durationSeconds = durationMs / 1000;

      stats.performance = {
        totalDuration: durationSeconds,
        emailsPerSecond: durationSeconds > 0 ? stats.totalSent / durationSeconds : 0,
        emailsPerMinute: durationSeconds > 0 ? (stats.totalSent / durationSeconds) * 60 : 0,
        averageSendTime: stats.totalSent > 0 ? durationSeconds / stats.totalSent : 0
      };
    }

    // 8. Get campaign metadata
    const campaignDoc = await db.collection('campaigns').doc(campaignId).get();
    if (campaignDoc.exists) {
      const campaignData = campaignDoc.data();
      stats.metadata = {
        campaignName: campaignData.name || campaignData.campaignName,
        campaignType: campaignData.type || 'manual',
        status: campaignData.status,
        userId: campaignData.userId,
        userEmail: campaignData.userEmail,
        createdAt: campaignData.createdAt || campaignData.timestamp
      };
    }

    // 9. Add timestamp
    stats.lastUpdated = admin.firestore.FieldValue.serverTimestamp();
    stats.aggregatedAt = new Date().toISOString();

    // 10. Write to /analytics/{campaignId}
    await db.collection('analytics').doc(campaignId).set(stats, { merge: true });

    console.log(`✅ [Analytics] Campaign ${campaignId} aggregated: ${stats.totalSent} emails, ${stats.deliveryRate.toFixed(1)}% delivery rate`);

    return stats;
  } catch (error) {
    console.error(`❌ [Analytics] Error aggregating campaign ${campaignId}:`, error);
    throw error;
  }
}

/**
 * Incremental update (real-time) after each email sent
 * 
 * @param {string} campaignId - Campaign ID
 * @param {Object} sendLog - New sendLog entry
 */
async function incrementalUpdate(campaignId, sendLog) {
  const date = new Date().toISOString().split('T')[0];
  const hour = new Date().toISOString().substring(0, 13);

  try {
    const analyticsRef = db.collection('analytics').doc(campaignId);

    // Atomic increments
    const updates = {
      totalSent: admin.firestore.FieldValue.increment(1),
      lastUpdated: admin.firestore.FieldValue.serverTimestamp()
    };

    // Increment daily quota
    updates[`dailyQuotaUsed.${date}.sent`] = admin.firestore.FieldValue.increment(1);

    // Increment hourly stats
    updates[`hourlyStats.${hour}.sent`] = admin.firestore.FieldValue.increment(1);

    // Increment by status
    if (sendLog.status === 'sent' || sendLog.status === 'delivered') {
      updates.totalDelivered = admin.firestore.FieldValue.increment(1);
      updates[`dailyQuotaUsed.${date}.delivered`] = admin.firestore.FieldValue.increment(1);
      updates[`hourlyStats.${hour}.delivered`] = admin.firestore.FieldValue.increment(1);
    } else if (sendLog.status === 'bounced') {
      updates.totalBounced = admin.firestore.FieldValue.increment(1);
      updates[`dailyQuotaUsed.${date}.bounced`] = admin.firestore.FieldValue.increment(1);
      updates[`hourlyStats.${hour}.bounced`] = admin.firestore.FieldValue.increment(1);
    } else if (sendLog.status === 'failed' || sendLog.status === 'error') {
      updates.totalFailed = admin.firestore.FieldValue.increment(1);
      updates[`dailyQuotaUsed.${date}.failed`] = admin.firestore.FieldValue.increment(1);
      updates[`hourlyStats.${hour}.failed`] = admin.firestore.FieldValue.increment(1);
    }

    await analyticsRef.update(updates);

    console.log(`✅ [Analytics] Incremental update for campaign ${campaignId}`);
  } catch (error) {
    // If analytics doc doesn't exist, create it
    if (error.code === 'not-found') {
      await aggregateCampaignAnalytics(campaignId);
    } else {
      console.error(`❌ [Analytics] Error in incremental update:`, error);
    }
  }
}

/**
 * Aggregate analytics for a user (all campaigns)
 * 
 * @param {string} userId - User ID
 * @returns {Promise<Object>} User-level analytics
 */
async function aggregateUserAnalytics(userId) {
  console.log(`📊 [Analytics] Aggregating user: ${userId}`);

  try {
    // 1. Get all campaigns for user
    const campaignsSnapshot = await db.collection('campaigns')
      .where('userId', '==', userId)
      .get();

    if (campaignsSnapshot.empty) {
      console.log(`⚠️ [Analytics] No campaigns found for user: ${userId}`);
      return null;
    }

    // 2. Initialize user stats
    const userStats = {
      totalCampaigns: campaignsSnapshot.size,
      totalEmailsSent: 0,
      totalDelivered: 0,
      totalBounced: 0,
      totalFailed: 0,
      totalOpened: 0,
      totalClicked: 0,
      gmailAccounts: new Set(),
      campaignsList: []
    };

    // 3. Aggregate across all campaigns
    for (const campaignDoc of campaignsSnapshot.docs) {
      const campaignId = campaignDoc.id;
      const analyticsDoc = await db.collection('analytics').doc(campaignId).get();

      if (analyticsDoc.exists) {
        const data = analyticsDoc.data();
        userStats.totalEmailsSent += data.totalSent || 0;
        userStats.totalDelivered += data.totalDelivered || 0;
        userStats.totalBounced += data.totalBounced || 0;
        userStats.totalFailed += data.totalFailed || 0;
        userStats.totalOpened += data.totalOpened || 0;
        userStats.totalClicked += data.totalClicked || 0;

        // Track Gmail accounts
        if (data.gmailAccounts) {
          data.gmailAccounts.forEach(account => userStats.gmailAccounts.add(account));
        }

        // Add to campaigns list
        userStats.campaignsList.push({
          campaignId,
          name: data.metadata?.campaignName,
          totalSent: data.totalSent,
          deliveryRate: data.deliveryRate,
          createdAt: data.metadata?.createdAt
        });
      }
    }

    // 4. Calculate user-level metrics
    userStats.averageOpenRate = userStats.totalDelivered > 0
      ? (userStats.totalOpened / userStats.totalDelivered) * 100
      : 0;

    userStats.averageClickRate = userStats.totalDelivered > 0
      ? (userStats.totalClicked / userStats.totalDelivered) * 100
      : 0;

    userStats.averageDeliveryRate = userStats.totalEmailsSent > 0
      ? (userStats.totalDelivered / userStats.totalEmailsSent) * 100
      : 0;

    // 5. Convert Set to Array
    userStats.gmailAccounts = Array.from(userStats.gmailAccounts);

    // 6. Add timestamp
    userStats.lastUpdated = admin.firestore.FieldValue.serverTimestamp();
    userStats.aggregatedAt = new Date().toISOString();

    // 7. Write to /analytics/users/{userId}/summary
    await db.collection('analytics')
      .doc('users')
      .collection(userId)
      .doc('summary')
      .set(userStats, { merge: true });

    console.log(`✅ [Analytics] User ${userId} aggregated: ${userStats.totalCampaigns} campaigns, ${userStats.totalEmailsSent} emails`);

    return userStats;
  } catch (error) {
    console.error(`❌ [Analytics] Error aggregating user ${userId}:`, error);
    throw error;
  }
}

/**
 * Aggregate global stats for a specific date
 * 
 * @param {Date} date - Date to aggregate
 * @returns {Promise<Object>} Global analytics
 */
async function aggregateGlobalStats(date) {
  const dateStr = date.toISOString().split('T')[0];
  console.log(`📊 [Analytics] Aggregating global stats for: ${dateStr}`);

  try {
    // 1. Define date range
    const startOfDay = new Date(date);
    startOfDay.setHours(0, 0, 0, 0);
    const endOfDay = new Date(date);
    endOfDay.setHours(23, 59, 59, 999);

    // 2. Query all sendLog entries for the day
    const sendLogsSnapshot = await db.collection('sendLog')
      .where('timestamp', '>=', startOfDay)
      .where('timestamp', '<=', endOfDay)
      .get();

    // 3. Aggregate
    const globalStats = {
      date: dateStr,
      totalEmailsSent: sendLogsSnapshot.size,
      totalCampaigns: new Set(),
      activeUsers: new Set(),
      gmailAccounts: new Set()
    };

    sendLogsSnapshot.forEach(doc => {
      const data = doc.data();
      if (data.campaignId) globalStats.totalCampaigns.add(data.campaignId);
      if (data.userId) globalStats.activeUsers.add(data.userId);
      if (data.gmailAccount) globalStats.gmailAccounts.add(data.gmailAccount);
    });

    // 4. Convert Sets to counts
    globalStats.totalCampaigns = globalStats.totalCampaigns.size;
    globalStats.activeUsers = globalStats.activeUsers.size;
    globalStats.uniqueGmailAccounts = globalStats.gmailAccounts.size;
    delete globalStats.gmailAccounts;

    // 5. Calculate averages
    globalStats.averageEmailsPerCampaign = globalStats.totalCampaigns > 0
      ? globalStats.totalEmailsSent / globalStats.totalCampaigns
      : 0;

    globalStats.averageEmailsPerUser = globalStats.activeUsers > 0
      ? globalStats.totalEmailsSent / globalStats.activeUsers
      : 0;

    // 6. Add timestamp
    globalStats.updatedAt = admin.firestore.FieldValue.serverTimestamp();
    globalStats.aggregatedAt = new Date().toISOString();

    // 7. Write to /analytics/aggregates/daily/{date}
    await db.collection('analytics')
      .doc('aggregates')
      .collection('daily')
      .doc(dateStr)
      .set(globalStats, { merge: true });

    console.log(`✅ [Analytics] Global stats for ${dateStr}: ${globalStats.totalEmailsSent} emails, ${globalStats.totalCampaigns} campaigns, ${globalStats.activeUsers} users`);

    return globalStats;
  } catch (error) {
    console.error(`❌ [Analytics] Error aggregating global stats:`, error);
    throw error;
  }
}

module.exports = {
  aggregateCampaignAnalytics,
  incrementalUpdate,
  aggregateUserAnalytics,
  aggregateGlobalStats
};

