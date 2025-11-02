/**
 * CAMPAIGN SUMMARY UTILITY
 * 
 * Purpose: Create lightweight summary documents for fast dashboard queries
 * without scanning full campaign documents with large recipient arrays.
 * 
 * Collection Structure:
 * campaign_summary/
 *   {userUid}/
 *     campaigns/
 *       {campaignId}/
 *         - campaignId: string
 *         - userUid: string
 *         - gmailAccount: string
 *         - emailSubject: string
 *         - targetCountry: string
 *         - status: string (draft, pending, running, completed, failed)
 *         - paused: boolean
 *         - paymentStatus: string (unpaid, pending, paid)
 *         - lastSent: Timestamp
 *         - firstSent: Timestamp
 *         - totalSent: number
 *         - totalRecipients: number
 *         - dailyQuota: number (from quota counter)
 *         - createdAt: Timestamp
 *         - updatedAt: Timestamp
 * 
 * Guardrails:
 * - Summaries are ADDITIVE ONLY - never replace main campaign documents
 * - All queries must have fallback to main campaign documents
 * - Missing summaries should trigger automatic creation, not errors
 * - Never change campaign status format (keep: draft, pending, running, completed, failed)
 * - Paused campaigns: status="running" + paused=true (NEVER status="paused")
 */

const admin = require('firebase-admin');
const db = require('../db/connect');
const { getDailyQuotaCount } = require('./quotaCounter');

/**
 * Create a campaign summary document
 * Called when a new campaign is created
 * 
 * @param {string} userUid - User ID
 * @param {string} campaignId - Campaign ID
 * @param {Object} campaignData - Campaign data from main document
 * @returns {Promise<void>}
 */
