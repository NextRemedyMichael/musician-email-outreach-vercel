/**
 * FIRESTORE SERVICE
 * 
 * Purpose: Centralized Firestore operations for campaigns
 * Single responsibility: Database read/write operations
 * 
 * Phase 1: Foundation for one-source-of-truth architecture
 */

const db = require('../db/connect');
const admin = require('firebase-admin');

/**
 * Get all campaigns for a user
 * @param {string} userUid - User ID
 * @param {Object} options - Query options
 * @returns {Promise<Array>} Array of campaign objects
 */
async function getAllCampaigns(userUid, options = {}) {
  try {
    const {
      limit = 100,
      orderBy = 'createdAt',
      direction = 'desc',
      status = null
    } = options;

    let query = db.collection('campaigns')
      .where('userId', '==', userUid)
      .orderBy(orderBy, direction);

    if (status) {
      query = query.where('status', '==', status);
    }

    if (limit) {
      query = query.limit(limit);
    }

    const snapshot = await query.get();
    
    const campaigns = [];
    snapshot.forEach(doc => {
      const data = doc.data();
      campaigns.push({
        id: doc.id,
        ...data,
        // ✅ FIX #1: Add name fallback to emailSubject (Phase 3 parity fix)
        name: data.name || data.emailSubject || 'Untitled Campaign',
        emailSubject: data.emailSubject,
        // ✅ FIX #2 & #3: Normalize all timestamps to ISO strings (Phase 3 parity fix)
        createdAt: data.createdAt?.toDate?.()?.toISOString() || null,
        updatedAt: data.updatedAt?.toDate?.()?.toISOString() || null,
        completedAt: data.completedAt?.toDate?.()?.toISOString() || null,
      });
    });

    return campaigns;
  } catch (error) {
    console.error('❌ [FirestoreService] Error getting campaigns:', error);
    throw error;
  }
}

/**
 * Get single campaign by ID
 * @param {string} campaignId - Campaign ID
 * @returns {Promise<Object>} Campaign object
 */
async function getCampaignById(campaignId) {
  try {
    const campaignRef = db.collection('campaigns').doc(campaignId);
    const campaignDoc = await campaignRef.get();

    if (!campaignDoc.exists) {
      return null;
    }

    const data = campaignDoc.data();
    return {
      id: campaignDoc.id,
      ...data,
      // ✅ FIX #1: Add name fallback to emailSubject (Phase 3 parity fix)
      name: data.name || data.emailSubject || 'Untitled Campaign',
      emailSubject: data.emailSubject,
      // ✅ FIX #2 & #3: Normalize all timestamps to ISO strings (Phase 3 parity fix)
      createdAt: data.createdAt?.toDate?.()?.toISOString() || null,
      updatedAt: data.updatedAt?.toDate?.()?.toISOString() || null,
      completedAt: data.completedAt?.toDate?.()?.toISOString() || null,
    };
  } catch (error) {
    console.error(`❌ [FirestoreService] Error getting campaign ${campaignId}:`, error);
    throw error;
  }
}

/**
 * Update campaign fields
 * @param {string} campaignId - Campaign ID
 * @param {Object} updates - Fields to update
 * @returns {Promise<Object>} Updated campaign
 */
async function updateCampaign(campaignId, updates) {
  try {
    const campaignRef = db.collection('campaigns').doc(campaignId);
    
    // Add timestamp
    const updateData = {
      ...updates,
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    await campaignRef.update(updateData);

    // Return updated campaign
    return await getCampaignById(campaignId);
  } catch (error) {
    console.error(`❌ [FirestoreService] Error updating campaign ${campaignId}:`, error);
    throw error;
  }
}

/**
 * Get sendLog count and timestamps for a campaign
 * @param {string} campaignId - Campaign ID
 * @returns {Promise<Object>} { totalSent, firstSent, lastSent }
 */
async function getSendLogStats(campaignId) {
  try {
    const sendLogSnapshot = await db.collection('campaigns')
      .doc(campaignId)
      .collection('sendLog')
      .where('status', '==', 'sent')
      .orderBy('sentAt', 'asc')
      .get();

    if (sendLogSnapshot.empty) {
      return {
        totalSent: 0,
        firstSent: null,
        lastSent: null
      };
    }

    const firstDoc = sendLogSnapshot.docs[0];
    const lastDoc = sendLogSnapshot.docs[sendLogSnapshot.size - 1];

    // ✅ FIX #2: Normalize sendLog timestamps to ISO strings (Phase 3 parity fix)
    return {
      totalSent: sendLogSnapshot.size,
      firstSent: firstDoc.data().sentAt?.toDate?.()?.toISOString() || null,
      lastSent: lastDoc.data().sentAt?.toDate?.()?.toISOString() || null
    };
  } catch (error) {
    console.error(`❌ [FirestoreService] Error getting sendLog stats for ${campaignId}:`, error);
    return {
      totalSent: 0,
      firstSent: null,
      lastSent: null
    };
  }
}

/**
 * Get campaigns with sendLog stats (enriched)
 * @param {string} userUid - User ID
 * @param {Object} options - Query options
 * @returns {Promise<Array>} Array of enriched campaign objects
 */
async function getCampaignsWithStats(userUid, options = {}) {
  try {
    const campaigns = await getAllCampaigns(userUid, options);
    
    // Enrich with sendLog stats
    const enrichedCampaigns = await Promise.all(
      campaigns.map(async (campaign) => {
        const stats = await getSendLogStats(campaign.id);
        return {
          ...campaign,
          ...stats,
          // Compute progress
          progress: campaign.totalRecipients > 0
            ? `${stats.totalSent}/${campaign.totalRecipients}`
            : '0/0',
          percentComplete: campaign.totalRecipients > 0
            ? Math.round((stats.totalSent / campaign.totalRecipients) * 100)
            : 0
        };
      })
    );

    return enrichedCampaigns;
  } catch (error) {
    console.error('❌ [FirestoreService] Error getting campaigns with stats:', error);
    throw error;
  }
}

module.exports = {
  getAllCampaigns,
  getCampaignById,
  updateCampaign,
  getSendLogStats,
  getCampaignsWithStats
};

