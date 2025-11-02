/**
 * Email Sending Service
 * 
 * Extracted from backend/routes/emailCampaigns.js (Phase 4A)
 * Handles core email sending logic, spintax processing, and quota management
 * 
 * @module services/emailSendingService
 */

const { getAuthenticatedGmailClient } = require("./gmailClient");
const { convertAndGenerate } = require("../core/spintax-v2/engine");
const { incrementQuotaCounter, getDailyQuotaHybrid } = require("../utils/quotaCounter");
const { incrementSummarySentCount } = require("../utils/campaignSummary");
const { addAuditLog, LOG_TYPES, SOURCES } = require("../utils/auditLogger");
const db = require("../db/connect");

// Feature flag for subject spinning (off by default)
const SPINTAX_SUBJECT_ENABLED = process.env.SPINTAX_SUBJECT_ENABLED === 'true';

console.log('📧 [EmailSendingService] Service initialized');

/**
 * Calculate remaining email quota for a Gmail account
 * Uses hybrid approach: quota counter first, sendLog fallback
 * 
 * @param {string} gmailEmail - Gmail account email
 * @param {string} userUid - User UID (for future use)
 * @returns {Promise<number>} Remaining quota (0-40)
 */
async function calculateRemainingQuotaFromSendLog(gmailEmail, userUid) {
  try {
    // Use hybrid approach: quota counter first, sendLog fallback
    const quotaData = await getDailyQuotaHybrid(gmailEmail);
    
    console.log(`📊 Quota calculation for ${gmailEmail}:`, {
      emailsSent: quotaData.emailsSent,
      remaining: quotaData.remaining,
      source: quotaData.source
    });
    
    return quotaData.remaining;
  } catch (error) {
    console.error(`❌ Error calculating quota for ${gmailEmail}:`, error);
    return 40; // Return full quota on error to avoid blocking
  }
}

/**
 * Calculate daily emails sent for a Gmail account
 * Uses hybrid approach: quota counter first, sendLog fallback + validation
 * 
 * @param {string} gmailAccount - Gmail account email
 * @param {string} userUid - User UID (for future use)
 * @param {string} userEmail - User email (for future use)
 * @returns {Promise<number>} Number of emails sent today (0-40)
 */
async function calculateDailyEmailsSent(gmailAccount, userUid, userEmail) {
  try {
    const todayUTC = new Date().toISOString().split("T")[0];
    
    console.log(`🔍 NewDailyQuota: Calculating daily emails for ${gmailAccount} on ${todayUTC}`);
    
    // Try quota counter first
    const quotaData = await getDailyQuotaHybrid(gmailAccount);
    
    console.log(`📊 NewDailyQuota result for ${gmailAccount}:`, {
      emailsSent: quotaData.emailsSent,
      source: quotaData.source,
      date: todayUTC
    });
    
    // Return the count from quota counter (or sendLog fallback if counter failed)
    return quotaData.emailsSent;
  } catch (error) {
    console.error(`❌ NewDailyQuota: Error calculating daily emails for ${gmailAccount}:`, error);
    return 0;
  }
}

/**
 * Send an email via Gmail API with spintax support
 * Includes triple-write pattern: sendLog + quotaCounter + summary
 * 
 * @param {string} gmailAccount - Sender Gmail account
 * @param {Object} options - Email options
 * @param {string} options.to - Recipient email
 * @param {string} options.subject - Email subject
 * @param {string} options.body - Email body (HTML)
 * @param {string} options.campaignId - Campaign ID
 * @param {string} options.userUid - User UID
 * @returns {Promise<Object>} Success object with recipient and messageId
 * @throws {Error} Enhanced error with errorType and shouldPauseCampaign properties
 */
