/**
 * Campaign Data Service
 * 
 * Extracted from emailCampaigns.js as part of Phase 3 refactor
 * Contains data access logic for campaign operations
 * 
 * Responsibilities:
 * - Firestore queries for campaigns
 * - Data transformation and normalization
 * - Campaign statistics calculations
 */

const admin = require('firebase-admin');
const db = require("../db/connect");
const moment = require('moment');

/**
 * Fetch campaign by ID
 * @param {string} campaignId - Campaign document ID
 * @returns {Object|null} - Campaign data with ID or null if not found
 */
async function getCampaignById(campaignId) {
  try {
    const campaignRef = db.collection("campaigns").doc(campaignId);
    const campaignSnap = await campaignRef.get();

    if (!campaignSnap.exists) {
      return null;
    }

    return {
      id: campaignSnap.id,
      ...campaignSnap.data()
    };
  } catch (error) {
    console.error(`❌ Error fetching campaign ${campaignId}:`, error);
    throw error;
  }
}

/**
 * Fetch all campaigns for a user
 * @param {string} userUid - User UID
 * @param {Object} options - Query options (orderBy, limit, etc.)
 * @returns {Array} - Array of campaign objects
 */
async function getCampaignsByUser(userUid, options = {}) {
  try {
    const {
      orderBy = 'createdAt',
      orderDirection = 'desc',
      limit = null,
      status = null
    } = options;

    let query = db
      .collection("campaigns")
      .where("userId", "==", userUid);

    // Add status filter if provided
    if (status) {
      query = query.where("status", "==", status);
    }

    // Add ordering
    query = query.orderBy(orderBy, orderDirection);

    // Add limit if provided
    if (limit) {
      query = query.limit(limit);
    }

    const snapshot = await query.get();

    const campaigns = [];
    snapshot.forEach(doc => {
      campaigns.push({
        id: doc.id,
        ...doc.data()
      });
    });

    return campaigns;
  } catch (error) {
    console.error(`❌ Error fetching campaigns for user ${userUid}:`, error);
    throw error;
  }
}

/**
 * Update campaign fields
 * @param {string} campaignId - Campaign document ID
 * @param {Object} updateData - Fields to update
 * @returns {void}
 */
