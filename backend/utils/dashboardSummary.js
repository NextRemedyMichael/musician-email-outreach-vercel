/**
 * DASHBOARD SUMMARY UTILITIES
 * 
 * Manages incremental updates to dashboard summary documents for instant page loads.
 * 
 * Summary Structure:
 * - dashboardSummaries/{userId} → Overall totals
 * - dailySummaries/{userId}_{date} → Daily breakdowns for graphs
 * 
 * This eliminates the need to iterate through all campaigns on every dashboard load.
 */

const admin = require('firebase-admin');
const db = require('../db/connect');

/**
 * Increment total emails sent counter
 * Called after each successful email send
 */
async function incrementTotalEmailsSent(userId, count = 1) {
  try {
    const summaryRef = db.collection('dashboardSummaries').doc(userId);
    
    await summaryRef.set({
      totalEmailsSent: admin.firestore.FieldValue.increment(count),
      lastUpdated: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    
    console.log(`✅ [DashboardSummary] Incremented totalEmailsSent for user ${userId} by ${count}`);
  } catch (error) {
    console.error(`❌ [DashboardSummary] Failed to increment totalEmailsSent:`, error.message);
    // Non-blocking - don't throw
  }
}

/**
 * Increment daily emails sent counter (for graph)
 * Called after each successful email send
 */
async function incrementDailyEmailsSent(userId, date, count = 1) {
  try {
    const dateStr = date instanceof Date ? date.toISOString().split('T')[0] : date;
    const dailyRef = db.collection('dailySummaries').doc(`${userId}_${dateStr}`);
    
    await dailyRef.set({
      userId: userId,
      date: dateStr,
      emailsSent: admin.firestore.FieldValue.increment(count),
      lastUpdated: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    
    console.log(`✅ [DashboardSummary] Incremented daily emails for ${dateStr} by ${count}`);
  } catch (error) {
    console.error(`❌ [DashboardSummary] Failed to increment daily emails:`, error.message);
    // Non-blocking - don't throw
  }
}

/**
 * Update campaign counters when campaign is created
 */
async function incrementCampaignCreated(userId, date) {
  try {
    const summaryRef = db.collection('dashboardSummaries').doc(userId);
    const dateStr = date instanceof Date ? date.toISOString().split('T')[0] : date;
    const dailyRef = db.collection('dailySummaries').doc(`${userId}_${dateStr}`);
    
    await Promise.all([
      // Update overall totals
      summaryRef.set({
        totalCampaigns: admin.firestore.FieldValue.increment(1),
        lastUpdated: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true }),
      
      // Update daily totals (for graph)
      dailyRef.set({
        userId: userId,
        date: dateStr,
        campaignsCreated: admin.firestore.FieldValue.increment(1),
        lastUpdated: admin.firestore.FieldValue.serverTimestamp()
      }, { merge: true })
    ]);
    
    console.log(`✅ [DashboardSummary] Incremented totalCampaigns for user ${userId}`);
  } catch (error) {
    console.error(`❌ [DashboardSummary] Failed to increment campaign created:`, error.message);
    // Non-blocking - don't throw
  }
}

/**
 * Update campaign status counters when campaign status changes
 */
async function updateCampaignStatus(userId, oldStatus, newStatus) {
  try {
    const summaryRef = db.collection('dashboardSummaries').doc(userId);
    const updates = { lastUpdated: admin.firestore.FieldValue.serverTimestamp() };
    
    // Handle status transitions
    if (oldStatus === 'running' || oldStatus === 'pending') {
      if (newStatus === 'completed') {
        updates.activeCampaigns = admin.firestore.FieldValue.increment(-1);
        updates.completedCampaigns = admin.firestore.FieldValue.increment(1);
      }
    } else if (oldStatus === 'draft' || oldStatus === 'pending') {
      if (newStatus === 'running') {
        updates.activeCampaigns = admin.firestore.FieldValue.increment(1);
      }
    } else if (oldStatus === 'running') {
      if (newStatus === 'paused') {
        // Still active, just paused - no change needed
      }
    }
    
    if (Object.keys(updates).length > 1) { // More than just lastUpdated
      await summaryRef.set(updates, { merge: true });
      console.log(`✅ [DashboardSummary] Updated status counters: ${oldStatus} → ${newStatus}`);
    }
  } catch (error) {
    console.error(`❌ [DashboardSummary] Failed to update campaign status:`, error.message);
    // Non-blocking - don't throw
  }
}

/**
 * Get dashboard summary (fast - single document read)
 */
async function getDashboardSummary(userId) {
  try {
    const summaryDoc = await db.collection('dashboardSummaries').doc(userId).get();
    
    if (!summaryDoc.exists) {
      // Return default structure if no summary exists yet
      return {
        totalCampaigns: 0,
        totalEmailsSent: 0,
        activeCampaigns: 0,
        completedCampaigns: 0,
        lastUpdated: null,
        needsBackfill: true
      };
    }
    
    return {
      ...summaryDoc.data(),
      needsBackfill: false
    };
  } catch (error) {
    console.error(`❌ [DashboardSummary] Failed to get dashboard summary:`, error.message);
    throw error;
  }
}

/**
 * Get daily summaries for graph (fast - read date range)
 */
async function getDailySummaries(userId, startDate, endDate) {
  try {
    const startStr = startDate instanceof Date ? startDate.toISOString().split('T')[0] : startDate;
    const endStr = endDate instanceof Date ? endDate.toISOString().split('T')[0] : endDate;
    
    // Query dailySummaries collection with userId and date range
    const dailySnapshot = await db.collection('dailySummaries')
      .where('userId', '==', userId)
      .where('date', '>=', startStr)
      .where('date', '<=', endStr)
      .orderBy('date', 'asc')
      .get();
    
    const dailyData = {};
    dailySnapshot.forEach(doc => {
      const data = doc.data();
      dailyData[data.date] = data;
    });
    
    return dailyData;
  } catch (error) {
    console.error(`❌ [DashboardSummary] Failed to get daily summaries:`, error.message);
    throw error;
  }
}

/**
 * Increment campaign completed counter (for daily stats)
 */
async function incrementCampaignCompleted(userId, date) {
  try {
    const dateStr = date instanceof Date ? date.toISOString().split('T')[0] : date;
    const dailyRef = db.collection('dailySummaries').doc(`${userId}_${dateStr}`);
    
    await dailyRef.set({
      userId: userId,
      date: dateStr,
      campaignsCompleted: admin.firestore.FieldValue.increment(1),
      lastUpdated: admin.firestore.FieldValue.serverTimestamp()
    }, { merge: true });
    
    console.log(`✅ [DashboardSummary] Incremented campaignsCompleted for ${dateStr}`);
  } catch (error) {
    console.error(`❌ [DashboardSummary] Failed to increment campaign completed:`, error.message);
    // Non-blocking - don't throw
  }
}

module.exports = {
  incrementTotalEmailsSent,
  incrementDailyEmailsSent,
  incrementCampaignCreated,
  updateCampaignStatus,
  incrementCampaignCompleted,
  getDashboardSummary,
  getDailySummaries
};

