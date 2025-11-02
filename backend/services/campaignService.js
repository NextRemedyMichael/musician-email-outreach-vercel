/**
 * ✅ CAMPAIGN SERVICE - Centralized Campaign Logic
 * 
 * This service centralizes campaign-related operations to avoid code duplication
 * and ensure consistency across different parts of the application.
 */

const db = require("../db/connect");
const { getUserUid } = require("../middlewares/authenticateToken");
const { CAMPAIGN_STATUS, PAYMENT_STATUS, CONTACT_TIERS, CAMPAIGN_LIMITS } = require("../constants/campaignStatus");

/**
 * Get campaign from campaigns collection (single source of truth)
 * @param {string} campaignId - Campaign ID
 * @returns {Object} { campaignRef, campaignDoc, campaignData, source, exists }
 */
async function getCampaignFromCampaignsCollection(campaignId) {
  // ✅ MIGRATION: Only use campaigns/ collection - single source of truth
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const campaignDoc = await campaignRef.get();
  const source = 'campaigns';

  return {
    campaignRef,
    campaignDoc,
    campaignData: campaignDoc.exists ? campaignDoc.data() : null,
    source,
    exists: campaignDoc.exists
  };
}

/**
 * Validate campaign data structure with comprehensive checks
 * @param {Object} campaign - Campaign data
 * @returns {Object} { isValid, errors, warnings }
 */
function validateCampaignData(campaign) {
  const errors = [];
  const warnings = [];

  if (!campaign) {
    errors.push("Campaign data is null or undefined");
    return { isValid: false, errors, warnings };
  }

  // Validate status
  if (!Object.values(CAMPAIGN_STATUS).includes(campaign.status)) {
    errors.push(`Invalid status: ${campaign.status}. Must be one of: ${Object.values(CAMPAIGN_STATUS).join(', ')}`);
  }

  // Validate payment status
  if (!Object.values(PAYMENT_STATUS).includes(campaign.paymentStatus)) {
    errors.push(`Invalid paymentStatus: ${campaign.paymentStatus}. Must be one of: ${Object.values(PAYMENT_STATUS).join(', ')}`);
  }

  // Validate recipients
  if (campaign.recipients !== undefined && !Array.isArray(campaign.recipients)) {
    errors.push(`Recipients must be an array, got: ${typeof campaign.recipients}`);
  } else if (Array.isArray(campaign.recipients)) {
    const invalidEmails = campaign.recipients.filter(email => 
      !email || 
      typeof email !== 'string' || 
      !email.includes('@') || 
      !email.includes('.') ||
      email.length < 5
    );
    
    if (invalidEmails.length > 0) {
      warnings.push(`Found ${invalidEmails.length} invalid email addresses in recipients`);
    }
  }

  // Validate sentRecipients
  if (campaign.sentRecipients !== undefined && !Array.isArray(campaign.sentRecipients)) {
    warnings.push(`sentRecipients should be an array, got: ${typeof campaign.sentRecipients}`);
  }

  // Validate pendingRecipients
  if (campaign.pendingRecipients !== undefined && !Array.isArray(campaign.pendingRecipients)) {
    warnings.push(`pendingRecipients should be an array, got: ${typeof campaign.pendingRecipients}`);
  }

  // Validate user identification
  if (!campaign.userId && !campaign.userEmail) {
    errors.push("Campaign must have either userId or userEmail");
  }

  // Validate contact tier
  if (campaign.contactTier && !Object.values(CONTACT_TIERS).includes(campaign.contactTier)) {
    warnings.push(`Invalid contactTier: ${campaign.contactTier}. Should be one of: ${Object.values(CONTACT_TIERS).join(', ')}`);
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings
  };
}

/**
 * Check if campaign is ready to run with detailed validation
 * @param {Object} campaign - Campaign data
 * @returns {Object} { canRun, reasons, readyForPayment, readyForRecipients }
 */
