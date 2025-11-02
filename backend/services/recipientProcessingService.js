/**
 * Recipient Processing Service
 * 
 * Extracted from backend/routes/emailCampaigns.js (Phase 4A)
 * Handles recipient validation, tracking, progress calculation, and list management
 * 
 * @module services/recipientProcessingService
 */

const admin = require("firebase-admin");
const db = require("../db/connect");
const { safeUpdateCampaignProgress, nonBlockingUpdateCampaignProgress } = require("../utils/campaignProgressWrapper");
const { updateCampaignSummary } = require("../utils/campaignSummary");

console.log('📋 [RecipientProcessingService] Service initialized');

/**
 * Validate email format
 * 
 * @param {string} email - Email address to validate
 * @returns {boolean} True if email is valid
 */
function isValidEmail(email) {
  if (!email || typeof email !== 'string') {
    return false;
  }
  
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email.trim());
}

/**
 * Validate array of recipient emails
 * 
 * @param {Array<string>} recipients - Array of email addresses
 * @returns {Object} Validation result with valid/invalid lists
 */
function validateRecipients(recipients) {
  if (!Array.isArray(recipients)) {
    return {
      valid: [],
      invalid: [],
      error: 'Recipients must be an array'
    };
  }
  
  const valid = [];
  const invalid = [];
  
  recipients.forEach((email, index) => {
    if (isValidEmail(email)) {
      valid.push(email.trim().toLowerCase());
    } else {
      invalid.push({
        email: email,
        index: index,
        reason: 'Invalid email format'
      });
    }
  });
  
  console.log(`📋 [RecipientProcessing] Validated ${recipients.length} recipients: ${valid.length} valid, ${invalid.length} invalid`);
  
  return {
    valid,
    invalid,
    totalCount: recipients.length,
    validCount: valid.length,
    invalidCount: invalid.length
  };
}

/**
 * Remove duplicate recipients
 * 
 * @param {Array<string>} recipients - Array of email addresses
 * @returns {Object} Result with unique recipients and duplicates removed
 */
function removeDuplicateRecipients(recipients) {
  if (!Array.isArray(recipients)) {
    return {
      unique: [],
      duplicates: [],
      originalCount: 0,
      uniqueCount: 0
    };
  }
  
  const seen = new Set();
  const unique = [];
  const duplicates = [];
  
  recipients.forEach((email) => {
    const normalizedEmail = email.trim().toLowerCase();
    if (seen.has(normalizedEmail)) {
      duplicates.push(email);
    } else {
      seen.add(normalizedEmail);
      unique.push(normalizedEmail);
    }
  });
  
  console.log(`📋 [RecipientProcessing] Removed ${duplicates.length} duplicates from ${recipients.length} recipients`);
  
  return {
    unique,
    duplicates,
    originalCount: recipients.length,
    uniqueCount: unique.length,
    duplicatesRemoved: duplicates.length
  };
}

/**
 * Get pending (unsent) recipients for a campaign
 * 
 * @param {string} campaignId - Campaign ID
 * @returns {Promise<Array<string>>} Array of pending recipient emails
 */
async function getPendingRecipients(campaignId) {
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const campaignDoc = await campaignRef.get();
  
  if (!campaignDoc.exists) {
    throw new Error(`Campaign ${campaignId} not found`);
  }
  
  const campaign = campaignDoc.data();
  const allRecipients = campaign.recipients || [];
  
  // Get sent recipients from sendLog
  const sendLogSnapshot = await campaignRef.collection('sendLog')
    .where("status", "==", "sent")
    .get();
  
  const sentEmails = new Set(sendLogSnapshot.docs.map(doc => doc.data().recipientEmail));
  
  // Filter out already sent recipients
  const pending = allRecipients.filter(email => !sentEmails.has(email));
  
  console.log(`📋 [RecipientProcessing] Campaign ${campaignId}: ${pending.length} pending of ${allRecipients.length} total`);
  
  return pending;
}