async function createCampaignSummary(userUid, campaignId, campaignData) {
  try {
    const summaryRef = db.collection('campaign_summary')
      .doc(userUid)
      .collection('campaigns')
      .doc(campaignId);

    // Get daily quota from quota counter (Phase 1)
    let dailyQuota = 0;
    if (campaignData.gmailAccount) {
      const quotaCount = await getDailyQuotaCount(campaignData.gmailAccount);
      dailyQuota = quotaCount || 0;
    }

    const summary = {
      campaignId: campaignId,
      userUid: userUid,
      gmailAccount: campaignData.gmailAccount || '',
      emailSubject: campaignData.emailSubject || campaignData.campaignName || '',
      targetCountry: campaignData.targetCountry || '',
      status: campaignData.status || 'draft',
      paused: campaignData.paused || false,
      paymentStatus: campaignData.paymentStatus || 'unpaid',
      lastSent: campaignData.lastSent || campaignData.lastSentAt || null,
      firstSent: campaignData.firstSent || campaignData.firstSentAt || null,
      totalSent: campaignData.sentCount || campaignData.emailsSent || 0,
      totalRecipients: campaignData.totalRecipients || (campaignData.recipients?.length) || 0,
      dailyQuota: dailyQuota,
      createdAt: campaignData.createdAt || admin.firestore.FieldValue.serverTimestamp(),
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    await summaryRef.set(summary);
    
    console.log(`✅ Campaign summary created: ${campaignId} for user ${userUid}`);
    return summary;
  } catch (error) {
    console.error(`❌ Error creating campaign summary for ${campaignId}:`, error);
    // Don't throw - summary creation failures shouldn't block campaign creation
    return null;
  }
}

/**
 * Update an existing campaign summary
 * Called when campaign data changes (status, sent count, etc.)
 * 
 * @param {string} userUid - User ID
 * @param {string} campaignId - Campaign ID
 * @param {Object} updates - Fields to update
 * @returns {Promise<void>}
 */
async function updateCampaignSummary(userUid, campaignId, updates) {
  try {
    const summaryRef = db.collection('campaign_summary')
      .doc(userUid)
      .collection('campaigns')
      .doc(campaignId);

    // Check if summary exists, create if missing (auto-healing)
    const summaryDoc = await summaryRef.get();
    
    if (!summaryDoc.exists) {
      console.warn(`⚠️ Summary missing for ${campaignId}, will be created on next campaign load`);
      // Don't create here - let the next campaign load trigger creation
      return null;
    }

    // Add updatedAt timestamp
    const updateData = {
      ...updates,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    await summaryRef.update(updateData);
    
    console.log(`✅ Campaign summary updated: ${campaignId}`, Object.keys(updates));
    return updateData;
  } catch (error) {
    console.error(`❌ Error updating campaign summary for ${campaignId}:`, error);
    // Don't throw - summary update failures shouldn't break campaign operations
    return null;
  }
}

/**
 * Increment totalSent counter in summary
 * Called after each successful email send
 * 
 * @param {string} userUid - User ID
 * @param {string} campaignId - Campaign ID
 * @returns {Promise<number>} - New totalSent count, or null on error
 */
async function incrementSummarySentCount(userUid, campaignId) {
  try {
    const summaryRef = db.collection('campaign_summary')
      .doc(userUid)
      .collection('campaigns')
      .doc(campaignId);

    // Use transaction for atomic increment
    const newCount = await db.runTransaction(async (transaction) => {
      const summaryDoc = await transaction.get(summaryRef);
      
      if (!summaryDoc.exists) {
        console.warn(`⚠️ Summary doesn't exist for ${campaignId}, skipping increment`);
        return null;
      }

      const currentCount = summaryDoc.data().totalSent || 0;
      const newCount = currentCount + 1;

      transaction.update(summaryRef, {
        totalSent: newCount,
        lastSent: admin.firestore.FieldValue.serverTimestamp(),
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      });

      return newCount;
    });

    if (newCount !== null) {
      console.log(`✅ Summary sent count incremented: ${campaignId} → ${newCount}`);
    }
    
    return newCount;
  } catch (error) {
    console.error(`❌ Error incrementing summary sent count for ${campaignId}:`, error);
    // Don't throw - summary increment failures shouldn't block email sending
    return null;
  }
}

/**
 * Get campaign summaries for a user (fast query)
 * 
 * @param {string} userUid - User ID
 * @param {Object} options - Query options
 * @param {number} options.limit - Number of results (default: 20)
 * @param {string} options.orderBy - Field to sort by (default: 'createdAt')
 * @param {string} options.orderDirection - Sort direction (default: 'desc')
 * @param {DocumentSnapshot} options.startAfter - Pagination cursor
 * @returns {Promise<Object>} - { summaries, hasMore, lastVisible }
 */
async function getCampaignSummaries(userUid, options = {}) {
  try {
    const {
      limit = 20,
      orderBy = 'createdAt',
      orderDirection = 'desc',
      startAfter = null
    } = options;

    let query = db.collection('campaign_summary')
      .doc(userUid)
      .collection('campaigns')
      .orderBy(orderBy, orderDirection)
      .limit(limit + 1); // Get one extra to check if there are more

    if (startAfter) {
      query = query.startAfter(startAfter);
    }

    const snapshot = await query.get();
    
    const hasMore = snapshot.docs.length > limit;
    const summaries = snapshot.docs
      .slice(0, limit)
      .map(doc => ({
        id: doc.id,
        ...doc.data()
      }));

    const lastVisible = summaries.length > 0 
      ? snapshot.docs[summaries.length - 1]
      : null;

    console.log(`📊 Retrieved ${summaries.length} campaign summaries for user ${userUid}`);
    
    return {
      summaries,
      hasMore,
      lastVisible
    };
  } catch (error) {
    console.error(`❌ Error getting campaign summaries for user ${userUid}:`, error);
    throw error; // This should trigger fallback to main campaign query
  }
}

/**
 * Get a single campaign summary
 * 
 * @param {string} userUid - User ID
 * @param {string} campaignId - Campaign ID
 * @returns {Promise<Object|null>} - Summary data or null if not found
 */
async function getCampaignSummary(userUid, campaignId) {
  try {
    const summaryDoc = await db.collection('campaign_summary')
      .doc(userUid)
      .collection('campaigns')
      .doc(campaignId)
      .get();

    if (!summaryDoc.exists) {
      console.warn(`⚠️ Summary not found for campaign ${campaignId}`);
      return null;
    }

    return {
      id: summaryDoc.id,
      ...summaryDoc.data()
    };
  } catch (error) {
    console.error(`❌ Error getting campaign summary for ${campaignId}:`, error);
    return null;
  }
}

/**
 * Delete a campaign summary
 * Called when a campaign is deleted
 * 
 * @param {string} userUid - User ID
 * @param {string} campaignId - Campaign ID
 * @returns {Promise<void>}
 */
async function deleteCampaignSummary(userUid, campaignId) {
  try {
    await db.collection('campaign_summary')
      .doc(userUid)
      .collection('campaigns')
      .doc(campaignId)
      .delete();

    console.log(`✅ Campaign summary deleted: ${campaignId}`);
  } catch (error) {
    console.error(`❌ Error deleting campaign summary for ${campaignId}:`, error);
    // Don't throw - summary deletion failures shouldn't block campaign deletion
  }
}

/**
 * Rebuild summary from main campaign document (healing function)
 * Useful for migrating existing campaigns to summary system
 * 
 * @param {string} userUid - User ID
 * @param {string} campaignId - Campaign ID
 * @returns {Promise<Object|null>} - New summary or null on error
 */
async function rebuildCampaignSummary(userUid, campaignId) {
  try {
    // Get main campaign document
    const campaignDoc = await db.collection('campaigns')
      .doc(campaignId)
      .get();

    if (!campaignDoc.exists) {
      console.error(`❌ Campaign ${campaignId} not found, cannot rebuild summary`);
      return null;
    }

    const campaignData = campaignDoc.data();
    
    // Create summary from campaign data
    const summary = await createCampaignSummary(userUid, campaignId, campaignData);
    
    console.log(`✅ Campaign summary rebuilt: ${campaignId}`);
    return summary;
  } catch (error) {
    console.error(`❌ Error rebuilding campaign summary for ${campaignId}:`, error);
    return null;
  }
}

/**
 * Batch rebuild summaries for a user (migration tool)
 * 
 * @param {string} userUid - User ID
 * @param {number} limit - Max campaigns to rebuild (default: 100)
 * @returns {Promise<Object>} - { success, failed, total }
 */
async function rebuildAllSummaries(userUid, limit = 100) {
  try {
    console.log(`🔄 Starting batch rebuild of summaries for user ${userUid}...`);
    
    // Get all campaigns for user
    const campaignsSnapshot = await db.collection('campaigns')
      .where('userId', '==', userUid)
      .limit(limit)
      .get();

    let success = 0;
    let failed = 0;

    for (const doc of campaignsSnapshot.docs) {
      const result = await rebuildCampaignSummary(userUid, doc.id);
      if (result) {
        success++;
      } else {
        failed++;
      }
    }

    const total = campaignsSnapshot.size;
    
    console.log(`✅ Batch rebuild complete: ${success} succeeded, ${failed} failed, ${total} total`);
    
    return { success, failed, total };
  } catch (error) {
    console.error(`❌ Error in batch rebuild for user ${userUid}:`, error);
    return { success: 0, failed: 0, total: 0, error: error.message };
  }
}

module.exports = {
  // Core CRUD functions
  createCampaignSummary,
  updateCampaignSummary,
  incrementSummarySentCount,
  deleteCampaignSummary,
  
  // Query functions
  getCampaignSummaries,
  getCampaignSummary,
  
  // Healing/migration functions
  rebuildCampaignSummary,
  rebuildAllSummaries
};

