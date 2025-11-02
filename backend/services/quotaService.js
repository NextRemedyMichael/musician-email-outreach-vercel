/**
 * QUOTA SERVICE
 * 
 * Purpose: Centralized daily quota operations
 * Single responsibility: Calculate and track Gmail daily sending limits (40/day)
 * 
 * Phase 1: Foundation for one-source-of-truth architecture
 */

const db = require('../db/connect');
const { getDailyQuotaHybrid } = require('../utils/quotaCounter');

const MAX_DAILY_QUOTA = 40;

/**
 * Get daily quota for a Gmail account
 * @param {string} gmailAccount - Gmail account email
 * @returns {Promise<Object>} { emailsSent, remaining, maxQuota, source }
 */
async function getDailyQuota(gmailAccount) {
  try {
    if (!gmailAccount || gmailAccount === 'N/A') {
      return {
        emailsSent: 0,
        remaining: MAX_DAILY_QUOTA,
        maxQuota: MAX_DAILY_QUOTA,
        source: 'no_account'
      };
    }

    // Use hybrid system from quotaCounter
    const quota = await getDailyQuotaHybrid(gmailAccount);
    
    return quota;
  } catch (error) {
    console.error(`❌ [QuotaService] Error getting quota for ${gmailAccount}:`, error);
    // Return safe default to avoid blocking
    return {
      emailsSent: 0,
      remaining: MAX_DAILY_QUOTA,
      maxQuota: MAX_DAILY_QUOTA,
      source: 'error'
    };
  }
}

/**
 * Calculate daily emails sent from sendLog (fallback method)
 * @param {string} gmailAccount - Gmail account email
 * @returns {Promise<number>} Number of emails sent today
 */
async function calculateDailyEmailsFromSendLog(gmailAccount) {
  try {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    // ✅ OPTIMIZED: Use composite index (gmailAccount + sentAt) then filter status in-memory
    // This leverages the Firestore composite index efficiently
    const snapshot = await db
      .collectionGroup('sendLog')
      .where('gmailAccount', '==', gmailAccount)
      .where('sentAt', '>=', today.getTime())
      .get();

    // ✅ Filter by status in memory (fast for ~40 emails/day per account)
    const sentEmails = snapshot.docs.filter(
      doc => doc.data().status === 'sent'
    );

    return sentEmails.length;
  } catch (error) {
    console.error(`❌ [QuotaService] Error calculating from sendLog for ${gmailAccount}:`, error);
    return 0;
  }
}

/**
 * Check if account can send more emails today
 * @param {string} gmailAccount - Gmail account email
 * @returns {Promise<Object>} { canSend, remaining, reason }
 */
async function canSendEmail(gmailAccount) {
  try {
    const quota = await getDailyQuota(gmailAccount);
    
    const canSend = quota.remaining > 0;
    const reason = !canSend ? 'Daily quota exceeded (40 emails/day)' : null;

    return {
      canSend,
      remaining: quota.remaining,
      emailsSent: quota.emailsSent,
      maxQuota: quota.maxQuota,
      reason
    };
  } catch (error) {
    console.error(`❌ [QuotaService] Error checking if can send for ${gmailAccount}:`, error);
    // Fail open to avoid blocking
    return {
      canSend: true,
      remaining: MAX_DAILY_QUOTA,
      emailsSent: 0,
      maxQuota: MAX_DAILY_QUOTA,
      reason: null
    };
  }
}

/**
 * Get quota info for multiple campaigns
 * @param {Array} campaigns - Array of campaign objects
 * @returns {Promise<Array>} Campaigns enriched with quota data
 */
async function enrichCampaignsWithQuota(campaigns) {
  try {
    const enriched = await Promise.all(
      campaigns.map(async (campaign) => {
        const gmailAccount = campaign.gmailAccount || campaign.userEmail || 'N/A';
        const quota = await getDailyQuota(gmailAccount);
        
        return {
          ...campaign,
          dailyEmailsSent: quota.emailsSent,
          dailyQuotaRemaining: quota.remaining,
          dailyQuotaMax: quota.maxQuota,
          quotaSource: quota.source
        };
      })
    );

    return enriched;
  } catch (error) {
    console.error('❌ [QuotaService] Error enriching campaigns with quota:', error);
    // Return campaigns as-is if enrichment fails
    return campaigns;
  }
}

module.exports = {
  getDailyQuota,
  calculateDailyEmailsFromSendLog,
  canSendEmail,
  enrichCampaignsWithQuota,
  MAX_DAILY_QUOTA
};