/**
 * Get sent recipients for a campaign
 * 
 * @param {string} campaignId - Campaign ID
 * @returns {Promise<Array<Object>>} Array of sent recipient objects with metadata
 */
async function getSentRecipients(campaignId) {
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const sendLogSnapshot = await campaignRef.collection('sendLog')
    .where("status", "==", "sent")
    .orderBy("sentAt", "desc")
    .get();
  
  const sentRecipients = sendLogSnapshot.docs.map(doc => ({
    id: doc.id,
    ...doc.data()
  }));
  
  console.log(`📋 [RecipientProcessing] Campaign ${campaignId}: ${sentRecipients.length} sent recipients`);
  
  return sentRecipients;
}

/**
 * Get failed recipients for a campaign
 * 
 * @param {string} campaignId - Campaign ID
 * @returns {Promise<Array<Object>>} Array of failed recipient objects with error info
 */
async function getFailedRecipients(campaignId) {
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const sendLogSnapshot = await campaignRef.collection('sendLog')
    .where("status", "==", "failed")
    .orderBy("sentAt", "desc")
    .get();
  
  const failedRecipients = sendLogSnapshot.docs.map(doc => ({
    id: doc.id,
    ...doc.data()
  }));
  
  console.log(`📋 [RecipientProcessing] Campaign ${campaignId}: ${failedRecipients.length} failed recipients`);
  
  return failedRecipients;
}

/**
 * Calculate campaign progress from sendLog
 * 
 * @param {string} campaignId - Campaign ID
 * @returns {Promise<Object>} Progress object with counts and percentages
 */
async function calculateProgress(campaignId) {
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const campaignDoc = await campaignRef.get();
  
  if (!campaignDoc.exists) {
    throw new Error(`Campaign ${campaignId} not found`);
  }
  
  const campaign = campaignDoc.data();
  const totalRecipients = campaign.recipients?.length || 0;
  
  // Get sent count
  const sentSnapshot = await campaignRef.collection('sendLog')
    .where("status", "==", "sent")
    .get();
  const sentCount = sentSnapshot.size;
  
  // Get failed count
  const failedSnapshot = await campaignRef.collection('sendLog')
    .where("status", "==", "failed")
    .get();
  const failedCount = failedSnapshot.size;
  
  const pendingCount = Math.max(0, totalRecipients - sentCount - failedCount);
  const percentComplete = totalRecipients > 0 ? Math.round((sentCount / totalRecipients) * 100) : 0;
  const progress = `${sentCount}/${totalRecipients}`;
  
  const progressData = {
    totalRecipients,
    sentCount,
    failedCount,
    pendingCount,
    percentComplete,
    progress,
    isComplete: sentCount >= totalRecipients && totalRecipients > 0
  };
  
  console.log(`📊 [RecipientProcessing] Campaign ${campaignId} progress: ${progress} (${percentComplete}%)`);
  
  return progressData;
}

/**
 * Update campaign progress in Firestore (with triple-write resilience)
 * 
 * @param {string} campaignId - Campaign ID
 * @param {Object} updateData - Data to update
 * @param {string} userUid - User UID
 * @returns {Promise<Object>} Update result with success status
 */
async function updateCampaignProgressData(campaignId, updateData, userUid) {
  console.log(`📊 [RecipientProcessing] Updating campaign ${campaignId} with triple-write resilience`);
  
  // Use the triple-write wrapper for maximum resilience
  const result = await safeUpdateCampaignProgress(
    db.collection('campaigns').doc(campaignId),
    campaignId,
    updateData,
    { 
      source: 'recipientProcessingService',
      userUid: userUid 
    }
  );
  
  // Update campaign summary for fast dashboard queries
  if (userUid && updateData.sentCount !== undefined) {
    try {
      await updateCampaignSummary(userUid, campaignId, {
        sentCount: updateData.sentCount,
        progress: updateData.progress,
        percentComplete: updateData.percentComplete,
        status: updateData.status
      });
      console.log(`📊 [RecipientProcessing] Campaign summary updated for dashboard`);
    } catch (error) {
      console.warn(`⚠️ [RecipientProcessing] Failed to update campaign summary (non-blocking):`, error.message);
    }
  }
  
  return result;
}