async function updateCampaignFields(campaignId, updateData) {
  try {
    const campaignRef = db.collection("campaigns").doc(campaignId);
    
    // Add timestamp
    const dataWithTimestamp = {
      ...updateData,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    await campaignRef.update(dataWithTimestamp);
    
    console.log(`✅ Campaign ${campaignId} updated:`, Object.keys(updateData));
  } catch (error) {
    console.error(`❌ Error updating campaign ${campaignId}:`, error);
    throw error;
  }
}

/**
 * Delete campaign
 * @param {string} campaignId - Campaign document ID
 * @returns {void}
 */
async function deleteCampaignById(campaignId) {
  try {
    const campaignRef = db.collection("campaigns").doc(campaignId);
    await campaignRef.delete();
    console.log(`✅ Campaign ${campaignId} deleted`);
  } catch (error) {
    console.error(`❌ Error deleting campaign ${campaignId}:`, error);
    throw error;
  }
}

/**
 * Check if campaign belongs to user
 * @param {string} campaignId - Campaign document ID
 * @param {string} userUid - User UID
 * @returns {boolean} - True if campaign belongs to user
 */
async function campaignBelongsToUser(campaignId, userUid) {
  try {
    const campaign = await getCampaignById(campaignId);
    
    if (!campaign) {
      return false;
    }

    return campaign.userId === userUid;
  } catch (error) {
    console.error(`❌ Error checking campaign ownership:`, error);
    return false;
  }
}

/**
 * Get campaign statistics for a user
 * @param {string} userUid - User UID
 * @returns {Object} - Statistics object
 */
async function getUserCampaignStats(userUid) {
  try {
    const campaigns = await getCampaignsByUser(userUid);

    const stats = {
      total: campaigns.length,
      draft: 0,
      active: 0,
      paused: 0,
      completed: 0,
      totalEmailsSent: 0,
      totalRecipients: 0
    };

    campaigns.forEach(campaign => {
      // Count by status
      const status = (campaign.status || 'draft').toLowerCase();
      if (stats.hasOwnProperty(status)) {
        stats[status]++;
      }

      // Aggregate totals
      stats.totalEmailsSent += campaign.sentCount || 0;
      stats.totalRecipients += campaign.totalRecipients || 0;
    });

    return stats;
  } catch (error) {
    console.error(`❌ Error calculating user campaign stats:`, error);
    throw error;
  }
}

/**
 * Get campaigns pending to run (status: running, paused with pendingCount > 0)
 * @param {string} userUid - User UID
 * @returns {Array} - Array of pending campaigns
 */
async function getPendingCampaigns(userUid) {
  try {
    const campaigns = await getCampaignsByUser(userUid);

    return campaigns.filter(campaign => {
      const status = (campaign.status || '').toLowerCase();
      const pendingCount = campaign.pendingCount || 0;

      return (status === 'running' || (status === 'paused' && pendingCount > 0));
    });
  } catch (error) {
    console.error(`❌ Error fetching pending campaigns:`, error);
    throw error;
  }
}

/**
 * Calculate campaign progress percentage
 * @param {number} sentCount - Number of emails sent
 * @param {number} totalRecipients - Total recipients
 * @returns {number} - Progress percentage (0-100)
 */
function calculateCampaignProgress(sentCount, totalRecipients) {
  if (!totalRecipients || totalRecipients === 0) {
    return 0;
  }

  const progress = Math.round((sentCount / totalRecipients) * 100);
  return Math.min(progress, 100); // Cap at 100%
}

/**
 * Normalize campaign data for API response
 * @param {Object} campaign - Raw campaign data from Firestore
 * @returns {Object} - Normalized campaign object
 */
function normalizeCampaignData(campaign) {
  return {
    id: campaign.id,
    emailSubject: campaign.emailSubject || campaign.name || '',
    emailBody: campaign.emailBody || campaign.emailContent || '',
    status: campaign.status || 'draft',
    sentCount: campaign.sentCount || 0,
    pendingCount: campaign.pendingCount || 0,
    totalRecipients: campaign.totalRecipients || campaign.recipientsCount || 0,
    percentComplete: campaign.percentComplete || 0,
    gmailAccount: campaign.gmailAccount || '',
    searchTerm: campaign.searchTerm || '',
    contactTier: campaign.contactTier || '500',
    contentVariations: campaign.contentVariations || [],
    createdAt: campaign.createdAt,
    updatedAt: campaign.updatedAt,
    lastSent: campaign.lastSent,
    paymentStatus: campaign.paymentStatus || 'pending'
  };
}

/**
 * Batch update campaigns
 * @param {Array} updates - Array of {campaignId, updateData} objects
 * @returns {void}
 */
async function batchUpdateCampaigns(updates) {
  try {
    const batch = db.batch();

    updates.forEach(({ campaignId, updateData }) => {
      const campaignRef = db.collection("campaigns").doc(campaignId);
      batch.update(campaignRef, {
        ...updateData,
        updatedAt: admin.firestore.FieldValue.serverTimestamp()
      });
    });

    await batch.commit();
    console.log(`✅ Batch updated ${updates.length} campaigns`);
  } catch (error) {
    console.error('❌ Error in batch update:', error);
    throw error;
  }
}

module.exports = {
  getCampaignById,
  getCampaignsByUser,
  updateCampaignFields,
  deleteCampaignById,
  campaignBelongsToUser,
  getUserCampaignStats,
  getPendingCampaigns,
  calculateCampaignProgress,
  normalizeCampaignData,
  batchUpdateCampaigns
};