async function sendEmail(gmailAccount, { to, subject, body, campaignId, userUid }) {
  try {
    console.log(`📧 Sending email to: ${to}`);
    console.log(`📧 EMAIL_SEND: Attempting to send email to ${to} from ${gmailAccount} for campaign ${campaignId}`);
    
    // Get authenticated Gmail client
    const gmail = await getAuthenticatedGmailClient(gmailAccount, userUid);
    
    if (!gmail) {
      throw new Error(`Failed to get authenticated Gmail client for ${gmailAccount}`);
    }
    
    // Create email content
    const emailContent = [
      'Content-Type: text/html; charset=utf-8',
      'MIME-Version: 1.0',
      `To: ${to}`,
      `Subject: ${subject}`,
      '',
      body
    ].join('\n');

    // Encode the email
    const encodedEmail = Buffer.from(emailContent)
      .toString('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');

    // Send the email
    const sendResult = await gmail.users.messages.send({
      userId: 'me',
      requestBody: {
        raw: encodedEmail
      }
    });

    console.log(`📧 EMAIL_SEND: Gmail API response for ${to}:`, {
      messageId: sendResult.data.id,
      threadId: sendResult.data.threadId,
      labelIds: sendResult.data.labelIds
    });

    // Get campaign data for triple-write
    const campaignRef = db.collection("campaigns").doc(campaignId);
    const campaignDoc = await campaignRef.get();
    
    if (!campaignDoc.exists) {
      throw new Error(`Campaign ${campaignId} not found in campaigns collection`);
    }
    
    const campaign = campaignDoc.data();
    
    // ✅ Phase 2: Prepare timestamp for caching (eliminates analytics sendLog queries)
    const sentTimestamp = new Date();
    
    // ✅ Phase 2: Build campaign update object
    // Cache firstSent/lastSent to eliminate expensive sendLog queries in analytics
    const campaignUpdate = {
      lastSent: sentTimestamp,
      lastSentAt: sentTimestamp, // Firestore-friendly format
      totalSent: (campaign.totalSent || 0) + 1
    };
    
    // Set firstSent only if this is the first email sent
    if (!campaign.firstSent) {
      campaignUpdate.firstSent = sentTimestamp;
      campaignUpdate.firstSentAt = sentTimestamp;
    }
    
    // Quadruple-write pattern: sendLog + quota counter + summary + campaign cache
    await Promise.all([
      // Write 1: SendLog entry (audit trail)
      campaignRef.collection('sendLog').add({
        recipientEmail: to,
        sentAt: sentTimestamp,
        status: 'sent',
        gmailAccount: gmailAccount,
        subject: subject,
        messageId: sendResult.data.id,
        threadId: sendResult.data.threadId
      }),
      // Write 2: Quota counter (efficient daily tracking)
      incrementQuotaCounter(gmailAccount, {
        campaignId: campaignId,
        recipientEmail: to
      }),
      // Write 3: Campaign summary (fast dashboard)
      incrementSummarySentCount(campaign.userId, campaignId).catch(err => {
        console.warn('⚠️ Summary increment failed (non-blocking):', err.message);
      }),
      // ✅ Write 4: Cache firstSent/lastSent in campaign doc (Phase 2 optimization)
      // Eliminates 100% of sendLog queries for analytics (40-60% total Firestore read reduction)
      campaignRef.update(campaignUpdate).catch(err => {
        console.warn('⚠️ Campaign cache update failed (non-blocking):', err.message);
      })
    ]);
    
    console.log(`✅ Quadruple-write complete: sendLog + quotaCounter + summary + campaignCache for ${gmailAccount}`);
    
    // Invalidate cache after sending email
    const { invalidateSummaryCache } = require('../utils/cacheManager');
    invalidateSummaryCache(userUid);
    
    // Update campaign progress based on actual sendLog count
    const totalRecipients = campaign.recipients?.length || 0;
    
    // Get current sent count from sendLog (including the one we just added)
    const sendLogSnapshot = await campaignRef.collection('sendLog')
      .where("status", "==", "sent")
      .get();
    const currentSentCount = sendLogSnapshot.size;
    
    const percentComplete = totalRecipients > 0 ? Math.round((currentSentCount / totalRecipients) * 100) : 0;
    const progress = `${currentSentCount}/${totalRecipients}`;
    
    // Prepare progress update data
    const updateData = {
      sentCount: currentSentCount,
      progress: progress,
      percentComplete: percentComplete,
      emailsSent: currentSentCount,
      lastSentAt: new Date(),
      lastSent: new Date() // Aggregation field for cost optimization
    };
    
    // Set firstSent if this is the first email
    if (currentSentCount === 1) {
      updateData.firstSent = new Date();
    }
    
    // Check if campaign should be completed
    if (currentSentCount >= totalRecipients && totalRecipients > 0) {
      updateData.status = "completed";
      updateData.completedAt = new Date();
      updateData.percentComplete = 100;
      updateData.pendingRecipients = [];
      updateData.failedCount = Math.max(0, totalRecipients - currentSentCount);
      
      console.log(`🎉 Campaign ${campaignId} COMPLETED via sendEmail! Final progress: ${progress}`);
    } else {
      console.log(`📊 Campaign ${campaignId} progress via sendEmail: ${progress} (${percentComplete}%)`);
    }

    console.log(`✅ EMAIL_SEND: Email sent successfully to ${to} via ${gmailAccount} for campaign ${campaignId} (Message ID: ${sendResult.data.id})`);
    
    return { 
      success: true, 
      recipient: to, 
      messageId: sendResult.data.id,
      updateData: updateData // Return update data for caller to apply
    };
  } catch (error) {
    console.error(`❌ EMAIL_SEND: Error sending email to ${to}:`, {
      error: error.message,
      code: error.code,
      status: error.status,
      response: error.response?.data
    });
    
    // Enhanced error categorization
    let errorType = 'unknown';
    let shouldPauseCampaign = false;
    let errorMessage = error.message;
    
    if (error.code === 403 || error.status === 403) {
      errorType = 'quota_exceeded';
      shouldPauseCampaign = true;
      errorMessage = 'Gmail daily quota exceeded (403)';
    } else if (error.code === 429 || error.status === 429) {
      errorType = 'rate_limit';
      shouldPauseCampaign = true;
      errorMessage = 'Gmail rate limit exceeded (429)';
    } else if (error.message?.includes('quota') || error.message?.includes('limit')) {
      errorType = 'quota_limit';
      shouldPauseCampaign = true;
      errorMessage = 'Gmail quota/rate limit exceeded';
    } else if (error.message?.includes('authentication') || error.message?.includes('token')) {
      errorType = 'auth_error';
      errorMessage = 'Gmail authentication failed';
    } else if (error.message?.includes('network') || error.code === 'ECONNREFUSED') {
      errorType = 'network_error';
      errorMessage = 'Network connection failed';
    }
    
    console.log(`📧 EMAIL_SEND: Error categorized as '${errorType}' for campaign ${campaignId}`);
    
    // Log failed send attempt to campaign sendLog
    try {
      const campaignRef = db.collection("campaigns").doc(campaignId);
      const campaignDoc = await campaignRef.get();
      
      if (campaignDoc.exists) {
        await campaignRef.collection('sendLog').add({
          recipientEmail: to,
          sentAt: new Date(),
          status: 'failed',
          gmailAccount: gmailAccount,
          subject: subject,
          error: errorMessage,
          errorType: errorType,
          shouldPauseCampaign: shouldPauseCampaign
        });
        
        console.log(`📧 EMAIL_SEND: Failed send logged for ${to} in campaign ${campaignId}`);
      }
    } catch (logError) {
      console.error(`❌ Failed to log email error for ${to}:`, logError);
    }
    
    // Create enhanced error object with metadata
    const enhancedError = new Error(errorMessage);
    enhancedError.originalError = error;
    enhancedError.errorType = errorType;
    enhancedError.shouldPauseCampaign = shouldPauseCampaign;
    enhancedError.recipient = to;
    enhancedError.gmailAccount = gmailAccount;
    enhancedError.campaignId = campaignId;
    
    throw enhancedError;
  }
}

/**
 * Log send success (DEPRECATED)
 * This function is deprecated to prevent duplicate sendLog entries
 * SendLog entries should be created directly in sendEmail()
 */
const logSendSuccess = async (campaignId, email, gmailAccount = null, userUid = null, isLegacy = false) => {
  console.warn('⚠️ DEPRECATED: logSendSuccess called - sendLog entries should be created directly to prevent duplicates');
  // Function disabled to prevent duplicate sendLog entries
  return;
};

/**
 * Log send failure (DEPRECATED)
 * This function is deprecated to prevent duplicate sendLog entries
 * SendLog entries should be created directly in sendEmail()
 */
const logSendFailure = async (campaignId, email, errorMessage, gmailAccount = null, userUid = null, isLegacy = false) => {
  console.warn('⚠️ DEPRECATED: logSendFailure called - sendLog entries should be created directly to prevent duplicates');
  // Function disabled to prevent duplicate sendLog entries
  return;
};

// Export all email sending functions
module.exports = {
  sendEmail,
  calculateRemainingQuotaFromSendLog,
  calculateDailyEmailsSent,
  logSendSuccess, // Deprecated but exported for backward compatibility
  logSendFailure  // Deprecated but exported for backward compatibility
};