/**
 * Mark recipient as sent in campaign
 * 
 * @param {string} campaignId - Campaign ID
 * @param {string} recipientEmail - Recipient email
 * @param {Object} metadata - Additional metadata (messageId, gmailAccount, etc.)
 * @returns {Promise<void>}
 */
async function markRecipientSent(campaignId, recipientEmail, metadata = {}) {
  const campaignRef = db.collection("campaigns").doc(campaignId);
  
  await campaignRef.collection('sendLog').add({
    recipientEmail,
    sentAt: new Date(),
    status: 'sent',
    ...metadata
  });
  
  console.log(`✅ [RecipientProcessing] Marked ${recipientEmail} as sent for campaign ${campaignId}`);
}

/**
 * Mark recipient as failed in campaign
 * 
 * @param {string} campaignId - Campaign ID
 * @param {string} recipientEmail - Recipient email
 * @param {string} error - Error message
 * @param {Object} metadata - Additional metadata (gmailAccount, errorType, etc.)
 * @returns {Promise<void>}
 */
async function markRecipientFailed(campaignId, recipientEmail, error, metadata = {}) {
  const campaignRef = db.collection("campaigns").doc(campaignId);
  
  await campaignRef.collection('sendLog').add({
    recipientEmail,
    sentAt: new Date(),
    status: 'failed',
    error,
    ...metadata
  });
  
  console.log(`❌ [RecipientProcessing] Marked ${recipientEmail} as failed for campaign ${campaignId}: ${error}`);
}

/**
 * Get recipient status (sent, failed, or pending)
 * 
 * @param {string} campaignId - Campaign ID
 * @param {string} recipientEmail - Recipient email
 * @returns {Promise<string>} Status: 'sent', 'failed', or 'pending'
 */
async function getRecipientStatus(campaignId, recipientEmail) {
  const campaignRef = db.collection("campaigns").doc(campaignId);
  
  // Check if sent
  const sentSnapshot = await campaignRef.collection('sendLog')
    .where("recipientEmail", "==", recipientEmail)
    .where("status", "==", "sent")
    .limit(1)
    .get();
  
  if (!sentSnapshot.empty) {
    return 'sent';
  }
  
  // Check if failed
  const failedSnapshot = await campaignRef.collection('sendLog')
    .where("recipientEmail", "==", recipientEmail)
    .where("status", "==", "failed")
    .limit(1)
    .get();
  
  if (!failedSnapshot.empty) {
    return 'failed';
  }
  
  return 'pending';
}

/**
 * Get detailed recipient information
 * 
 * @param {string} campaignId - Campaign ID
 * @param {string} recipientEmail - Recipient email
 * @returns {Promise<Object>} Detailed recipient info with status and history
 */
async function getRecipientInfo(campaignId, recipientEmail) {
  const status = await getRecipientStatus(campaignId, recipientEmail);
  
  const campaignRef = db.collection("campaigns").doc(campaignId);
  const historySnapshot = await campaignRef.collection('sendLog')
    .where("recipientEmail", "==", recipientEmail)
    .orderBy("sentAt", "desc")
    .get();
  
  const history = historySnapshot.docs.map(doc => ({
    id: doc.id,
    ...doc.data()
  }));
  
  return {
    email: recipientEmail,
    status,
    attempts: history.length,
    history
  };
}

// Export all recipient processing functions
module.exports = {
  // Validation
  isValidEmail,
  validateRecipients,
  removeDuplicateRecipients,
  
  // Recipient queries
  getPendingRecipients,
  getSentRecipients,
  getFailedRecipients,
  getRecipientStatus,
  getRecipientInfo,
  
  // Progress tracking
  calculateProgress,
  updateCampaignProgressData,
  
  // Status updates
  markRecipientSent,
  markRecipientFailed
};