function checkCampaignReadyToRun(campaign) {
  const reasons = [];
  let readyForPayment = false;
  let readyForRecipients = false;

  // Status check
  if (campaign.status !== CAMPAIGN_STATUS.PENDING) {
    reasons.push(`status is ${campaign.status}, expected '${CAMPAIGN_STATUS.PENDING}'`);
  }

  // Payment check
  if (campaign.paymentStatus !== PAYMENT_STATUS.PAID) {
    reasons.push(`paymentStatus is ${campaign.paymentStatus}, expected '${PAYMENT_STATUS.PAID}'`);
  } else {
    readyForPayment = true;
  }

  // Recipients check
  if (!campaign.recipients || !Array.isArray(campaign.recipients) || campaign.recipients.length === 0) {
    reasons.push('no recipients available');
  } else {
    readyForRecipients = true;
  }

  return {
    canRun: reasons.length === 0,
    reasons,
    readyForPayment,
    readyForRecipients
  };
}

/**
 * Get user UID from campaign data with fallback
 * @param {Object} campaign - Campaign data
 * @returns {string} User UID
 */
async function getUserUidFromCampaign(campaign) {
  if (campaign.userId) {
    return campaign.userId;
  }
  
  if (campaign.userEmail) {
    return await getUserUid(campaign.userEmail);
  }
  
  throw new Error("Cannot determine user UID from campaign data - missing both userId and userEmail");
}

/**
 * Update campaign metrics safely (works with both collections)
 * @param {string} campaignId - Campaign ID
 * @param {Object} metrics - Metrics to update
 * @returns {boolean} Success status
 */
async function updateCampaignMetrics(campaignId, metrics) {
  try {
    const { campaignRef, exists } = await getCampaignFromCampaignsCollection(campaignId);
    
    if (exists) {
      await campaignRef.update(metrics);
      return true;
    } else {
      console.warn(`⚠️ Campaign ${campaignId} not found in campaigns collection for metrics update`);
      return false;
    }
  } catch (error) {
    console.error(`❌ Error updating campaign metrics for ${campaignId}:`, error.message);
    return false;
  }
}

/**
 * Normalize campaign data structure for consistent frontend consumption
 * @param {Object} campaignData - Raw campaign data from Firestore
 * @returns {Object} Normalized campaign data
 */
function normalizeCampaignData(campaignData) {
  if (!campaignData) return null;

  return {
    ...campaignData,
    // Ensure status fields have defaults
    status: campaignData.status || CAMPAIGN_STATUS.DRAFT,
    paymentStatus: campaignData.paymentStatus || PAYMENT_STATUS.UNPAID,
    
    // Ensure array fields are always arrays
    recipients: Array.isArray(campaignData.recipients) ? campaignData.recipients : [],
    sentRecipients: Array.isArray(campaignData.sentRecipients) ? campaignData.sentRecipients : [],
    pendingRecipients: Array.isArray(campaignData.pendingRecipients) ? campaignData.pendingRecipients : [],
    
    // Ensure numeric fields have defaults
    sentCount: campaignData.sentCount || 0,
    openedCount: campaignData.openedCount || 0,
    responses: campaignData.responses || 0,
    
    // Ensure boolean fields have defaults
    paused: campaignData.paused || false
  };
}

/**
 * Calculate campaign pricing based on contact tier
 * @param {string} contactTier - Contact tier (500 or 1000)
 * @returns {number} Price in GBP
 */
function calculateCampaignPrice(contactTier) {
  if (contactTier === CONTACT_TIERS.TIER_1000) {
    return 25;
  } else if (contactTier === CONTACT_TIERS.TIER_500) {
    return 15;
  } else {
    throw new Error(`Invalid contact tier: ${contactTier}`);
  }
}

module.exports = {
  getCampaignFromBothCollections: getCampaignFromCampaignsCollection, // ✅ MIGRATION: Alias for backward compatibility
  getCampaignFromCampaignsCollection,
  validateCampaignData,
  checkCampaignReadyToRun,
  getUserUidFromCampaign,
  updateCampaignMetrics,
  normalizeCampaignData,
  calculateCampaignPrice
};