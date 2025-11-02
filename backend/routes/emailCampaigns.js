const express = require("express"); 
const router = express.Router();
const db = require("../db/connect");
const axios = require("axios");
const { google } = require("googleapis");
const { OAuth2Client } = require('google-auth-library');
const jwt = require("jsonwebtoken");
const { body, validationResult } = require("express-validator");
const { Base64 } = require("js-base64");
const moment = require('moment');
const admin = require('firebase-admin');
const { getAuthenticatedGmailClient } = require("../services/gmailClient");
const { getUserUid } = require("../middlewares/authenticateToken");
const { addAuditLog, getRecentLogs, getAllLogs, LOG_TYPES, SOURCES } = require("../utils/auditLogger");
const { CAMPAIGN_STATUS, PAYMENT_STATUS, CONTACT_TIERS, CAMPAIGN_LIMITS } = require("../constants/campaignStatus");
const { getCampaignFromBothCollections, validateCampaignData, checkCampaignReadyToRun, normalizeCampaignData } = require("../services/campaignService");
// ✅ PHASE 1: Quota counter system for efficient daily quota tracking
const { incrementQuotaCounter, getDailyQuotaHybrid, validateQuotaCounter } = require("../utils/quotaCounter");
// ✅ PHASE 2: Campaign summary system for fast dashboard queries
const { incrementSummarySentCount, updateCampaignSummary } = require("../utils/campaignSummary");
// ✅ PHASE 3: Campaign progress resilience - triple-write pattern wrapper
const { safeUpdateCampaignProgress, nonBlockingUpdateCampaignProgress } = require("../utils/campaignProgressWrapper");

// ✅ Phase 1: Spintax v2 ONLY (v1 removed)
const { convertAndGenerate, processSpintax } = require("../core/spintax-v2/engine");
const { validateForCampaign } = require("../core/spintax-v2/validator");

console.log('🌀 [Spintax v2] Using unified spintax system');

// Feature flag for subject spinning (off by default)
const SPINTAX_SUBJECT_ENABLED = process.env.SPINTAX_SUBJECT_ENABLED === 'true';

// ✅ PHASE 1: Hybrid quota function - uses quota counter with sendLog fallback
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

// ✅ PHASE 1: Hybrid function - uses quota counter with sendLog fallback + validation
async function calculateDailyEmailsSent(gmailAccount, userUid, userEmail) {
  try {
    const todayUTC = new Date().toISOString().split("T")[0];
    
    console.log(`🔍 NewDailyQuota: Calculating daily emails for ${gmailAccount} on ${todayUTC}`);
    
    // ✅ PHASE 1: Try quota counter first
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
 * ✅ AUTOMATED CAMPAIGN LIFECYCLE FLOW
 * 
 * Step-by-Step Process:
 * 1. Campaign created → status: "draft", paymentStatus: "unpaid"
 * 2. Stripe payment completed → status: "pending", paymentStatus: "paid" (via Stripe webhook)
 * 3. Apify scraping triggered → from PaymentPage.js after payment
 * 4. Apify completes → frontend updates recipients and calls check-and-run
 * 5. Auto-trigger → POST /api/email-campaigns/check-and-run/:id (automatic)
 * 6. Campaign execution → status: "running", emails sent with 12±1 min intervals
 * 7. Daily quota management → 40 emails/day per Gmail account, auto-pause/resume
 * 8. Completion → status: "completed" when all emails sent
 * 
 * Correct Status Flow: draft → pending → running → completed
 * 
 * Key Features:
 * - 40 emails per day per Gmail account limit
 * - 12±1 minute intervals between emails (11-13 minutes)
 * - Daily quota reset at midnight UTC
 * - Automatic pause/resume for multi-day campaigns
 * - Comprehensive audit logging
 * - Manual override still available via "Run Campaign" button
 */

// Note: Authentication is handled at server level via app.use("/api/email-campaigns", authenticateToken, emailCampaignsRouter)
// So req.user is already populated with decoded JWT token

router.post("/apify-scrape", async (req, res) => {
  const { searchTerm } = req.body;

  if (!searchTerm || typeof searchTerm !== "string") {
    return res.status(400).json({ error: "Search term is required" });
  }

  try {
    const apifyToken = process.env.APIFY_TOKEN;
    const actorId = "lukaskrivka~google-maps-with-contact-details";

    const runStart = await axios.post(
      `https://api.apify.com/v2/acts/${actorId}/runs?token=${apifyToken}`,
      {
        searchStringsArray: [searchTerm],
        maxItems: 50,
      }
    );

    const runId = runStart.data.data.id;
    console.log("🚀 Apify run started:", runId);

    return res.json({ runId }); // return runId only
  } catch (error) {
    console.error("❌ Failed to start Apify run:", error.message);
    return res.status(500).json({ error: "Failed to start Apify run." });
  }
});

router.get("/check-status/:runId", async (req, res) => {
  const { runId } = req.params;
  const apifyToken = process.env.APIFY_TOKEN;

  try {
    const runStatusResponse = await axios.get(
      `https://api.apify.com/v2/actor-runs/${runId}?token=${apifyToken}`
    );

    const status = runStatusResponse.data.data.status;

    if (status !== "SUCCEEDED") {
      return res.json({ status }); // still running
    }

    const datasetResponse = await axios.get(
      `https://api.apify.com/v2/actor-runs/${runId}/dataset/items?token=${apifyToken}`
    );

    const data = datasetResponse.data;
    const emails = [];

    data.forEach((item) => {
      // Handle single string email
      if (typeof item.email === "string" && item.email.includes("@")) {
        emails.push(item.email.toLowerCase());
      }

      // Handle item.email as array
      if (Array.isArray(item.email)) {
        item.email.forEach((e) => {
          if (e && e.includes("@")) emails.push(e.toLowerCase());
        });
      }

      // Handle item.emails as array (alternative key sometimes used)
      if (Array.isArray(item.emails)) {
        item.emails.forEach((e) => {
          if (e && e.includes("@")) emails.push(e.toLowerCase());
        });
      }
    });

    // Remove duplicates
    const uniqueEmails = [...new Set(emails)];

    return res.json({ status: "SUCCEEDED", emails: uniqueEmails });
  } catch (error) {
    console.error("❌ Error checking Apify run status:", error.message);
    return res.status(500).json({ error: "Error checking status" });
  }
});

const checkSubscription = async (req, res, next) => {
  try {
    const userEmail = req.user.email;
    const subscriptionRef = db.collection("users").where("email", "==", userEmail);
    const subscriptionSnapshot = await subscriptionRef.get();

    if (!subscriptionSnapshot.empty) {
      const subscriptionData = subscriptionSnapshot.docs[0].data();
      const subscriptionDocRef = subscriptionSnapshot.docs[0].ref;

      const now = new Date();
      const isActive = subscriptionData.subscriptionStatus === "active" &&
      ["unlimited_musician", "agency_manager"].includes(subscriptionData.subscriptionType) &&
      new Date(subscriptionData.endDate.toDate()) > now;

      req.isSubscribed = isActive;
      req.campaignUsage = subscriptionData.campaignUsage || 0;
      req.usageReset = subscriptionData.usageReset?.toDate?.() || null;
      req.subscriptionDocRef = subscriptionDocRef;

      // ✅ Reset usage if needed
      if (isActive && req.usageReset && now > req.usageReset) {
        await subscriptionDocRef.update({
          campaignUsage: 0,
          usageReset: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000), // +30 days
        });

        req.campaignUsage = 0;
        req.usageReset = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
      }

    } else {
      req.isSubscribed = false;
      req.campaignUsage = 0;
      req.usageReset = null;
    }

    next();
  } catch (error) {
    console.error("Error checking subscription status:", error);
    res.status(500).json({ error: "Failed to check subscription status" });
  }
};




// ✅ IMPROVED: Helper function to send email using Gmail API with proper quota tracking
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

    // ✅ NEW DAILY QUOTA: No need to update quota fields - sendLog is the source of truth
    // The email is already logged to sendLog above, which is used by calculateDailyEmailsSent()

    // ✅ Log the send to campaign's sendLog collection and update progress
    const campaignRef = db.collection("campaigns").doc(campaignId);
    const campaignDoc = await campaignRef.get();
    
    if (!campaignDoc.exists) {
      // ✅ MIGRATION: Campaign not found in campaigns/ collection - this should not happen
      throw new Error(`Campaign ${campaignId} not found in campaigns collection`);
      } else {
        // ✅ PHASE 1 & 2: Triple-write pattern - sendLog + quota counter + summary
        await Promise.all([
          // Write 1: SendLog entry (audit trail)
          campaignRef.collection('sendLog').add({
            recipientEmail: to,
            sentAt: new Date(),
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
          })
        ]);
        
        console.log(`✅ Triple-write complete: sendLog + quotaCounter + summary for ${gmailAccount}`);
        
        // ✅ PHASE 2: Invalidate cache after sending email
        const { invalidateSummaryCache } = require('../utils/cacheManager');
        invalidateSummaryCache(userUid);
      
      // ✅ FIX: Update campaign progress based on actual sendLog count
      const campaignData = campaignDoc.data();
      const totalRecipients = campaignData.recipients?.length || 0;
      
      // Get current sent count from sendLog (including the one we just added)
      const sendLogSnapshot = await campaignRef.collection('sendLog')
        .where("status", "==", "sent")
        .get();
      const currentSentCount = sendLogSnapshot.size;
      
      const percentComplete = totalRecipients > 0 ? Math.round((currentSentCount / totalRecipients) * 100) : 0;
      const progress = `${currentSentCount}/${totalRecipients}`;
      
      // Check if campaign should be completed
      if (currentSentCount >= totalRecipients && totalRecipients > 0) {
        // Campaign completed
        const completedDate = new Date();
        const updateData = {
          status: "completed",
          completedAt: completedDate,
          sentCount: currentSentCount,
          progress: progress,
          percentComplete: 100,
          emailsSent: currentSentCount,
          lastSentAt: completedDate,
          lastSent: completedDate, // ✅ COST OPTIMIZATION: Add aggregation field
          pendingRecipients: [],
          failedCount: Math.max(0, totalRecipients - currentSentCount)
        };
        
        // ✅ COST OPTIMIZATION: Set firstSent if this is the first email
        if (currentSentCount === 1) {
          updateData.firstSent = completedDate;
        }
        
        await updateCampaignStatusAndProgress(campaignId, updateData, userUid);
        console.log(`🎉 ✅ Campaign ${campaignId} COMPLETED via sendEmail! Final progress: ${progress} - FIRESTORE UPDATED`);
        
        // ✅ DASHBOARD OPTIMIZATION: Update campaign status counters for instant dashboard updates
        const { updateCampaignStatus, incrementCampaignCompleted } = require('../utils/dashboardSummary');
        updateCampaignStatus(userUid, 'running', 'completed').catch(err => {
          console.warn('⚠️ Dashboard status update failed (non-blocking):', err.message);
        });
        incrementCampaignCompleted(userUid, completedDate).catch(err => {
          console.warn('⚠️ Dashboard completion counter failed (non-blocking):', err.message);
        });
      } else {
        // Campaign still in progress
        const updateData = {
          sentCount: currentSentCount,
          progress: progress,
          percentComplete: percentComplete,
          emailsSent: currentSentCount,
          lastSentAt: new Date(),
          lastSent: new Date() // ✅ COST OPTIMIZATION: Add aggregation field
        };
        
        // ✅ COST OPTIMIZATION: Set firstSent if this is the first email
        if (currentSentCount === 1) {
          updateData.firstSent = new Date();
        }
        
        await updateCampaignStatusAndProgress(campaignId, updateData, userUid);
        console.log(`📊 ✅ Campaign ${campaignId} progress via sendEmail: ${progress} (${percentComplete}%) - FIRESTORE UPDATED`);
      }
    }

    // ✅ CLEAN: No longer write to userTokens sendLog - campaigns/ is single source of truth

    console.log(`✅ EMAIL_SEND: Email sent successfully to ${to} via ${gmailAccount} for campaign ${campaignId} (Message ID: ${sendResult.data.id})`);
    return { success: true, recipient: to, messageId: sendResult.data.id };
  } catch (error) {
    console.error(`❌ EMAIL_SEND: Error sending email to ${to}:`, {
      error: error.message,
      code: error.code,
      status: error.status,
      response: error.response?.data
    });
    
    // ✅ Enhanced error categorization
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
    
    // ✅ Log failed send attempt to campaign sendLog
    try {
      const campaignRef = db.collection("campaigns").doc(campaignId);
      const campaignDoc = await campaignRef.get();
      
      if (!campaignDoc.exists) {
        // ✅ MIGRATION: Campaign not found - this should not happen
        console.warn(`⚠️ Campaign ${campaignId} not found in campaigns collection for error logging`);
      } else {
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
      }
      
      // ✅ CLEAN: No longer write to userTokens sendLog - campaigns/ is single source of truth
      
      console.log(`📧 EMAIL_SEND: Failed send logged for ${to} in campaign ${campaignId}`);
    } catch (logError) {
      console.error(`❌ Failed to log email error for ${to}:`, logError);
    }
    
    // ✅ Create enhanced error object with metadata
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

// ✅ PHASE 3: Enhanced with triple-write resilience pattern
async function updateCampaignStatusAndProgress(campaignId, updateData, userUid) {
  console.log(`📊 Updating campaign ${campaignId} with triple-write resilience`);
  
  // Use the new triple-write wrapper for maximum resilience
  const result = await safeUpdateCampaignProgress(
    db.collection('campaigns').doc(campaignId),
    campaignId,
    updateData,
    { 
      source: 'updateCampaignStatusAndProgress',
      userUid: userUid
    }
  );
  
  if (!result.success) {
    console.error(`❌ All update methods failed for campaign ${campaignId}`);
    return false;
  }
  
  console.log(`✅ Campaign ${campaignId} updated successfully via ${result.method}`);
  return true;
}


// Helper function to run campaign with specific recipients
async function runCampaignWithRecipients(campaignId, recipients) {
  console.log(`🚀 CAMPAIGN_RUN: Starting campaign ${campaignId} with ${recipients.length} recipients`);
  
  // Re-fetch the campaign
  const campaignRef = db.collection('campaigns').doc(campaignId);
  const campaignSnap = await campaignRef.get();
  const campaign = campaignSnap.data();

  // Set campaign status to "running" (displays as "auto-continuing" in UI)
  await campaignRef.update({
    status: "running",
    startedAt: new Date(),
    sentRecipients: campaign.sentRecipients || [],
    pendingRecipients: recipients.filter(r => !(campaign.sentRecipients || []).includes(r)),
    totalRecipients: recipients.length,
    sentCount: 0,
    progress: `0/${recipients.length}`,
    percentComplete: 0,
    emailsSent: 0 // Legacy field for compatibility
  });

  // Start the email sending process with intervals
  startEmailSendingProcess(campaignId);

  return {
    message: `Campaign started with ${recipients.length} recipients. Emails will be sent with 12±1 minute intervals.`,
    totalRecipients: recipients.length,
    status: "running"
  };
}

/**
 * ✅ PRODUCTION: Email sending with 12±1 minute intervals and quota management
 */
async function startEmailSendingProcess(campaignId) {
  console.log(`📧 Starting email sending process for campaign ${campaignId}`);
  
  const campaignRef = db.collection('campaigns').doc(campaignId);
  const snap = await campaignRef.get();
  
  if (!snap.exists) {
    console.log(`❌ Campaign ${campaignId} not found, stopping email process`);
    return;
  }

  const data = snap.data();
  
  // ✅ FIX: Don't block if flag already set - the atomic lock transaction handles race conditions
  // This function is now called AFTER the atomic lock is acquired in checkAndRunCampaignInternal()
  if (data.isEmailSendingRunning) {
    console.log(`🔒 isEmailSendingRunning already true (set by atomic lock) - continuing with email loop...`);
  } else {
    // Set flag if not already set (for backward compatibility with direct manual calls)
    await campaignRef.update({
      isEmailSendingRunning: true,
      emailSendingStartedAt: new Date()
    });
    console.log(`🔒 isEmailSendingRunning set to true - starting email loop...`);
  }

  // ✅ FIX: Removed try/finally wrapper so lock release is controlled within sendNextEmail
  const sendNextEmail = async () => {
    try {
      // Re-fetch campaign to get current state - check both collections
      let campaignRef = db.collection('campaigns').doc(campaignId);
      let campaignSnap = await campaignRef.get();
      let isLegacy = false;
      
      if (!campaignSnap.exists) {
        // ✅ CLEAN: Campaign not found in campaigns/ collection
        console.log(`❌ Campaign ${campaignId} not found in campaigns collection, stopping email process`);
        // ✅ FIX: Release lock before exiting
        await campaignRef.update({
          isEmailSendingRunning: false,
          emailSendingCompletedAt: new Date()
        }).catch(err => console.error('Failed to release lock:', err));
        return;
      }
      
      const campaign = campaignSnap.data();
      console.log(`📊 Found campaign in campaigns collection`);
      
      // Check if campaign is still running
      if (campaign.status !== "running") {
        console.log(`📊 Campaign ${campaignId} status is ${campaign.status}, stopping email process`);
        // ✅ FIX: Release lock before exiting
        await campaignRef.update({
          isEmailSendingRunning: false,
          emailSendingCompletedAt: new Date()
        }).catch(err => console.error('Failed to release lock:', err));
        return;
      }
      
      // ✅ FIX: Check if campaign is paused (e.g., due to quota)
      if (campaign.paused) {
        console.log(`⏸️ Campaign ${campaignId} is paused (${campaign.pauseType}), stopping email process`);
        // Lock should already be released when paused, but ensure it's clear
        await campaignRef.update({
          isEmailSendingRunning: false,
          emailSendingCompletedAt: new Date()
        }).catch(err => console.error('Failed to release lock:', err));
        return;
      }
      
      // Get remaining recipients to send to
      const sentRecipients = campaign.sentRecipients || [];
      const allRecipients = campaign.recipients || [];
      // ✅ FIX: Use pendingRecipients from Firestore if available (respects dedup updates)
      const pendingRecipients = campaign.pendingRecipients || allRecipients.filter(r => !sentRecipients.includes(r));
      
      if (pendingRecipients.length === 0) {
        // Campaign completed - use specification field name
        const totalRecipients = allRecipients.length;
        const sentCount = sentRecipients.length;
        const failedCount = totalRecipients - sentCount;
        
        // ✅ FIX: Update campaign to completed status with full progress information + release lock
        await campaignRef.update({
          status: "completed",
          completedAt: new Date(), // Use completedAt per specification
          sentCount: sentCount,
          failedCount: failedCount,
          totalRecipients: totalRecipients,
          progress: `${sentCount}/${totalRecipients}`,
          percentComplete: 100,
          emailsSent: sentCount, // Legacy field for compatibility
          pendingRecipients: [], // Clear pending recipients
          // ✅ FIX: Release lock on completion
          isEmailSendingRunning: false,
          emailSendingCompletedAt: new Date()
        });
        console.log(`✅ Campaign ${campaignId} completed! Sent to ${sentCount} recipients`);
        return;
      }
      
      // Check Gmail quota
      const userDoc = await db.collection('userTokens').doc(campaign.userId).get();
      const accounts = userDoc.data().accounts || [];
      const gmailAccountObj = accounts.find(acc => acc.email === campaign.gmailAccount);
      
      if (!gmailAccountObj) {
        console.error(`❌ Gmail account ${campaign.gmailAccount} not found for campaign ${campaignId}`);
        return;
      }
      
      // ✅ NEW: Check quota availability using the new unified system
      try {
        const userEmail = userDoc.data()?.email || "";
        const dailyEmailsSent = await calculateDailyEmailsSent(campaign.gmailAccount, campaign.userId, userEmail);
        
        // ⚡ TEST MODE: Use lower quota limit for testing
        const quotaLimit = campaign.testMode === true ? 2 : 40;
        
        if (dailyEmailsSent >= quotaLimit) {
          // Pause campaign until quota resets and release the lock
          await campaignRef.update({
            paused: true,
            pauseType: 'quota', // ✅ Mark as quota pause for cron resume
            pauseReason: `New Daily Quota exceeded: ${dailyEmailsSent}/${quotaLimit} emails sent today${campaign.testMode ? ' (TEST MODE)' : ''}`,
            pausedAt: new Date(),
            isEmailSendingRunning: false, // ✅ Release lock so campaign can resume later
            emailSendingPausedAt: new Date()
          });
          console.log(`⏸️ Campaign ${campaignId} paused due to New Daily Quota limit (${dailyEmailsSent}/${quotaLimit})${campaign.testMode ? ' [TEST MODE]' : ''}`);
          return;
        }
        
        console.log(`✅ New Daily Quota check passed: ${dailyEmailsSent}/${quotaLimit} emails sent today for ${campaign.gmailAccount}${campaign.testMode ? ' [TEST MODE]' : ''}`);
      } catch (quotaError) {
        console.error(`❌ Error checking New Daily Quota:`, quotaError);
        throw quotaError;
      }
      
      // Send email to next recipient
      const nextRecipientData = pendingRecipients[0];
      
      // ✅ SPECIFICATION: Handle recipients as objects with email and name fields
      let recipientEmail, recipientName, emailSubject, emailBody;
      if (typeof nextRecipientData === 'string') {
        // Legacy format: recipient is just an email string
        recipientEmail = nextRecipientData;
        recipientName = nextRecipientData.split('@')[0]; // Use email prefix as fallback name
      } else if (typeof nextRecipientData === 'object' && nextRecipientData.email) {
        // Specification format: recipient is {email: "...", name: "..."}
        recipientEmail = nextRecipientData.email;
        recipientName = nextRecipientData.name || nextRecipientData.email.split('@')[0];
      } else {
        console.error(`❌ Invalid recipient format:`, nextRecipientData);
        // Skip this recipient and schedule next
        // ⚡ TEST MODE: Use 5-second interval for testing
        const intervalMs = campaign.testMode === true ? 5000 : (11 + Math.random() * 2) * 60 * 1000;
        setTimeout(sendNextEmail, intervalMs);
        return;
      }
      
      // ✅ DEDUPLICATION: Check if this email was already sent today (prevents double-sends)
      try {
        const todayStart = new Date();
        todayStart.setUTCHours(0, 0, 0, 0);
        
        const existingSendSnapshot = await campaignRef.collection('sendLog')
          .where('recipientEmail', '==', recipientEmail)
          .where('sentAt', '>=', todayStart)
          .where('status', '==', 'sent')
          .limit(1)
          .get();
        
        if (!existingSendSnapshot.empty) {
          const existingSend = existingSendSnapshot.docs[0].data();
          console.log(`⏭️ DEDUP: Skipping ${recipientEmail} - already sent today at ${existingSend.sentAt.toDate().toISOString()}`);
          
          // Remove from pending recipients
          pendingRecipients.shift();
          await campaignRef.update({
            pendingRecipients: pendingRecipients,
            duplicatesPrevented: (campaign.duplicatesPrevented || 0) + 1,
            updatedAt: new Date()
          });
          
          // Schedule next email immediately (no wait for duplicates)
          // ⚡ TEST MODE: Use 5-second interval for testing
          const skipIntervalMs = campaign.testMode === true ? 5000 : 1000;
          setTimeout(sendNextEmail, skipIntervalMs);
          return;
        }
        
        console.log(`✅ DEDUP: No duplicate found for ${recipientEmail}, proceeding with send`);
      } catch (dedupError) {
        console.error(`⚠️ DEDUP: Error checking for duplicates (proceeding anyway):`, dedupError.message);
        // Continue with send even if dedup check fails (fail-open for availability)
      }
      
      try {
        // Setup Gmail client
        const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
        const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
        const REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI;

        const oauth2Client = new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI);
        oauth2Client.setCredentials({
          access_token: gmailAccountObj.accessToken,
          refresh_token: gmailAccountObj.refreshToken,
        });

        const gmail = google.gmail({ version: "v1", auth: oauth2Client });
        
        // Create and send email using unified schema with fallback
        emailSubject = SPINTAX_SUBJECT_ENABLED
          ? processSpintax(campaign.emailSubject || campaign.name)
          : (campaign.emailSubject || campaign.name);
        
        // Use pre-spun variations if available, otherwise process Spintax at send-time
        const hasPreSpunVariations = campaign.contentVariations && campaign.contentVariations.length > 0;
        
        if (hasPreSpunVariations) {
          // Pick one pre-spun variation randomly
          const randomIndex = Math.floor(Math.random() * campaign.contentVariations.length);
          emailBody = campaign.contentVariations[randomIndex];
          console.log(`📧 Using pre-spun variation ${randomIndex + 1}/${campaign.contentVariations.length} for email to ${recipientEmail}`);
        } else {
          // Fallback: process Spintax at send-time (legacy support)
          const staticBody = campaign.emailBody || campaign.emailContent || '';
          
          if (staticBody.trim().length === 0) {
            console.warn(`⚠️ No valid email content found for campaign ${campaignId}. Using empty body.`);
            emailBody = '';
          } else {
            emailBody = processSpintax(staticBody);
            console.log(`📧 Using processed spintax for email to ${recipientEmail}`);
          }
        }
        
        // Log Spintax processing results
        console.log(`[Spintax] using ${hasPreSpunVariations ? 'pre-spun-variation' : 'processSpintax()'} for campaign ${campaignId}`);
        console.log(`[Spintax] subject mode: ${SPINTAX_SUBJECT_ENABLED ? 'spun' : 'plain'}`);
        console.log("🌀 Spintax subject:", emailSubject);
        console.log("🌀 Spintax body:", emailBody);
        console.log(`🔍 Test mode check: campaign.testMode = ${campaign.testMode}, useLiveGmail = ${campaign.useLiveGmail || false}`);
        
        // ⚡ GMAIL MODE SELECTION:
        // - useLiveGmail=true → Always use real Gmail API (for live testing)
        // - testMode=true + useLiveGmail=false → Use mock sender (for rapid debugging)
        // - testMode=false → Use real Gmail API (production)
        const shouldUseMock = campaign.testMode === true && campaign.useLiveGmail !== true;
        
        if (shouldUseMock) {
          console.log(`⚡ TEST MODE ACTIVE - Using mock sender`);
          const { mockSendEmail } = require('../controllers/mockGmailSender');
          await mockSendEmail(campaignId, campaign, nextRecipientData, emailSubject, emailBody);
        } else {
          // Real Gmail API sending (production or live test mode)
          console.log(`📧 LIVE GMAIL MODE - Sending via real Gmail API${campaign.useLiveGmail ? ' (live test)' : ''}`);
          const rawMessage = createRawEmail({
            to: recipientEmail,
            from: gmailAccountObj.email,
            subject: emailSubject,
            body: emailBody,
          });

          const sendResult = await gmail.users.messages.send({
            userId: "me",
            requestBody: {
              raw: rawMessage,
            },
          });
          console.log(`✅ [LIVE TEST] Gmail API send successful! Message ID: ${sendResult.data.id}`);
        }
  
        // ⚡ FIRESTORE WRITE LOGIC:
        // - Mock sender already handled sendLog + quota, only do summary
        // - Live Gmail (including useLiveGmail) needs full triple-write
        if (shouldUseMock) {
          await incrementSummarySentCount(campaign.userId, campaignId).catch(err => {
            console.warn('⚠️ Test mode summary increment failed (non-blocking):', err.message);
          });
          console.log(`✅ [MOCK MODE] Mock send complete for ${recipientEmail}`);
        } else {
          // Real Gmail send: Quad-write pattern - sendLog + quota counter + summary + dashboard stats
          const { incrementTotalEmailsSent, incrementDailyEmailsSent } = require('../utils/dashboardSummary');
          const sentDate = new Date();
          
          await Promise.all([
            // Write 1: SendLog entry (audit trail)
            campaignRef.collection('sendLog').add({
              recipientEmail: recipientEmail,
              sentAt: sentDate,
              status: 'sent',
              gmailAccount: gmailAccountObj.email,
              subject: emailSubject,
              messageId: 'auto-sent'
            }),
            // Write 2: Quota counter (efficient daily tracking)
            incrementQuotaCounter(gmailAccountObj.email, {
              campaignId: campaignId,
              recipientEmail: recipientEmail
            }),
            // Write 3: Campaign summary (fast dashboard)
            incrementSummarySentCount(campaign.userId, campaignId).catch(err => {
              console.warn('⚠️ Auto-send summary increment failed (non-blocking):', err.message);
            }),
            // Write 4: Dashboard totals (instant dashboard load)
            incrementTotalEmailsSent(campaign.userId, 1).catch(err => {
              console.warn('⚠️ Dashboard total increment failed (non-blocking):', err.message);
            }),
            // Write 5: Daily totals (instant graph load)
            incrementDailyEmailsSent(campaign.userId, sentDate, 1).catch(err => {
              console.warn('⚠️ Daily total increment failed (non-blocking):', err.message);
            })
          ]);
          
          console.log(`✅ ${campaign.useLiveGmail ? '[LIVE TEST]' : '[PRODUCTION]'} Quad-write complete: sendLog + quotaCounter + summary + dashboardStats for ${gmailAccountObj.email}`);
        }
        
        // Update sent recipients list using original recipient data format
        const updatedSentRecipients = [...sentRecipients, nextRecipientData];
        const totalRecipients = allRecipients.length;
        
        // ✅ COST OPTIMIZATION: Use existing sentCount + 1 instead of querying sendLog
        // This eliminates an expensive subcollection query after each email send
        const currentSentCount = campaign.sentCount || 0;
        const sentCount = currentSentCount + 1;
        
        const percentComplete = totalRecipients > 0 ? Math.round((sentCount / totalRecipients) * 100) : 0;
        const progress = `${sentCount}/${totalRecipients}`;
        
        // ✅ FIX: Update campaign progress after each successful email send
        const remainingPendingRecipients = allRecipients.filter(r => !updatedSentRecipients.includes(r));
        
        // Check if campaign is now complete
        if (remainingPendingRecipients.length === 0) {
          // Campaign completed - update with completed status
          console.log(`🎯 UPDATING CAMPAIGN ${campaignId} TO COMPLETED STATUS`);
          console.log(`📊 Final stats: ${progress} (100%) - ${sentCount} sent, ${totalRecipients} total`);
          
          const completedDate = new Date();
          const completionUpdate = {
            status: "completed",
            completedAt: completedDate,
            sentRecipients: updatedSentRecipients,
            lastSentAt: completedDate,
            lastSent: completedDate, // ✅ COST OPTIMIZATION: Add aggregation field
            sentCount: sentCount,
            progress: progress,
            percentComplete: 100, // Always 100% when completed
            emailsSent: sentCount,
            totalRecipients: totalRecipients,
            pendingRecipients: [],
            failedCount: totalRecipients - sentCount
          };
          
          // ✅ COST OPTIMIZATION: Set firstSent if this is the first email sent
          if (sentCount === 1) {
            completionUpdate.firstSent = completedDate;
          }
          
          // ✅ FIX: Add lock release to completion update
          completionUpdate.isEmailSendingRunning = false;
          completionUpdate.emailSendingCompletedAt = completedDate;
          
          try {
            await updateCampaignStatusAndProgress(campaignId, completionUpdate, campaign.userId);
            console.log(`🎉 ✅ Campaign ${campaignId} FIRESTORE UPDATE COMPLETED! Status: completed, Progress: ${progress}`);
            
            // ✅ DASHBOARD OPTIMIZATION: Update campaign status counters for instant dashboard updates
            const { updateCampaignStatus, incrementCampaignCompleted } = require('../utils/dashboardSummary');
            updateCampaignStatus(campaign.userId, 'running', 'completed').catch(err => {
              console.warn('⚠️ Dashboard status update failed (non-blocking):', err.message);
            });
            incrementCampaignCompleted(campaign.userId, completedDate).catch(err => {
              console.warn('⚠️ Dashboard completion counter failed (non-blocking):', err.message);
            });
          } catch (updateError) {
            console.error(`❌ CRITICAL: Failed to update campaign ${campaignId} to completed:`, updateError);
            console.error(`❌ Update data:`, completionUpdate);
            throw updateError; // Re-throw to ensure we know about this
          }
          return; // Stop the email sending process
        } else {
          // Campaign still in progress - update with running status
          console.log(`📊 UPDATING CAMPAIGN ${campaignId} PROGRESS`);
          console.log(`📈 Progress stats: ${progress} (${percentComplete}%) - ${remainingPendingRecipients.length} remaining`);
          
          const progressUpdate = {
            sentRecipients: updatedSentRecipients,
            lastSentAt: new Date(),
            lastSent: new Date(), // ✅ COST OPTIMIZATION: Add aggregation field
            sentCount: sentCount,
            progress: progress,
            percentComplete: percentComplete,
            emailsSent: sentCount,
            totalRecipients: totalRecipients,
            pendingRecipients: remainingPendingRecipients
          };
          
          // ✅ COST OPTIMIZATION: Set firstSent if this is the first email sent
          if (sentCount === 1) {
            progressUpdate.firstSent = new Date();
          }
          
          try {
            await updateCampaignStatusAndProgress(campaignId, progressUpdate, campaign.userId);
            console.log(`📊 ✅ Campaign ${campaignId} FIRESTORE PROGRESS UPDATED! Progress: ${progress} (${percentComplete}%)`);
          } catch (updateError) {
            console.error(`❌ CRITICAL: Failed to update campaign ${campaignId} progress:`, updateError);
            console.error(`❌ Update data:`, progressUpdate);
            throw updateError; // Re-throw to ensure we know about this
          }
        }
        
        // ✅ FIX: sendLog entry already created in sendEmail() function - no need for duplicate logging
        console.log(`✅ Campaign ${campaignId}: Sent email to ${recipientEmail} (${recipientName}) - ${updatedSentRecipients.length}/${allRecipients.length}`);
        
        // ⚡ TEST MODE: Use 5-second interval for testing (when testMode=true in campaign)
        let intervalMs;
        if (campaign.testMode === true) {
          intervalMs = 5000; // 5 seconds for testing
          console.log(`⚡ TEST MODE - Using 5-second interval for campaign ${campaignId}`);
        } else {
          intervalMs = (11 + Math.random() * 2) * 60 * 1000; // 11-13 minutes in production
        }
        const nextSendTime = new Date(Date.now() + intervalMs);
        console.log(`⏰ Campaign ${campaignId}: Next email scheduled for ${nextSendTime.toISOString()}`);
        
        setTimeout(sendNextEmail, intervalMs);
        
      } catch (error) {
        console.error(`❌ Campaign ${campaignId}: Failed to send to ${recipientEmail}:`, error.message);
        console.error(`❌ Gmail API Error Details:`, {
          message: error.message,
          code: error.code,
          response: error.response?.data || 'No response data'
        });
        // ✅ FIX: Log failure directly to sendLog (no helper function to prevent duplicates)
        await campaignRef.collection('sendLog').add({
          recipientEmail: recipientEmail,
          sentAt: new Date(),
          status: 'failed',
          gmailAccount: gmailAccountObj.email, // gmailAccountObj is an object here, so use .email
          subject: emailSubject,
          error: error.message
        });
        
        // Still schedule next email after failure
        // ⚡ TEST MODE: Use 5-second interval for testing
        const intervalMs = campaign.testMode === true ? 5000 : (11 + Math.random() * 2) * 60 * 1000;
        setTimeout(sendNextEmail, intervalMs);
      }
      
    } catch (error) {
      console.error(`❌ Campaign ${campaignId}: Email process error:`, error.message);
      
      // ✅ FIX: On critical error, release lock and stop the loop
      try {
        await campaignRef.update({
          isEmailSendingRunning: false,
          emailSendingCompletedAt: new Date(),
          error: error.message,
          errorAt: new Date()
        });
        console.log(`🛑 Campaign ${campaignId} stopped due to critical error`);
      } catch (updateError) {
        console.error(`Failed to update campaign after error:`, updateError);
      }
      
      // Don't retry - stop the loop on critical errors
      return;
    }
  };
  
  // Start sending immediately
  sendNextEmail();
  
  // ❌ REMOVED: finally block that was releasing the lock too early
  // The lock is now released in the appropriate exit points within sendNextEmail()
}

// Helper: createRawEmail()
const createRawEmail = ({ to, from, subject, body }) => {
  const str = [
    `To: ${to}`,
    `From: ${from}`,
    `Subject: ${subject}`,
    '',
    body,
  ].join('\n');
  
  return Buffer.from(str)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
};

// ✅ DEPRECATED: Helper function no longer needed - sendLog entries created directly
// This function is deprecated to prevent duplicate sendLog creation
const logSendSuccess = async (campaignId, email, gmailAccount = null, userUid = null, isLegacy = false) => {
  console.warn('⚠️ DEPRECATED: logSendSuccess called - sendLog entries should be created directly to prevent duplicates');
  // Function disabled to prevent duplicate sendLog entries
  return;
};

// ✅ DEPRECATED: Helper function no longer needed - sendLog entries created directly  
// This function is deprecated to prevent duplicate sendLog creation
const logSendFailure = async (campaignId, email, errorMessage, gmailAccount = null, userUid = null, isLegacy = false) => {
  console.warn('⚠️ DEPRECATED: logSendFailure called - sendLog entries should be created directly to prevent duplicates');
  // Function disabled to prevent duplicate sendLog entries
  return;
};

// Add this route to get a single campaign
// ✅ API to fetch campaign details (Include Subscription Status)
router.get("/:campaignId", checkSubscription, async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;
    
    // Try to find campaign in new collection first
    let campaignDoc = await db.collection("campaigns").doc(campaignId).get();
    let campaignData = null;
    let source = 'campaigns';

    if (campaignDoc.exists) {
      campaignData = campaignDoc.data();
      // Verify user owns this campaign (UID-based)
      if (campaignData.userId !== userUid) {
        return res.status(403).json({ error: "Unauthorized access to campaign" });
      }
    } else {
      // ✅ MIGRATION: Campaign not found in campaigns/ collection
      return res.status(404).json({ error: "Campaign not found" });
    }

    res.json({
      id: campaignDoc.id,
      ...campaignData,
      isSubscribed: req.isSubscribed, // ✅ Return subscription status
      source, // For debugging
    });
  } catch (error) {
    console.error("Error getting campaign:", error);
    res.status(500).json({ error: "Failed to get campaign details" });
  }
});


// ✅ PRODUCTION: Manual run endpoint - ONLY for draft campaigns as debug fallback
router.post("/run/:campaignId", checkSubscription, async (req, res) => {
  console.log("\n=== Manual Campaign Run (Debug Fallback) ===");
  try {
    const { campaignId } = req.params;
    const { gmailAccount } = req.body;
    const userUid = req.user.uid || await getUserUid(req.user.email);

    if (!gmailAccount) {
      return res.status(400).json({ error: "Gmail account must be selected" });
    }

    // Load campaign fresh from Firestore
    const campaignRef = db.collection('campaigns').doc(campaignId);
    const campaignSnap = await campaignRef.get();
    if (!campaignSnap.exists) {
      return res.status(404).json({ error: 'Campaign not found' });
    }
    const campaign = campaignSnap.data();

    // ✅ PRODUCTION: Only allow manual run for draft campaigns
    if (campaign.status !== "draft") {
      return res.status(400).json({ 
        error: `Manual run only allowed for draft campaigns. Current status: ${campaign.status}. Use production flow instead.` 
      });
    }

    // Check payment status
    if (campaign.paymentStatus !== "paid") {
      return res.status(400).json({ error: "Payment required before running campaign" });
    }

    // Check recipients
    let recipients = campaign.recipients || campaign.pendingRecipients || [];
    if (recipients.length === 0) {
      return res.status(400).json({ error: "No recipients found." });
    }

    if (typeof recipients[0] === 'object' && recipients[0].email) {
      recipients = recipients.map(r => r.email);
    }

    // Set campaign status to "running" in Firestore before starting
    await campaignRef.update({ 
      status: "running",
      gmailAccount: gmailAccount // Update Gmail account
    });

    // Pass recipients to runCampaignWithRecipients
    const result = await runCampaignWithRecipients(campaignId, recipients);

    return res.json({
      success: true,
      message: "Campaign started successfully (manual debug mode)",
      ...result
    });
  } catch (error) {
    console.error("❌ Error running campaign:", error);
    
    // If campaign failed to start, revert status
    try {
      const campaignRef = db.collection("campaigns").doc(req.params.campaignId);
      await campaignRef.update({ 
        status: "draft",
        error: error.message,
        errorAt: new Date()
      });
    } catch (revertError) {
      console.error("Failed to revert campaign status:", revertError);
    }
    
    res.status(500).json({ error: error.message || "Failed to run campaign" });
  }
});






// ✅ DEBUG: Endpoint to inspect sendLog data for quota debugging
router.get("/debug-sendlog/:campaignId", async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    
    console.log("🔍 DEBUG SENDLOG: Inspecting sendLog for campaign:", campaignId);
    
    const campaignRef = db.collection("campaigns").doc(campaignId);
    const campaignDoc = await campaignRef.get();
    
    if (!campaignDoc.exists) {
      return res.status(404).json({ error: "Campaign not found" });
    }
    
    const campaignData = campaignDoc.data();
    if (campaignData.userId !== userUid) {
      return res.status(403).json({ error: "Unauthorized" });
    }
    
    // Get ALL sendLog entries for this campaign
    const sendLogSnapshot = await campaignRef.collection('sendLog')
      .orderBy('sentAt', 'desc')
      .get();
    
    const sendLogEntries = [];
    const todayUTC = new Date().toISOString().split("T")[0];
    
    sendLogSnapshot.forEach(doc => {
      const logData = doc.data();
      const sentDate = logData.sentAt?.toDate ? logData.sentAt.toDate() : new Date(logData.sentAt);
      const entryDate = sentDate.toISOString().split("T")[0];
      
      sendLogEntries.push({
        id: doc.id,
        recipientEmail: logData.recipientEmail,
        sentAt: sentDate.toISOString(),
        entryDate: entryDate,
        isToday: entryDate === todayUTC,
        status: logData.status,
        gmailAccount: logData.gmailAccount,
        subject: logData.subject
      });
    });
    
    // Calculate quota for this campaign's Gmail account
    const gmailAccountEmail = campaignData.gmailAccount;
    const dailyEmailsSent = await calculateDailyEmailsSent(gmailAccountEmail, userUid, req.user.email);
    
    res.json({
      campaignId,
      campaignGmailAccount: gmailAccountEmail,
      todayUTC,
      totalSendLogEntries: sendLogEntries.length,
      todaysEntries: sendLogEntries.filter(e => e.isToday).length,
      calculatedDailyEmailsSent: dailyEmailsSent,
      sendLogEntries: sendLogEntries,
      debug: {
        campaignData: {
          name: campaignData.name || campaignData.emailSubject,
          status: campaignData.status,
          gmailAccount: campaignData.gmailAccount,
          totalRecipients: campaignData.totalRecipients,
          sentCount: campaignData.sentCount
        }
      }
    });
  } catch (error) {
    console.error("❌ DEBUG SENDLOG: Error:", error);
    res.status(500).json({ error: error.message });
  }
});

// ✅ DEBUG: Endpoint to debug overall quota calculation across all campaigns
router.get("/debug-quota/:gmailAccount", async (req, res) => {
  try {
    const { gmailAccount } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;
    
    console.log("🔍 DEBUG QUOTA: Analyzing quota for Gmail account:", gmailAccount);
    
    const todayUTC = new Date().toISOString().split("T")[0];
    
    // Get all campaigns for this user
    const campaigns = await db.collection("campaigns").where("userId", "==", userUid).get();
    
    const analysis = {
      gmailAccount,
      todayUTC,
      totalCampaigns: campaigns.size,
      campaignsUsingThisGmail: 0,
      totalEmailsSentToday: 0,
      campaignBreakdown: []
    };
    
    for (const campaignDoc of campaigns.docs) {
      const campaignData = campaignDoc.data();
      const campaignGmail = campaignData.gmailAccount || campaignData.userEmail;
      
      if (campaignGmail !== gmailAccount) {
        continue; // Skip campaigns not using this Gmail account
      }
      
      analysis.campaignsUsingThisGmail++;
      
      // Get sendLog for this campaign
      const sendLogSnapshot = await campaignDoc.ref.collection('sendLog')
        .where("status", "==", "sent")
        .where("gmailAccount", "==", gmailAccount)
        .get();
      
      const todaysEmails = sendLogSnapshot.docs.filter(logDoc => {
        const logData = logDoc.data();
        const sentDate = logData.sentAt?.toDate ? logData.sentAt.toDate() : new Date(logData.sentAt);
        const entryDate = sentDate.toISOString().split("T")[0];
        return entryDate === todayUTC;
      });
      
      analysis.totalEmailsSentToday += todaysEmails.length;
      
      analysis.campaignBreakdown.push({
        campaignId: campaignDoc.id,
        campaignName: campaignData.name || campaignData.emailSubject,
        campaignGmailAccount: campaignGmail,
        totalSentLogEntries: sendLogSnapshot.size,
        todaysEmailsFromThisCampaign: todaysEmails.length,
        sendLogDetails: todaysEmails.map(logDoc => {
          const logData = logDoc.data();
          const sentDate = logData.sentAt?.toDate ? logData.sentAt.toDate() : new Date(logData.sentAt);
          return {
            recipientEmail: logData.recipientEmail,
            sentAt: sentDate.toISOString(),
            entryDate: sentDate.toISOString().split("T")[0],
            gmailAccount: logData.gmailAccount
          };
        })
      });
    }
    
    // Also calculate using the main function for comparison
    const calculatedDailyEmailsSent = await calculateDailyEmailsSent(gmailAccount, userUid, userEmail);
    
    analysis.calculatedViaMainFunction = calculatedDailyEmailsSent;
    analysis.manualCalculationMatches = (analysis.totalEmailsSentToday === calculatedDailyEmailsSent);
    
    res.json(analysis);
  } catch (error) {
    console.error("❌ DEBUG QUOTA: Error:", error);
    res.status(500).json({ error: error.message });
  }
});

// ✅ FIX: Add debug endpoint to check if campaign exists in Firestore
router.get("/debug/:campaignId", async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;
    
    console.log("🔍 DEBUG: Checking campaign existence:", campaignId);
    console.log("🔍 DEBUG: User UID:", userUid);
    console.log("🔍 DEBUG: User Email:", userEmail);
    
    // ✅ MIGRATION: Check only campaigns collection - single source of truth
    const campaignDoc = await db.collection("campaigns").doc(campaignId).get();
    
    const result = {
      campaignId,
      userUid,
      userEmail,
      existsInCampaigns: campaignDoc.exists,
      campaignData: campaignDoc.exists ? campaignDoc.data() : null,
      ownershipCheck: {
        campaignsMatch: campaignDoc.exists ? (campaignDoc.data().userId === userUid) : false
      }
    };
    
    console.log("🔍 DEBUG: Campaign check result:", result);
    res.json(result);
  } catch (error) {
    console.error("❌ DEBUG: Error checking campaign:", error);
    res.status(500).json({ error: error.message });
  }
});

// ✅ Note: Email open tracking moved to server.js at /api/track-open (no auth required)


// Add new endpoint to get quota information for a Gmail account
router.get("/quota/:email", async (req, res) => {
  try {
    const { email } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    
    if (!email) {
      return res.status(400).json({ error: "Email parameter is required" });
    }

    const userTokensRef = db.collection("userTokens").doc(userUid);
    const userDoc = await userTokensRef.get();

    if (!userDoc.exists) {
      return res.status(404).json({ error: "User tokens not found" });
    }

    const userData = userDoc.data();
    const accounts = userData.accounts || [];
    const account = accounts.find(acc => acc.email === email);

    if (!account) {
      return res.status(404).json({ error: `Gmail account ${email} not found` });
    }

    const remainingQuota = await calculateRemainingQuotaFromSendLog(email, userUid);
    const quotaUsed = 40 - remainingQuota;
    
    // Calculate next reset (tomorrow at UTC midnight)
    const nextReset = new Date();
    nextReset.setUTCHours(0, 0, 0, 0);
    nextReset.setUTCDate(nextReset.getUTCDate() + 1);

    res.json({
      remainingQuota,
      nextReset: moment(nextReset).fromNow(),
      totalQuota: 40,
      used: quotaUsed,
      email: email,
    });
  } catch (error) {
    console.error("❌ Error fetching quota:", error);
    res.status(500).json({
      error: "Failed to fetch quota",
      details: error.message || "Unknown error",
      email: req.params.email,
    });
  }
});





// 1. Get all campaigns with optional pagination
router.get("/", async (req, res) => {
  console.log("\n=== Fetching Campaigns Start ===");
  try {
    // ✅ PHASE 2: Enhanced pagination support (backward compatible)
    const page = parseInt(req.query.page) || 1;
    const limit = parseInt(req.query.limit) || 20;
    const effectiveLimit = req.query.limit === '1000' ? 1000 : limit;
    const startIndex = (page - 1) * limit;
    
    // ✅ PHASE 2: Optional cursor-based pagination (more efficient)
    const useCursorPagination = req.query.cursor !== undefined;
    const cursorId = req.query.cursor || null; // Document ID to start after
    const sortBy = req.query.sortBy || 'createdAt';
    const sortOrder = req.query.sortOrder || 'desc';
    
    // Ensure we have user identification
    let userUid;
    try {
      userUid = req.user.uid || await getUserUid(req.user.email);
    } catch (uidError) {
      console.error("❌ Failed to get user UID:", uidError);
      return res.status(400).json({ 
        error: "Failed to identify user",
        details: uidError.message 
      });
    }
    
    const userEmail = req.user.email;

    console.log("📊 Querying campaigns for user:", { userUid, userEmail });
    console.log("🔍 req.user from token:", req.user);
    console.log("🔍 UID source:", req.user.uid ? 'from_token' : 'from_database_lookup');
    console.log("🔍 About to query campaigns collection with userId:", userUid);
    console.log("🔍 About to query campaigns collection with userId:", userUid);
    
    let newSnapshot, legacySnapshot;
    
    try {
      // ✅ MIGRATION: Only query campaigns/ collection - single source of truth
      const campaignsRefUnordered = db.collection("campaigns")
        .where("userId", "==", userUid);

      console.log("🔍 Querying campaigns collection (single source of truth)...");
      
      // Try both ordered and unordered queries to ensure we don't miss campaigns
      const [newSnapshotUnordered, newSnapshotOrdered] = await Promise.all([
        campaignsRefUnordered.get().catch(err => {
          console.warn("⚠️ Error fetching unordered campaigns:", err.message);
          return { docs: [], size: 0 };
        }),
        db.collection("campaigns")
          .where("userId", "==", userUid)
          .orderBy("createdAt", "desc")
          .get().catch(err => {
          console.warn("⚠️ Error fetching ordered campaigns (this is expected for new campaigns):", err.message);
          return { docs: [], size: 0 };
        })
      ]);
      
      // Use unordered results as primary, ordered as fallback for performance
      newSnapshot = newSnapshotUnordered.size > 0 ? newSnapshotUnordered : newSnapshotOrdered;
      legacySnapshot = { docs: [], size: 0 }; // ✅ MIGRATION: No longer query emailCampaigns
      
      console.log("🔍 Unordered campaigns found:", newSnapshotUnordered.size);
      console.log("🔍 Ordered campaigns found:", newSnapshotOrdered.size);
      console.log("🔍 Using campaigns count:", newSnapshot.size);
      
      // ✅ FIX: If no campaigns found, try alternative UID lookup as fallback
      if (newSnapshot.size === 0 && legacySnapshot.size === 0) {
        console.log("🔍 No campaigns found, trying alternative UID lookup...");
        
        try {
          // Try querying by email in campaigns collection (in case UID mismatch)
          const alternativeSnapshot = await db.collection("campaigns")
            .where("userEmail", "==", userEmail)
            .get();
            
          if (alternativeSnapshot.size > 0) {
            console.log("🔍 Found campaigns with email-based query:", alternativeSnapshot.size);
            newSnapshot = alternativeSnapshot;
          }
        } catch (altError) {
          console.warn("⚠️ Alternative query failed:", altError.message);
        }
      }
    } catch (firestoreError) {
      console.error("❌ Firestore query error:", firestoreError);
      return res.status(500).json({
        error: "Database connection error",
        details: firestoreError.message
      });
    }

    const campaigns = [];
    
    console.log("🔍 New campaigns query result size:", newSnapshot?.size || 0);
    console.log("🔍 Legacy campaigns query result size:", legacySnapshot?.size || 0);
    
    // ✅ FIX: Enhanced campaign processing with detailed logging
    if (newSnapshot && newSnapshot.forEach) {
      console.log("🔍 Processing new campaigns...");
      for (const doc of newSnapshot.docs) {
        const data = doc.data();
        const campaignInfo = { 
          id: doc.id, 
          name: data.emailSubject || data.name, // Use emailSubject as name with fallback
          userId: data.userId, 
          status: data.status, 
          paymentStatus: data.paymentStatus,
          createdAt: data.createdAt,
          createdAtType: typeof data.createdAt,
          hasCreatedAt: !!data.createdAt,
          source: 'campaigns'
        };
        
        console.log("🔍 New campaign found:", campaignInfo);
        
        // ✅ FIX: Validate campaign ownership before adding
        if (data.userId === userUid) {
          // ✅ FIXED: Calculate accurate counts from sendLog for EmailCampaigns
          let totalSent = 0;
          let firstSent = null;
          let lastSent = null;
          
          try {
            const sendLogSnapshot = await db.collection("campaigns")
              .doc(doc.id)
              .collection("sendLog")
              .where("status", "==", "sent")
              .orderBy("sentAt", "asc")
              .get();
            
            if (sendLogSnapshot.size > 0) {
              totalSent = sendLogSnapshot.size;
              
              // Get first and last sent dates from sendLog
              const firstDoc = sendLogSnapshot.docs[0];
              const lastDoc = sendLogSnapshot.docs[sendLogSnapshot.size - 1];
              
              firstSent = firstDoc.data().sentAt;
              lastSent = lastDoc.data().sentAt;
              
              console.log(`📅 EmailCampaigns: Campaign ${doc.id} sendLog: ${totalSent} emails sent successfully`);
            } else {
              // Fallback to campaign-level aggregation fields if no sendLog
              firstSent = data.firstSent || data.startedAt || null;
              lastSent = data.lastSent || data.lastSentAt || data.sentAt || null;
              totalSent = data.sentCount || data.emailsSent || 0;
            }
          } catch (sendLogError) {
            console.warn(`⚠️ EmailCampaigns: Error fetching sendLog for campaign ${doc.id}:`, sendLogError);
            // Fallback to campaign-level aggregation fields
            firstSent = data.firstSent || data.startedAt || null;
            lastSent = data.lastSent || data.lastSentAt || data.sentAt || null;
            totalSent = data.sentCount || data.emailsSent || 0;
          }
          
          // ✅ NEW: Calculate daily emails sent using the new unified system
          const gmailAccountEmail = data.gmailAccount || data.userEmail;
          let dailyEmailsSent = 0;
          
          console.log(`🔍 EmailCampaigns: Campaign ${doc.id} Gmail account: ${gmailAccountEmail} (from gmailAccount: ${data.gmailAccount}, userEmail: ${data.userEmail})`);
          
          if (gmailAccountEmail && gmailAccountEmail !== 'N/A') {
            // ✅ FIX: Calculate total emails sent today by this Gmail account across ALL campaigns
            dailyEmailsSent = await calculateDailyEmailsSent(gmailAccountEmail, userUid, userEmail);
            console.log(`📊 EmailCampaigns: Campaign ${doc.id} calculated dailyEmailsSent: ${dailyEmailsSent} for ${gmailAccountEmail} (across ALL campaigns)`);
            console.log(`🔍 VERIFICATION: Raw sendLog count in backend route: ${dailyEmailsSent}`);
          } else {
            console.log(`⚠️ EmailCampaigns: Skipping quota calculation for campaign ${doc.id} - no valid Gmail account`);
          }

          campaigns.push({
            id: doc.id,
            ...data,
            // ✅ FIX: Ensure name field uses emailSubject for proper display
            name: data.emailSubject || data.name, // Use emailSubject as name with fallback
            // Ensure recipients is always an array
            recipients: Array.isArray(data.recipients) ? data.recipients : [],
            sentRecipients: Array.isArray(data.sentRecipients) ? data.sentRecipients : [],
            pendingRecipients: Array.isArray(data.pendingRecipients) ? data.pendingRecipients : [],
            // ✅ FIXED: Add computed fields from sendLog for UI
            firstSent: firstSent,
            lastSent: lastSent,
            totalSent: totalSent,
            sentCount: totalSent, // ✅ FIX: Use sendLog count for progress display
            progress: `${totalSent}/${data.totalRecipients || (data.recipients?.length || 0)}`, // ✅ FIX: Use sendLog-based progress
            dailyEmailsSent: dailyEmailsSent, // ✅ NEW: Use calculated daily emails sent from send logs
            totalRecipients: data.totalRecipients || (data.recipients?.length || 0),
            source: 'campaigns' // Track source for debugging
          });
          console.log("✅ Campaign added to results:", doc.id);
        } else {
          console.warn("⚠️ Campaign ownership mismatch. Expected userId:", userUid, "Got:", data.userId);
        }
      }
    }

    // ✅ MIGRATION: No longer process legacy emailCampaigns - campaigns/ is single source of truth
    console.log(`🔍 MIGRATION: Skipping legacy emailCampaigns processing - using campaigns/ only`);

    // Sort all campaigns by creation date (newest first) with fallback prioritizing new campaigns
    campaigns.sort((a, b) => {
      let aTime, bTime;
      
      // Handle different createdAt formats with prioritized fallback for new campaigns
      if (a.createdAt?.toDate) {
        aTime = a.createdAt.toDate();
      } else if (a.createdAt?._seconds) {
        aTime = new Date(a.createdAt._seconds * 1000);
      } else if (a.createdAt?.seconds) {
        aTime = new Date(a.createdAt.seconds * 1000);
      } else if (a.createdAt) {
        aTime = new Date(a.createdAt);
      } else {
        // ✅ FIX: For campaigns without createdAt, use a future timestamp to keep them at the top
        // This ensures newly created campaigns (which have null createdAt initially) stay visible
        aTime = new Date(Date.now() + 86400000); // +24 hours to ensure they appear first
      }
      
      if (b.createdAt?.toDate) {
        bTime = b.createdAt.toDate();
      } else if (b.createdAt?._seconds) {
        bTime = new Date(b.createdAt._seconds * 1000);
      } else if (b.createdAt?.seconds) {
        bTime = new Date(b.createdAt.seconds * 1000);
      } else if (b.createdAt) {
        bTime = new Date(b.createdAt);
      } else {
        // ✅ FIX: For campaigns without createdAt, use a future timestamp to keep them at the top
        bTime = new Date(Date.now() + 86400000); // +24 hours to ensure they appear first
      }
      
      return bTime - aTime;
    });

    const paginatedCampaigns = campaigns.slice(startIndex, startIndex + effectiveLimit);

    const newCount = newSnapshot?.size || 0;
    const legacyCount = legacySnapshot?.size || 0;
    
    console.log(`✅ Successfully fetched ${campaigns.length} campaigns (${newCount} new, ${legacyCount} legacy)`);
    console.log("🔍 Campaign IDs found:", campaigns.map(c => ({ 
      id: c.id, 
      name: c.name, // This should now properly show emailSubject
      emailSubject: c.emailSubject, // Show both for debugging
      status: c.status, 
      paymentStatus: c.paymentStatus, 
      source: c.source,
      createdAt: c.createdAt ? (c.createdAt.toDate ? c.createdAt.toDate().toISOString() : c.createdAt) : 'null',
      userId: c.userId
    })));
    console.log("🔍 Campaigns after sorting (first 3):", campaigns.slice(0, 3).map(c => ({ 
      id: c.id, 
      name: c.name, 
      createdAt: c.createdAt ? (c.createdAt.toDate ? c.createdAt.toDate().toISOString() : c.createdAt) : 'null' 
    })));
    
    // ✅ FIX: Add comprehensive response logging for debugging
    console.log("🔍 Final response will contain:");
    console.log("  - Total campaigns:", campaigns.length);
    console.log("  - Paginated campaigns:", paginatedCampaigns.length);
    console.log("  - Page:", page, "of", Math.ceil(campaigns.length / limit));
    console.log("  - Campaign IDs in response:", paginatedCampaigns.map(c => c.id));
    
    console.log("=== Fetching Campaigns End ===\n");
    
    // ✅ VERIFICATION: Log API response data before sending
    console.log(`🔍 EMAIL CAMPAIGNS API RESPONSE: Sending ${paginatedCampaigns.length} campaigns`);
    if (paginatedCampaigns.length > 0) {
      const firstCampaign = paginatedCampaigns[0];
      console.log(`🔍 FIRST CAMPAIGN DATA:`, {
        id: firstCampaign.id,
        name: firstCampaign.name,
        dailyEmailsSent: firstCampaign.dailyEmailsSent,
        gmailAccount: firstCampaign.gmailAccount,
        totalSent: firstCampaign.totalSent
      });
    }
    
    res.json({
      campaigns: paginatedCampaigns,
      total: campaigns.length,
      page,
      totalPages: Math.ceil(campaigns.length / effectiveLimit),
      debug: {
        newCampaigns: newCount,
        legacyCampaigns: legacyCount,
        userUid,
        userEmail,
        queriedCollections: ['campaigns'], // ✅ MIGRATION: Single source of truth
        unorderedQueryUsed: true,
        totalCampaignsBeforePagination: campaigns.length,
        paginatedCampaignsCount: paginatedCampaigns.length,
        limit: effectiveLimit,
        startIndex,
        message: campaigns.length === 0 ? "No campaigns found for this user" : `Found ${campaigns.length} campaigns`
      }
    });
  } catch (error) {
    console.error("❌ Error fetching campaigns:", error);
    res.status(500).json({ 
      error: "Failed to fetch campaigns",
      details: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

// Create a new campaign
router.post("/", async (req, res) => {
  console.log("\n=== Creating Campaign Start ===");
  try {
    const { emailSubject, emailBody, recipients, contactTier, searchTerm, gmailAccount, name, emailContent, contentVariations } = req.body;
    const userUid = req.user.uid || await getUserUid(req.user.email);

    // ✅ CLEAN: Use standard fields only
    const emailSubjectValue = emailSubject || name;
    const emailBodyValue = emailBody || emailContent;

    // Collect all validation errors to show comprehensive feedback
    const validationErrors = [];

    // Email Subject validation with fallback
    if (!emailSubjectValue || emailSubjectValue.trim() === '') {
      validationErrors.push('Email subject is required');
    }

    // Email Body validation with fallback  
    if (!emailBodyValue || emailBodyValue.trim() === '') {
      validationErrors.push('Email content is required');
    }

    // Search Term validation
    if (!searchTerm || searchTerm.trim() === '') {
      validationErrors.push('Search term is required');
    }

    // Contact Tier validation
    if (!contactTier || !["500", "1000"].includes(contactTier)) {
      validationErrors.push('Valid contact tier must be selected (500 or 1000)');
    }

    // Gmail Account validation
    if (!gmailAccount || gmailAccount.trim() === '') {
      validationErrors.push('Gmail account must be selected');
    }

    // Return all validation errors at once
    if (validationErrors.length > 0) {
      return res.status(400).json({ 
        error: validationErrors.length === 1 ? validationErrors[0] : 'Multiple validation errors',
        errors: validationErrors 
      });
    }

    // ✅ FIX: Trust frontend's calculated amount (includes Target Country £5 add-on)
    // This matches AFC's approach where frontend calculates and backend stores it
    const amount = req.body.amount || (contactTier === "1000" ? 25 : 15);
    
    // ✅ SECURITY: Validate amount is within acceptable range
    if (!amount || amount < 15 || amount > 700) {
      return res.status(400).json({ 
        error: `Invalid payment amount: £${amount}. Must be between £15-£700.`,
        providedAmount: amount,
        contactTier
      });
    }

    // Use provided pre-spun variations, or empty if none provided
    let finalContentVariations = contentVariations && Array.isArray(contentVariations) && contentVariations.length > 0 
      ? contentVariations 
      : [];

    // ✅ Spintax v2: Validate variations if v2 is enabled
    if (USE_SPINTAX_V2 && finalContentVariations.length > 0) {
      const validation = validateForCampaign(finalContentVariations);
      
      if (!validation.valid) {
        console.error('🌀 [Spintax v2] Validation failed:', validation.summary);
        console.error('🌀 [Spintax v2] Errors:', validation.errors);
        
        return res.status(400).json({ 
          error: 'Invalid content variations',
          details: validation.summary,
          errors: validation.errors,
          warnings: validation.warnings
        });
      }
      
      console.log('🌀 [Spintax v2] Validation passed:', validation.summary);
      console.log('🌀 [Spintax v2] Metadata:', {
        resolvedCheck: validation.resolved.valid,
        uniquenessRatio: validation.uniqueness.uniquenessRatio,
        variationCount: validation.count.count
      });
    }

    console.log("📊 ContentVariations processing:", {
      providedVariations: contentVariations ? contentVariations.length : 0,
      finalVariations: finalContentVariations.length,
      usingProvidedVariations: !!(contentVariations && Array.isArray(contentVariations) && contentVariations.length > 0),
      spintaxVersion: USE_SPINTAX_V2 ? 'v2' : 'v1',
      validated: USE_SPINTAX_V2 && finalContentVariations.length > 0,
      contentVariationsPreview: contentVariations && Array.isArray(contentVariations) ? 
        contentVariations.map((v, i) => `${i+1}: ${typeof v === 'string' ? v.substring(0, 50) : typeof v}...`) : 
        'none'
    });

    const campaignData = {
      // ✅ UNIFIED SCHEMA: Use unified values with fallback support
      emailSubject: emailSubjectValue, // Use unified value with fallback
      emailBody: emailBodyValue, // Use unified value with fallback
      contentVariations: finalContentVariations, // Store variations for preview
      recipients: [], // Will be array of {email: "...", name: "..."} objects
      sentRecipients: [], // Track which recipients have been sent to
      logs: [], // Email send logs
      userId: userUid, // Use UID instead of email
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      status: "draft", // lowercase for consistency
      paymentStatus: "unpaid", // Start as unpaid
      // ✅ FIX: Initialize progress tracking fields
      sentCount: 0,
      totalRecipients: 0,
      progress: "0/0",
      percentComplete: 0,
      emailsSent: 0, // Legacy field for compatibility
      dailyEmailsSent: 0, // ✅ NEW: Track emails sent today for New Daily Quota display
      quota: 40, // ✅ DEPRECATED: Legacy field - New Daily Quota uses 40 hardcoded
      lastEmailDate: null, // ✅ DEPRECATED: Legacy field - New Daily Quota uses sendLog dates
      pendingRecipients: [],
      opened: 0,
      clicked: 0,
      bounced: 0,
      responses: 0,
      contactTier,
      amount,
      searchTerm,
      gmailAccount, // Store the selected Gmail account
      paused: false,
      lastSentAt: null, // Track when last email was sent
      completedAt: null // Track when campaign completed
    };

    console.log("📊 Creating campaign in Firestore...");
    console.log("🔍 User from token:", { email: req.user.email, uid: req.user.uid });
    console.log("🔍 Resolved userUid:", userUid);
    console.log("🔍 UID source:", req.user.uid ? 'from_token' : 'from_database_lookup');
    console.log("🔍 Campaign data to save:", { 
      ...campaignData, 
      emailContent: "[CONTENT_HIDDEN]",
      userId: campaignData.userId 
    });
    
    const docRef = await db.collection("campaigns").add(campaignData);
    console.log("✅ Campaign created successfully with ID:", docRef.id);
    console.log("✅ Campaign saved to collection: campaigns");
    console.log("✅ Campaign userId:", campaignData.userId);
    console.log("✅ Campaign createdAt (initial):", campaignData.createdAt);
    console.log("✅ Campaign contentVariations saved:", {
      hasContentVariations: !!(campaignData.contentVariations && campaignData.contentVariations.length > 0),
      variationCount: campaignData.contentVariations ? campaignData.contentVariations.length : 0,
      variationTypes: campaignData.contentVariations ? campaignData.contentVariations.map(v => typeof v) : []
    });
    console.log("✅ Campaign will be returned with ID for immediate frontend display");
    
    // ✅ DASHBOARD OPTIMIZATION: Increment totalCampaigns counter for instant dashboard updates
    const { incrementCampaignCreated } = require('../utils/dashboardSummary');
    incrementCampaignCreated(campaignData.userId, campaignData.createdAt || new Date()).catch(err => {
      console.warn('⚠️ Dashboard campaign counter increment failed (non-blocking):', err.message);
    });
    
    // Add audit log for campaign creation
    await addAuditLog(
      docRef.id,
      LOG_TYPES.CREATED,
      `Campaign "${emailSubjectValue}" created with ${contactTier} contact tier`,
      {
        contactTier,
        amount,
        searchTerm,
        hasSpintax: emailBodyValue.includes('{') && emailBodyValue.includes('}')
      },
      SOURCES.FRONTEND,
      userUid
    );
    
    // ✅ Setup Firestore listener for this new campaign
    // This will monitor for changes (like payment completion and recipients addition)
    ensureCampaignListener(docRef.id, 'campaigns');
    console.log(`🔍 Firestore listener set up for new campaign ${docRef.id}`);
    
    // ✅ PHASE 2: Create campaign summary for fast dashboard queries
    const { createCampaignSummary } = require('../utils/campaignSummary');
    const { invalidateSummaryCache } = require('../utils/cacheManager');
    
    await createCampaignSummary(userUid, docRef.id, {
      ...campaignData,
      campaignId: docRef.id
    }).catch(err => {
      console.error('⚠️ Failed to create campaign summary (non-blocking):', err);
      // Don't fail campaign creation if summary fails
    });
    
    // Invalidate cache so new campaign appears immediately
    invalidateSummaryCache(userUid);
    
    // Return preview data with the response
    const responseData = { 
      id: docRef.id, 
      ...campaignData,
      preview: {
        variations: finalContentVariations,
        note: "These are example variations of how your email might look with spintax"
      }
    };
    
    console.log("✅ Returning campaign data to frontend:", {
      id: docRef.id,
      hasContentVariations: !!(responseData.contentVariations && responseData.contentVariations.length > 0),
      contentVariationsCount: responseData.contentVariations ? responseData.contentVariations.length : 0,
      previewVariationsCount: responseData.preview.variations.length
    });
    
    res.status(201).json(responseData);
  } catch (error) {
    console.error("❌ Error creating campaign:", error);
    res.status(500).json({ 
      error: "Failed to create campaign",
      details: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

// Get spintax preview variations
router.post("/preview-spintax", async (req, res) => {
  try {
    const { content, count = 3 } = req.body;
    
    if (!content) {
      return res.status(400).json({ error: "Content is required" });
    }

    if (USE_SPINTAX_V2) {
      // Use v2 engine with full metadata
      const result = convertAndGenerate(content, count);
      
      if (!result.success) {
        return res.status(400).json({ 
          error: result.error,
          version: 'v2'
        });
      }
      
      // Validate the generated variations
      const validation = validateForCampaign(result.variations);
      
      res.json({
        original: content,
        spintaxText: result.spintaxText,
        variations: result.variations,
        count: result.variations.length,
        metadata: result.metadata,
        validation: {
          valid: validation.valid,
          summary: validation.summary,
          warnings: validation.warnings
        },
        version: 'v2'
      });
    } else {
      // Use v1 (legacy)
      const variations = generateSpintaxVariations(content, count);
      
      res.json({
        original: content,
        variations,
        count: variations.length,
        version: 'v1'
      });
    }
  } catch (error) {
    console.error("Error generating spintax preview:", error);
    res.status(500).json({ error: "Failed to generate preview" });
  }
});

// Delete a campaign
router.delete("/:id", async (req, res) => {
  console.log("\n=== Deleting Campaign Start ===");
  try {
    const { id } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;

    // Try new collection first
    let campaignRef = db.collection("campaigns").doc(id);
    let campaign = await campaignRef.get();
    let source = 'campaigns';

    if (campaign.exists) {
      const campaignData = campaign.data();
      if (campaignData.userId !== userUid) {
        console.log("❌ Unauthorized deletion attempt");
        return res.status(403).json({ error: "You are not authorized to delete this campaign" });
      }
    } else {
      // ✅ MIGRATION: Campaign not found in campaigns/ collection
      console.log("❌ Campaign not found in campaigns collection");
      return res.status(404).json({ error: "Campaign not found" });
    }

    // Add audit log before deletion
    const campaignData = campaign.data();
    await addAuditLog(
      id,
      LOG_TYPES.DELETED,
      `Campaign "${campaignData.name || 'Unknown'}" deleted`,
      {
        status: campaignData.status,
        paymentStatus: campaignData.paymentStatus,
        recipientCount: Array.isArray(campaignData.recipients) ? campaignData.recipients.length : 0
      },
      SOURCES.FRONTEND,
      userUid
    );
    
    await campaignRef.delete();
    console.log(`✅ Campaign deleted successfully from ${source}`);
    console.log("=== Deleting Campaign End ===\n");
    
    res.json({ message: "Campaign deleted successfully", source });
  } catch (error) {
    console.error("❌ Error deleting campaign:", error);
    res.status(500).json({ 
      error: "Failed to delete campaign",
      details: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

// Add tracking endpoint
router.get("/track/:campaignId", async (req, res) => {
  try {
    const { campaignId } = req.params;
    const { recipient } = req.query;

    if (!campaignId || !recipient) {
      return res.status(400).json({ error: "Missing required parameters" });
    }

    const campaignRef = db.collection("campaigns").doc(campaignId);
    const campaign = await campaignRef.get();

    if (!campaign.exists) {
      return res.status(404).json({ error: "Campaign not found" });
    }

    // Update campaign metrics
    await campaignRef.update({
      opened: admin.firestore.FieldValue.increment(1),
      "metrics.opens": admin.firestore.FieldValue.arrayUnion({
        recipient,
        timestamp: new Date()
      })
    });

    // Return a 1x1 transparent pixel
    res.writeHead(200, {
      'Content-Type': 'image/gif',
      'Content-Length': '43'
    });
    res.end(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'));
  } catch (error) {
    console.error('Error tracking email open:', error);
    res.status(500).json({ error: "Failed to track email" });
  }
});

// ✅ Note: Response tracking moved to server.js at /api/track-response/:campaignId (no auth required)

// Get user's email quota status
router.get("/quota-status", async (req, res) => {
  try {
    res.json({
      dailyLimit: 40,
      emailsSentToday: 0,
      emailsRemaining: 40,
      hasReachedLimit: false,
      nextResetTime: new Date(),
      quotaResetIn: {
        hours: 24,
        minutes: 0
      }
    });
  } catch (error) {
    console.error("Error getting quota status:", error);
    res.status(500).json({ error: "Failed to get quota status" });
  }
});



// ✅ Get campaigns with pending recipients
router.get("/pending", async (req, res) => {
  try {
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;
    
    // ✅ CLEAN: Query campaigns collection only
    const snapshot = await db.collection("campaigns")
      .where("userId", "==", userUid)
      .where("status", "==", "running")
      .where("paused", "==", true)
      .get();

    const pendingCampaigns = [];
    
    // Process campaigns
    snapshot.forEach((doc) => {
      const data = doc.data();
      if (data.pendingRecipients && data.pendingRecipients.length > 0) {
        pendingCampaigns.push({
          id: doc.id,
          name: data.emailSubject || data.name, // Use emailSubject as name with fallback
          pendingCount: data.pendingRecipients.length,
          sentCount: data.sentCount || 0,
          totalRecipients: data.totalRecipients || data.recipients?.length || 0,
          lastSentDate: data.lastSentDate,
          sentFrom: data.sentFrom,
          createdAt: data.createdAt,
          pauseReason: data.pauseReason,
          pausedAt: data.pausedAt,
          source: 'campaigns'
        });
      }
    });

    // ✅ CLEAN: Legacy processing removed

    res.json(pendingCampaigns);
  } catch (error) {
    console.error("❌ Error fetching pending campaigns:", error);
    res.status(500).json({ error: "Failed to fetch pending campaigns" });
  }
});

// ✅ PATCH campaign to update recipients after scraping
router.patch("/:campaignId", async (req, res) => {
  try {
    const { campaignId } = req.params;
    const { recipients, status, paymentStatus } = req.body;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;

    // Try new collection first
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let source = 'campaigns';

    if (campaignDoc.exists) {
      const campaignData = campaignDoc.data();
      if (campaignData.userId !== userUid) {
        return res.status(403).json({ error: "Unauthorized" });
      }
    } else {
      // ✅ CLEAN: No legacy fallbacks
      campaignRef = db.collection("campaigns").doc(campaignId);
      campaignDoc = await campaignRef.get();
      source = 'campaigns';

      if (!campaignDoc.exists) {
        return res.status(404).json({ error: "Campaign not found" });
      }

      const campaignData = campaignDoc.data();
      if (campaignData.userEmail !== userEmail) {
        return res.status(403).json({ error: "Unauthorized" });
      }
    }

    const updateData = {};
    
    // Handle recipients update (from Make.com webhook or manual update) with fail-safe validation
    if (recipients !== undefined) {
      // Validate recipients data
      if (!Array.isArray(recipients)) {
        // Log webhook failure - recipients not an array
        await addAuditLog(
          campaignId,
          LOG_TYPES.ERROR,
          `Webhook failed: Recipients data is not an array (received: ${typeof recipients})`,
          {
            receivedType: typeof recipients,
            receivedData: String(recipients).substring(0, 100),
            webhookSource: 'make_com'
          },
          SOURCES.WEBHOOK,
          userUid
        );
        
        updateData.webhookStatus = "failed";
        updateData.webhookFailureReason = "Recipients data is not an array";
        updateData.lastWebhookAttempt = new Date();
        
        console.log(`❌ Webhook validation failed for campaign ${campaignId}: Recipients not an array`);
      } else {
        // Validate email addresses
        const validEmails = recipients.filter(email => 
          email && 
          typeof email === 'string' && 
          email.includes('@') && 
          email.includes('.') &&
          email.length > 5 &&
          !/\s/.test(email) // No whitespace
        );
        
        if (validEmails.length === 0 && recipients.length > 0) {
          // Log webhook failure - no valid emails
          await addAuditLog(
            campaignId,
            LOG_TYPES.ERROR,
            `Webhook failed: No valid email addresses found in ${recipients.length} recipients`,
            {
              totalReceived: recipients.length,
              validEmails: 0,
              sampleData: recipients.slice(0, 3),
              webhookSource: 'make_com'
            },
            SOURCES.WEBHOOK,
            userUid
          );
          
          updateData.webhookStatus = "failed";
          updateData.webhookFailureReason = "No valid email addresses found";
          updateData.lastWebhookAttempt = new Date();
          
          console.log(`❌ Webhook validation failed for campaign ${campaignId}: No valid emails`);
        } else if (validEmails.length > 0) {
          // Success - update recipients
          const uniqueRecipients = Array.from(new Set(validEmails));
          updateData.recipients = uniqueRecipients;
          updateData.pendingRecipients = uniqueRecipients;
          updateData.recipientsUpdatedAt = new Date();
          updateData.webhookStatus = "success";
          updateData.webhookFailureReason = null;
          updateData.lastWebhookAttempt = new Date();
          // ✅ FIX: Initialize progress fields when recipients are added
          updateData.totalRecipients = uniqueRecipients.length;
          updateData.progress = `0/${uniqueRecipients.length}`;
          updateData.percentComplete = 0;
          updateData.emailsSent = 0;
          
          // If payment is "paid", update status to "pending" if needed
          if (campaignData.paymentStatus === "paid") {
            
            if (campaignData.status === "draft") {
              updateData.status = "pending";
              console.log(`📊 Campaign ${campaignId} status updated from draft to pending (recipients added + payment completed)`);
            }
            
            console.log(`🔄 Campaign ${campaignId} status updated (recipients added + payment completed)`);
          }
          
          console.log(`📧 Recipients successfully updated for campaign ${campaignId}: ${uniqueRecipients.length} valid recipients`);
          
          // Log successful webhook
          await addAuditLog(
            campaignId,
            LOG_TYPES.RECIPIENTS_UPDATED,
            `Recipients updated via webhook: ${uniqueRecipients.length} valid recipients added`,
            {
              recipientCount: uniqueRecipients.length,
              previousCount: Array.isArray(campaignData.recipients) ? campaignData.recipients.length : 0,
              validationPassed: true,
              webhookSource: 'make_com'
            },
            SOURCES.WEBHOOK,
            userUid
          );
          
          // ✅ FIXED: Always trigger standardized auto-run check after recipients update
          try {
            console.log(`🧠 Recipients added: ${uniqueRecipients.length}`);
            console.log(`🚀 Campaign ${campaignId} recipients updated, triggering auto-run check...`);
            
            // ✅ IMPROVED: Call check-and-run logic directly instead of HTTP call to avoid localhost issues
            const checkAndRunResult = await checkAndRunCampaignInternal(campaignId, {
              webhookSecret: process.env.WEBHOOK_SECRET
            });
            
            console.log(`✅ Auto-run check triggered for campaign ${campaignId}:`, checkAndRunResult.message);
            
            // Log the trigger attempt
            await addAuditLog(
              campaignId,
              LOG_TYPES.RUN_STARTED,
              `Auto-run check triggered after recipients update`,
              {
                recipientCount: uniqueRecipients.length,
                triggerSource: 'auto_after_recipients_update',
                checkRunResult: checkAndRunResult.message,
                success: checkAndRunResult.success
              },
              SOURCES.SYSTEM,
              userUid
            );

            // ✅ NEW: Schedule fallback retry if auto-run didn't succeed
            if (!checkAndRunResult.success && !checkAndRunResult.alreadyRunning && !checkAndRunResult.alreadyCompleted) {
              console.log(`⏰ Scheduling fallback retry for campaign ${campaignId} in 30 seconds...`);
              
              setTimeout(async () => {
                try {
                  console.log(`🔄 FALLBACK: Retrying auto-run for campaign ${campaignId}...`);
                  
                  const fallbackResult = await checkAndRunCampaignInternal(campaignId, {
                    webhookSecret: process.env.WEBHOOK_SECRET
                  });
                  
                  await addAuditLog(
                    campaignId,
                    LOG_TYPES.RUN_STARTED,
                    `Fallback auto-run attempt: ${fallbackResult.message}`,
                    {
                      triggerSource: 'fallback_retry',
                      success: fallbackResult.success,
                      fallbackResult: fallbackResult.message
                    },
                    SOURCES.SYSTEM,
                    userUid
                  );
                  
                  console.log(`🔄 FALLBACK: Result for campaign ${campaignId}:`, fallbackResult.message);
                } catch (fallbackError) {
                  console.error(`❌ FALLBACK: Retry failed for campaign ${campaignId}:`, fallbackError.message);
                  
                  await addAuditLog(
                    campaignId,
                    LOG_TYPES.ERROR,
                    `Fallback auto-run retry failed: ${fallbackError.message}`,
                    {
                      error: fallbackError.message,
                      triggerSource: 'fallback_retry'
                    },
                    SOURCES.SYSTEM,
                    userUid
                  );
                }
              }, 30000); // 30 seconds delay
            }
            
          } catch (autoRunError) {
            console.error(`❌ Auto-run check failed for campaign ${campaignId}:`, autoRunError.message);
            
            await addAuditLog(
              campaignId,
              LOG_TYPES.ERROR,
              `Auto-run check failed: ${autoRunError.message}`,
              {
                error: autoRunError.message,
                triggerSource: 'auto_after_recipients_update',
                stack: autoRunError.stack?.substring(0, 500)
              },
              SOURCES.SYSTEM,
              userUid
            );
          }
        } else {
          // Empty recipients array - could be valid in some cases
          updateData.recipients = [];
          updateData.pendingRecipients = [];
          updateData.webhookStatus = "success";
          updateData.webhookFailureReason = null;
          updateData.lastWebhookAttempt = new Date();
          
          console.log(`📧 Empty recipients array received for campaign ${campaignId} - marked as success`);
        }
      }
    }
    
    if (status) {
      updateData.status = status;
      console.log(`📊 Status updated for campaign ${campaignId}: ${status}`);
    }
    
    if (paymentStatus) {
      updateData.paymentStatus = paymentStatus;
      if (paymentStatus === "paid") {
        updateData.paidAt = new Date();
        console.log(`💳 Payment status updated for campaign ${campaignId}: ${paymentStatus}`);
      }
    }

    await updateCampaignStatusAndProgress(campaignId, updateData, userUid);

    console.log(`✅ Campaign ${campaignId} updated successfully:`, updateData);
    
    // Add audit logs for other types of updates (recipients already logged above)
    const campaignData = campaignDoc.data();
    const campaignName = campaignData.name || 'Unknown Campaign';
    
    if (updateData.status && updateData.status !== campaignData.status) {
      await addAuditLog(
        campaignId,
        LOG_TYPES.STATUS_UPDATED,
        `Status changed from ${campaignData.status || 'unknown'} to ${updateData.status}`,
        {
          previousStatus: campaignData.status,
          newStatus: updateData.status
        },
        SOURCES.WEBHOOK,
        userUid
      );
    }
    
    if (updateData.paymentStatus && updateData.paymentStatus !== campaignData.paymentStatus) {
      await addAuditLog(
        campaignId,
        LOG_TYPES.PAYMENT_UPDATED,
        `Payment status changed to ${updateData.paymentStatus}`,
        {
          previousPaymentStatus: campaignData.paymentStatus,
          newPaymentStatus: updateData.paymentStatus,
          amount: campaignData.amount
        },
        SOURCES.WEBHOOK,
        userUid
      );
    }
    
    // ✅ Ensure Firestore listener is set up for this campaign
    // This is important when campaigns are updated via PATCH (e.g., payment status changes)
    ensureCampaignListener(campaignId, source);
    console.log(`🔍 Firestore listener ensured for campaign ${campaignId} (${source})`);
    
    res.json({ 
      message: "Campaign updated successfully", 
      update: updateData, 
      source,
      // Return the updated campaign data for frontend state sync
      campaign: {
        id: campaignId,
        ...campaignDoc.data(),
        ...updateData
      }
    });
  } catch (error) {
    console.error("❌ Error updating campaign:", error);
    res.status(500).json({ error: "Failed to update campaign" });
  }
});

// ✅ Resume paused campaigns when quotas reset (can be called by cron job)
router.post("/resume-paused", async (req, res) => {
  try {
    const userUid = req.user.uid || await getUserUid(req.user.email);
    
    // Get all paused campaigns for this user
    const pausedCampaignsSnapshot = await db
      .collection("campaigns")
      .where("userId", "==", userUid)
      .where("status", "==", "running")
      .where("paused", "==", true)
      .get();

    if (pausedCampaignsSnapshot.empty) {
      return res.json({ message: "No paused campaigns to resume", resumed: 0 });
    }

    // Check if user has available Gmail quota
    const userTokensDoc = await db.collection("userTokens").doc(userUid).get();
    if (!userTokensDoc.exists) {
      return res.json({ message: "No Gmail accounts found", resumed: 0 });
    }

    const userData = userTokensDoc.data();
    const accounts = userData.accounts || [];
    const userEmail = userData.email || "";
    const now = new Date();
    
    // ✅ NEW: Check if any account has available quota using New Daily Quota system
    let hasAvailableQuota = false;
    for (const account of accounts) {
      const dailyEmailsSent = await calculateDailyEmailsSent(account.email, userUid, userEmail);
      
      if (dailyEmailsSent < 40) {
        hasAvailableQuota = true;
        console.log(`✅ Account ${account.email} has available quota: ${dailyEmailsSent}/40 used`);
        break;
      } else {
        console.log(`❌ Account ${account.email} quota exhausted: ${dailyEmailsSent}/40 used`);
      }
    }

    if (!hasAvailableQuota) {
      return res.json({ message: "No Gmail accounts with available quota", resumed: 0 });
    }

    // Resume campaigns
    let resumedCount = 0;
    const batch = db.batch();
    
    pausedCampaignsSnapshot.forEach((doc) => {
      const campaignRef = db.collection("campaigns").doc(doc.id);
      batch.update(campaignRef, { 
        paused: false, 
        resumedAt: new Date(),
        pauseReason: null 
      });
      resumedCount++;
    });

    await batch.commit();

    res.json({ 
      message: `Resumed ${resumedCount} paused campaigns`, 
      resumed: resumedCount 
    });
  } catch (error) {
    console.error("❌ Error resuming paused campaigns:", error);
    res.status(500).json({ error: "Failed to resume paused campaigns" });
  }
});

// ✅ Note: Global cron resume endpoint moved to server.js at /api/cron/resume-campaigns (no auth required)


// ✅ Test campaign endpoint removed for production security

// ✅ Mark campaign as paid (moved from server.js)
router.put("/:campaignId/mark-paid", async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;

    // Try new collection first
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let source = 'campaigns';

    if (campaignDoc.exists) {
      const campaignData = campaignDoc.data();
      if (campaignData.userId !== userUid) {
        return res.status(403).json({ error: "Unauthorized" });
      }
    } else {
      // ✅ CLEAN: No legacy fallbacks
      campaignRef = db.collection("campaigns").doc(campaignId);
      campaignDoc = await campaignRef.get();
      source = 'campaigns';

      if (!campaignDoc.exists) {
        return res.status(404).json({ error: "Campaign not found" });
      }

      const campaignData = campaignDoc.data();
      if (campaignData.userEmail !== userEmail) {
        return res.status(403).json({ error: "Unauthorized" });
      }
    }

    // Update payment status to "paid"
    await campaignRef.update({ 
      paymentStatus: "paid",
      paidAt: new Date()
    });

    res.json({ message: "Payment status updated to Paid", source });
  } catch (error) {
    console.error("❌ Error updating payment status:", error);
    res.status(500).json({ error: "Failed to update payment status" });
  }
});

// ✅ Get recent audit logs for a campaign
router.get("/:campaignId/logs", async (req, res) => {
  try {
    const { campaignId } = req.params;
    const { limit = 5 } = req.query;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;

    // Verify user owns this campaign (same logic as other endpoints)
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let authorized = false;

    if (campaignDoc.exists) {
      const campaignData = campaignDoc.data();
      authorized = campaignData.userId === userUid;
    } else {
      // ✅ CLEAN: No legacy checks
      campaignRef = db.collection("campaigns").doc(campaignId);
      campaignDoc = await campaignRef.get();
      if (campaignDoc.exists) {
        const campaignData = campaignDoc.data();
        authorized = campaignData.userEmail === userEmail;
      }
    }

    if (!authorized) {
      return res.status(403).json({ error: "Unauthorized access to campaign logs" });
    }

    const logs = await getRecentLogs(campaignId, parseInt(limit));
    
    res.json({
      campaignId,
      logs,
      total: logs.length,
      message: `Retrieved ${logs.length} recent log entries`
    });
  } catch (error) {
    console.error("❌ Error fetching campaign logs:", error);
    res.status(500).json({ error: "Failed to fetch campaign logs" });
  }
});

// ✅ Retry webhook for failed campaigns
router.post("/retry-webhook/:campaignId", async (req, res) => {
  try {
    const { campaignId } = req.params;
    const { forceRetry = false } = req.body;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;

    console.log(`🔄 Webhook retry requested for campaign ${campaignId} by user ${userEmail}`);

    // Verify user owns this campaign and get campaign data
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let source = 'campaigns';
    let campaignData;

    if (campaignDoc.exists) {
      campaignData = campaignDoc.data();
      if (campaignData.userId !== userUid) {
        return res.status(403).json({ error: "Unauthorized access to campaign" });
      }
    } else {
      // ✅ CLEAN: No legacy checks
      campaignRef = db.collection("campaigns").doc(campaignId);
      campaignDoc = await campaignRef.get();
      source = 'campaigns';
      
      if (!campaignDoc.exists) {
        return res.status(404).json({ error: "Campaign not found" });
      }

      campaignData = campaignDoc.data();
      if (campaignData.userEmail !== userEmail) {
        return res.status(403).json({ error: "Unauthorized access to campaign" });
      }
    }

    // Check if recipients already exist
    if (Array.isArray(campaignData.recipients) && campaignData.recipients.length > 0) {
      console.log(`✅ Campaign ${campaignId} already has ${campaignData.recipients.length} recipients. No retry needed.`);
      return res.status(200).json({ 
        message: "Recipients already exist. No retry needed.",
        currentRecipientCount: campaignData.recipients.length,
        webhookStatus: campaignData.webhookStatus
      });
    }

    // Log retry attempt
    await addAuditLog(
      campaignId,
      LOG_TYPES.WEBHOOK_TRIGGERED,
      `Manual webhook retry initiated by user`,
      {
        previousWebhookStatus: campaignData.webhookStatus,
        previousRecipientCount: Array.isArray(campaignData.recipients) ? campaignData.recipients.length : 0,
        searchTerm: campaignData.searchTerm,
        contactTier: campaignData.contactTier,
        forceRetry
      },
      SOURCES.FRONTEND,
      userUid
    );

    // Update campaign status to indicate retry in progress
    await campaignRef.update({
      webhookStatus: "retrying",
      webhookFailureReason: null,
      lastWebhookAttempt: new Date(),
      retryCount: (campaignData.retryCount || 0) + 1
    });

    // Trigger Make.com webhook if configured
    if (process.env.MAKE_WEBHOOK_URL) {
      try {
        console.log("🔗 Triggering Make.com webhook retry...");
        const webhookPayload = {
          campaignId: campaignId,
          campaignName: campaignData.name,
          userId: userUid,
          searchTerm: campaignData.searchTerm,
          contactTier: campaignData.contactTier,
          amount: campaignData.amount,
          isRetry: true,
          retryCount: (campaignData.retryCount || 0) + 1,
          timestamp: new Date().toISOString(),
        };

        const webhookResponse = await axios.post(process.env.MAKE_WEBHOOK_URL, webhookPayload, {
          headers: { "Content-Type": "application/json" },
          timeout: 30000 // 30 second timeout
        });

        console.log("✅ Webhook retry response:", webhookResponse.status, webhookResponse.data);

        // Log successful webhook trigger
        await addAuditLog(
          campaignId,
          LOG_TYPES.WEBHOOK_TRIGGERED,
          `Webhook retry successfully triggered - Make.com processing`,
          {
            webhookResponseStatus: webhookResponse.status,
            retryCount: (campaignData.retryCount || 0) + 1,
            searchTerm: campaignData.searchTerm
          },
          SOURCES.MAKE_COM,
          userUid
        );

        res.json({
          success: true,
          message: "Webhook retry triggered successfully",
          campaignId,
          webhookStatus: "retrying",
          retryCount: (campaignData.retryCount || 0) + 1,
          expectedProcessingTime: "2-5 minutes",
          nextStep: "Make.com will process the search and send recipients via webhook"
        });

      } catch (webhookError) {
        console.error("❌ Webhook retry failed:", webhookError.message);

        // Log webhook failure
        await addAuditLog(
          campaignId,
          LOG_TYPES.ERROR,
          `Webhook retry failed: ${webhookError.message}`,
          {
            error: webhookError.message,
            retryCount: (campaignData.retryCount || 0) + 1,
            webhookUrl: process.env.MAKE_WEBHOOK_URL ? "configured" : "not_configured"
          },
          SOURCES.MAKE_COM,
          userUid
        );

        // Update campaign status to failed
        await campaignRef.update({
          webhookStatus: "failed",
          webhookFailureReason: `Webhook retry failed: ${webhookError.message}`,
          lastWebhookAttempt: new Date()
        });

        return res.status(500).json({
          error: "Failed to trigger webhook retry",
          details: webhookError.message,
          campaignId,
          retryCount: (campaignData.retryCount || 0) + 1
        });
      }
    } else {
      // No webhook configured - log error
      await addAuditLog(
        campaignId,
        LOG_TYPES.ERROR,
        `Webhook retry failed: MAKE_WEBHOOK_URL not configured`,
        {
          retryCount: (campaignData.retryCount || 0) + 1,
          configurationIssue: "MAKE_WEBHOOK_URL environment variable not set"
        },
        SOURCES.SYSTEM,
        userUid
      );

      await campaignRef.update({
        webhookStatus: "failed",
        webhookFailureReason: "MAKE_WEBHOOK_URL not configured",
        lastWebhookAttempt: new Date()
      });

      return res.status(500).json({
        error: "Webhook retry failed: Make.com webhook URL not configured",
        campaignId,
        retryCount: (campaignData.retryCount || 0) + 1,
        solution: "Contact administrator to configure MAKE_WEBHOOK_URL environment variable"
      });
    }

  } catch (error) {
    console.error("❌ Error in webhook retry:", error);

    // Try to log the error if we have the campaignId
    if (req.params.campaignId) {
      try {
        await addAuditLog(
          req.params.campaignId,
          LOG_TYPES.ERROR,
          `Webhook retry system error: ${error.message}`,
          {
            error: error.message,
            stack: error.stack?.substring(0, 500)
          },
          SOURCES.SYSTEM,
          null
        );
      } catch (logError) {
        console.error("❌ Failed to log retry error:", logError);
      }
    }

    res.status(500).json({ 
      error: "Failed to process webhook retry",
      details: error.message,
      campaignId: req.params.campaignId
    });
  }
});

// ✅ Get campaign send log for frontend display
router.get("/:campaignId/send-log", async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;

    console.log(`📊 SEND_LOG: Fetching send log for campaign ${campaignId}`);

    // Verify user owns this campaign (same logic as other endpoints)
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let authorized = false;
    let source = 'campaigns';

    if (campaignDoc.exists) {
      const campaignData = campaignDoc.data();
      authorized = campaignData.userId === userUid;
    } else {
      // ✅ CLEAN: No legacy checks
      campaignRef = db.collection("campaigns").doc(campaignId);
      campaignDoc = await campaignRef.get();
      source = 'campaigns';
      if (campaignDoc.exists) {
        const campaignData = campaignDoc.data();
        authorized = campaignData.userEmail === userEmail;
      }
    }

    if (!authorized) {
      return res.status(403).json({ error: "Unauthorized access to campaign send log" });
    }

    if (!campaignDoc.exists) {
      return res.status(404).json({ error: "Campaign not found" });
    }

    // Get send log from campaign's sendLog subcollection
    const sendLogSnapshot = await campaignRef.collection('sendLog')
      .orderBy('sentAt', 'desc')
      .get();

    const sendLog = [];
    sendLogSnapshot.forEach(doc => {
      const logData = doc.data();
      sendLog.push({
        id: doc.id,
        email: logData.email,
        status: logData.status,
        sentAt: logData.sentAt,
        gmailAccount: logData.gmailAccount,
        subject: logData.subject,
        messageId: logData.messageId,
        threadId: logData.threadId,
        error: logData.error,
        errorType: logData.errorType,
        emailIndex: logData.emailIndex,
        totalEmails: logData.totalEmails
      });
    });

    // Get campaign summary for context
    const campaignData = campaignDoc.data();
    const totalRecipients = Array.isArray(campaignData.recipients) ? campaignData.recipients.length : 0;
    const sentCount = sendLog.filter(log => log.status === 'sent').length;
    const failedCount = sendLog.filter(log => log.status === 'failed').length;
    const pendingCount = totalRecipients - sentCount - failedCount;

    console.log(`📊 SEND_LOG: Retrieved ${sendLog.length} log entries for campaign ${campaignId}`);
    
    res.json({
      campaignId,
      source,
      sendLog,
      summary: {
        totalRecipients,
        sentCount,
        failedCount,
        pendingCount,
        totalLogEntries: sendLog.length
      },
      campaignStatus: {
        status: campaignData.status,
        paused: campaignData.paused,
        pauseReason: campaignData.pauseReason,

      },
      message: `Retrieved ${sendLog.length} send log entries`
    });
  } catch (error) {
    console.error("❌ Error fetching campaign send log:", error);
    res.status(500).json({ error: "Failed to fetch campaign send log" });
  }
});

// ✅ Get all audit logs for a campaign
router.get("/:campaignId/logs/all", async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;

    // Verify user owns this campaign (same logic as other endpoints)
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let authorized = false;

    if (campaignDoc.exists) {
      const campaignData = campaignDoc.data();
      authorized = campaignData.userId === userUid;
    } else {
      // ✅ CLEAN: No legacy checks
      campaignRef = db.collection("campaigns").doc(campaignId);
      campaignDoc = await campaignRef.get();
      if (campaignDoc.exists) {
        const campaignData = campaignDoc.data();
        authorized = campaignData.userEmail === userEmail;
      }
    }

    if (!authorized) {
      return res.status(403).json({ error: "Unauthorized access to campaign logs" });
    }

    const logs = await getAllLogs(campaignId);
    
    res.json({
      campaignId,
      logs,
      total: logs.length,
      message: `Retrieved all ${logs.length} log entries`
    });
  } catch (error) {
    console.error("❌ Error fetching all campaign logs:", error);
    res.status(500).json({ error: "Failed to fetch all campaign logs" });
  }
});

// ✅ Helper function to get user's Gmail accounts with available quota
async function getUserGmailAccountWithQuota(userUid) {
  const userTokensRef = db.collection("userTokens").doc(userUid);
  const userDoc = await userTokensRef.get();
  
  if (!userDoc.exists) {
    throw new Error('User Gmail accounts not found');
  }
  
  const userData = userDoc.data();
  const accounts = userData.accounts || [];
  
  if (accounts.length === 0) {
    throw new Error('No Gmail accounts configured for this user');
  }
  
  const now = new Date();
  
  // Find account with available quota (preferring accounts with most remaining quota)
  let bestAccount = null;
  let maxQuota = 0;
  
  for (const account of accounts) {
    // ✅ DEFENSIVE: Ensure account has required fields
    if (!account || !account.email || typeof account.email !== 'string') {
      console.warn('⚠️ Skipping invalid Gmail account:', account);
      continue;
    }
    
    const remainingQuota = await calculateRemainingQuotaFromSendLog(account.email, userUid);
    
    if (remainingQuota > maxQuota) {
      maxQuota = remainingQuota;
      bestAccount = account;
    }
  }
  
  if (!bestAccount || maxQuota <= 0) {
    throw new Error('All Gmail accounts have reached their daily quota limit');
  }
  
  console.log(`📧 Selected Gmail account ${bestAccount.email} with ${maxQuota} remaining quota`);
  return bestAccount.email;
}

// ✅ INTERNAL: Check and run campaign logic (can be called internally)
async function checkAndRunCampaignInternal(campaignId, options = {}) {
  try {
    const { webhookSecret } = options;

    // Optional webhook secret validation for security
    if (process.env.WEBHOOK_SECRET && webhookSecret !== process.env.WEBHOOK_SECRET) {
      throw new Error("Invalid webhook secret");
    }

    console.log(`🔁 checkAndRunCampaignInternal triggered for campaign ${campaignId}`);
    console.log(`🔍 INTERNAL: Checking if campaign ${campaignId} is ready to run...`);

    // Try new campaigns collection first
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let source = 'campaigns';

    if (!campaignDoc.exists) {
      // ✅ CLEAN: No legacy fallbacks
      campaignRef = db.collection("campaigns").doc(campaignId);
      campaignDoc = await campaignRef.get();
      source = 'campaigns';

      if (!campaignDoc.exists) {
        throw new Error("Campaign not found");
      }
    }

    const campaign = campaignDoc.data();

    // ✅ IDEMPOTENT: First check if campaign is already running or completed to prevent re-execution
    if (campaign.status === CAMPAIGN_STATUS.RUNNING) {
      console.log(`⏸️ INTERNAL: Campaign ${campaignId} is already running - skipping execution`);
      return { 
        success: true,
        message: 'Campaign is already running',
        campaignId,
        currentStatus: campaign.status,
        alreadyRunning: true
      };
    }

    if (campaign.status === CAMPAIGN_STATUS.COMPLETED) {
      console.log(`✅ INTERNAL: Campaign ${campaignId} is already completed - skipping execution`);
      return { 
        success: true,
        message: 'Campaign is already completed',
        campaignId,
        currentStatus: campaign.status,
        alreadyCompleted: true
      };
    }

    // ✅ ATOMIC LOCK: Use Firestore transaction to prevent race conditions
    // This ensures ONLY ONE trigger can acquire the lock, preventing double-sends
    let lockAcquired = false;
    try {
      lockAcquired = await db.runTransaction(async (transaction) => {
        const freshDoc = await transaction.get(campaignRef);
        
        if (!freshDoc.exists) {
          throw new Error('Campaign deleted during lock acquisition');
        }
        
        const freshData = freshDoc.data();
        
        // Check if lock is already held
        if (freshData.isEmailSendingRunning === true) {
          console.log(`⏸️ ATOMIC: Lock already held for campaign ${campaignId}`);
          return false; // Lock acquisition failed
        }
        
        // Check if already running or completed (double-check in transaction)
        if (freshData.status === CAMPAIGN_STATUS.RUNNING || 
            freshData.status === CAMPAIGN_STATUS.COMPLETED) {
          console.log(`⏸️ ATOMIC: Campaign ${campaignId} already ${freshData.status}`);
          return false; // Lock acquisition failed
        }
        
        // Atomically acquire lock AND set status to running
        transaction.update(campaignRef, {
          isEmailSendingRunning: true,
          emailSendingStartedAt: new Date(),
          status: CAMPAIGN_STATUS.RUNNING,
          startedAt: new Date(),
          updatedAt: new Date()
        });
        
        console.log(`✅ ATOMIC: Lock acquired for campaign ${campaignId}`);
        return true; // Lock acquisition successful
      });
    } catch (lockError) {
      console.error(`❌ ATOMIC: Lock acquisition error for campaign ${campaignId}:`, lockError.message);
      return {
        success: false,
        message: `Lock acquisition failed: ${lockError.message}`,
        campaignId,
        error: lockError.message
      };
    }
    
    if (!lockAcquired) {
      console.log(`⏸️ ATOMIC: Skipping duplicate trigger for ${campaignId} - lock not acquired`);
      return { 
        success: true, 
        message: 'Lock already held by another trigger',
        campaignId,
        alreadySending: true,
        lockAcquisitionFailed: true
      };
    }
    
    console.log(`🔒 ATOMIC: Lock successfully acquired, campaign ${campaignId} now protected`);
    
    // Refresh campaign data after lock acquisition
    const freshCampaignDoc = await campaignRef.get();
    const freshCampaign = freshCampaignDoc.data();

    // ✅ SPECIFICATION: Log all field states for debugging using correct field names (using fresh data)
    console.log(`🧠 Campaign ${campaignId} field validation:`, {
      status: freshCampaign.status,
      paymentStatus: freshCampaign.paymentStatus,
      paused: freshCampaign.paused || false,
      pauseType: freshCampaign.pauseType || null,
      recipientsCount: Array.isArray(freshCampaign.recipients) ? freshCampaign.recipients.length : 'NOT_ARRAY',
      hasGmailAccount: !!freshCampaign.gmailAccount && freshCampaign.gmailAccount !== '',
      gmailAccount: freshCampaign.gmailAccount,
      hasEmailSubject: !!(freshCampaign.emailSubject || freshCampaign.name),
      hasEmailBody: !!(freshCampaign.emailBody || freshCampaign.emailContent),
      emailSubject: (freshCampaign.emailSubject || freshCampaign.name) ? '[PRESENT]' : '[MISSING]',
      emailBody: (freshCampaign.emailBody || freshCampaign.emailContent) ? '[PRESENT]' : '[MISSING]',
      userId: freshCampaign.userId ? '[PRESENT]' : '[MISSING]'
    });

    // ✅ SPECIFICATION: Get Gmail account data for validation
    let gmailAccountData = null;
    let hasValidTokens = false;
    let hasQuota = false;
    
    try {
      const userUid = freshCampaign.userId || await getUserUid(freshCampaign.userEmail);
      const userDoc = await db.collection('userTokens').doc(userUid).get();
      
      if (userDoc.exists) {
        const accounts = userDoc.data().accounts || [];
        gmailAccountData = accounts.find(acc => acc.email === freshCampaign.gmailAccount);
        
        if (gmailAccountData) {
          hasValidTokens = !!(gmailAccountData.accessToken && gmailAccountData.refreshToken);
          
          // Check quota using sendLog
          const remainingQuota = await calculateRemainingQuotaFromSendLog(gmailAccountData.email, userUid);
          hasQuota = remainingQuota > 0;
        }
      }
    } catch (tokenError) {
      console.error(`❌ Error checking Gmail tokens:`, tokenError.message);
    }

    // ✅ SPECIFICATION: Check ALL conditions exactly as specified (using fresh data after lock)
    // Note: status is already "running" because we set it in the atomic transaction
    if (
      freshCampaign.status === CAMPAIGN_STATUS.RUNNING && // Changed from PENDING to RUNNING
      freshCampaign.paymentStatus === PAYMENT_STATUS.PAID &&
      !freshCampaign.paused && // ✅ FIX: Don't start campaigns that are paused (e.g., quota full)
      Array.isArray(freshCampaign.recipients) &&
      freshCampaign.recipients.length > 0 &&
      typeof freshCampaign.gmailAccount === 'string' &&
      freshCampaign.gmailAccount !== '' &&
      ((typeof freshCampaign.emailSubject === 'string' && freshCampaign.emailSubject !== '') ||
       (typeof freshCampaign.name === 'string' && freshCampaign.name !== '')) &&
      ((typeof freshCampaign.emailBody === 'string' && freshCampaign.emailBody !== '') ||
       (typeof freshCampaign.emailContent === 'string' && freshCampaign.emailContent !== '')) &&
      typeof freshCampaign.userId === 'string' &&
      freshCampaign.userId !== '' &&
      hasValidTokens &&
      hasQuota
    ) {
      console.log(`✅ INTERNAL: Campaign ${campaignId} meets ALL specification conditions. Starting execution...`);

      // Start the campaign using existing logic
      // Note: Status is already set to "running" by the atomic lock transaction above
      try {
        const runResult = await runCampaignWithRecipients(
          campaignId,
          freshCampaign.recipients // Use fresh data
        );
        
        // Campaign auto-run successful

        // Add audit log
        await addAuditLog(
          campaignId,
          LOG_TYPES.RUN_STARTED,
          `Campaign auto-started after recipients received (internal trigger)`,
          {
            gmailAccount: freshCampaign.gmailAccount, // ✅ FIX: Use freshCampaign.gmailAccount
            recipientCount: freshCampaign.recipients.length, // ✅ FIX: Use freshCampaign
            triggerSource: 'internal_check_and_run',
            selectedGmailAccount: freshCampaign.gmailAccount, // ✅ FIX: Use freshCampaign.gmailAccount
            runResult: runResult.message
          },
          SOURCES.SYSTEM,
          freshCampaign.userId // ✅ FIX: Use freshCampaign.userId
        );

        console.log(`✅ INTERNAL: Campaign ${campaignId} started successfully`);
        return { 
          success: true,
          message: 'Campaign started successfully',
          campaignId,
          recipientCount: freshCampaign.recipients.length, // ✅ FIX: Use freshCampaign
          status: 'running',
          runResult
        };
      } catch (runError) {
        console.error(`❌ INTERNAL: Auto-run failed for campaign ${campaignId}:`, runError.message);
        
        // Log auto-run failure
        console.error(`❌ Auto-run failed for campaign ${campaignId}:`, runError.message);
        
        throw runError; // Re-throw to maintain existing error handling
      }
    } else {
      // Log why campaign cannot run using specification field names
      const reasons = [];
      if (campaign.status !== 'pending') reasons.push(`status is ${campaign.status}, expected 'pending'`);
      if (campaign.paymentStatus !== 'paid') reasons.push(`paymentStatus is ${campaign.paymentStatus}, expected 'paid'`);
      if (!campaign.recipients || campaign.recipients.length === 0) reasons.push('no recipients available');
      if (!campaign.gmailAccount || campaign.gmailAccount === '') reasons.push('no Gmail account selected');
      if ((!campaign.emailSubject || campaign.emailSubject === '') && 
          (!campaign.name || campaign.name === '')) reasons.push('no email subject');
      if ((!campaign.emailBody || campaign.emailBody === '') && 
          (!campaign.emailContent || campaign.emailContent === '')) reasons.push('no email content');
      if (!campaign.userId || campaign.userId === '') reasons.push('no user ID');
      if (!hasValidTokens) reasons.push('Gmail tokens missing or invalid');
      if (!hasQuota) reasons.push('Gmail quota exhausted');

      console.log(`🚫 Missing field: ${reasons.join(', ')}`);
      console.log(`⏸️ INTERNAL: Campaign ${campaignId} not ready to run: ${reasons.join(', ')}`);

      return { 
        success: false,
        message: 'Campaign conditions not met to run',
        campaignId,
        reasons,
        currentStatus: campaign.status,
        currentPaymentStatus: campaign.paymentStatus,
        recipientCount: campaign.recipients ? campaign.recipients.length : 0,
        hasGmailAccount: !!campaign.gmailAccount,
        hasEmailSubject: !!(campaign.emailSubject || campaign.name),
        hasEmailBody: !!(campaign.emailBody || campaign.emailContent),
        hasUserId: !!campaign.userId,
        hasValidTokens,
        hasQuota
      };
    }
  } catch (error) {
    console.error('❌ INTERNAL: Error in check-and-run:', error);
    throw error;
  }
}

// ✅ NEW: Check and run endpoint for Make.com to trigger after updating recipients
// This endpoint can also be called manually for testing
router.post('/check-and-run/:campaignId', async (req, res) => {
  try {
    const { campaignId } = req.params;
    const { webhookSecret } = req.body;

    console.log(`🔍 HTTP: Check-and-run endpoint called for campaign ${campaignId}`);

    // Call the internal function
    const result = await checkAndRunCampaignInternal(campaignId, { webhookSecret });
    
    // Return appropriate HTTP status based on result
    if (result.success) {
      return res.status(200).json(result);
    } else {
      return res.status(200).json(result); // Still return 200 for business logic failures
    }
  } catch (error) {
    console.error('❌ HTTP: Error in check-and-run endpoint:', error);
    
    if (error.message === "Invalid webhook secret") {
      return res.status(401).json({ error: "Invalid webhook secret" });
    }
    
    if (error.message === "Campaign not found") {
      return res.status(404).json({ error: "Campaign not found" });
    }
    
    res.status(500).json({ 
      error: 'Server error checking campaign',
      details: error.message
    });
  }
});

// ✅ TEST: Comprehensive lifecycle test endpoint (remove in production)
router.post('/test/lifecycle/:campaignId', async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    
    console.log(`🧪 LIFECYCLE TEST: Testing complete automation for campaign ${campaignId}`);
    
    // Step 1: Get campaign details
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    
    if (!campaignDoc.exists) {
      campaignRef = db.collection("campaigns").doc(campaignId);
      campaignDoc = await campaignRef.get();
      
      if (!campaignDoc.exists) {
        return res.status(404).json({ error: "Campaign not found" });
      }
    }
    
    const campaign = campaignDoc.data();
    const testResults = {
      campaignId,
      initialStatus: campaign.status,
      initialPaymentStatus: campaign.paymentStatus,
      initialRecipients: campaign.recipients?.length || 0,
      tests: []
    };
    
    // Test 1: Check Gmail account selection
    try {
      const gmailAccount = await getUserGmailAccountWithQuota(userUid);
      testResults.tests.push({
        test: "Gmail Account Selection",
        status: "PASS",
        result: `Selected account: ${gmailAccount}`,
        details: { selectedAccount: gmailAccount }
      });
    } catch (error) {
      testResults.tests.push({
        test: "Gmail Account Selection",
        status: "FAIL",
        result: error.message,
        details: { error: error.message }
      });
    }
    
    // Test 2: Check quota system
    try {
      const userTokensRef = db.collection("userTokens").doc(userUid);
      const userDoc = await userTokensRef.get();
      const userData = userDoc.data();
      const accounts = userData.accounts || [];
      
      const quotaInfo = await Promise.all(accounts.map(async acc => {
        const remainingQuota = await calculateRemainingQuotaFromSendLog(acc.email, userUid);
        const quotaUsed = 40 - remainingQuota;
        return {
          email: acc.email,
          quotaUsedToday: quotaUsed,
          remainingQuota,
          resetAt: 'Daily reset at UTC midnight'
        };
      }));
      
      testResults.tests.push({
        test: "Quota System Check",
        status: "PASS",
        result: `${accounts.length} Gmail accounts found`,
        details: { accounts: quotaInfo }
      });
    } catch (error) {
      testResults.tests.push({
        test: "Quota System Check",
        status: "FAIL",
        result: error.message,
        details: { error: error.message }
      });
    }
    
    // Test 3: Check campaign conditions
    const conditionsTest = {
      test: "Campaign Conditions Check",
      status: "PASS",
      result: "All conditions checked",
      details: {
        statusCheck: campaign.status === 'pending' ? 'PASS' : `FAIL: status is ${campaign.status}, expected 'pending'`,
        paymentCheck: campaign.paymentStatus === 'paid' ? 'PASS' : `FAIL: paymentStatus is ${campaign.paymentStatus}, expected 'paid'`,
        recipientsCheck: (campaign.recipients && campaign.recipients.length > 0) ? 'PASS' : `FAIL: ${campaign.recipients?.length || 0} recipients`,
        readyToRun: (
          campaign.status === 'pending' &&
          campaign.paymentStatus === 'paid' &&
          campaign.recipients &&
          campaign.recipients.length > 0
        ) ? 'YES' : 'NO'
      }
    };
    
    if (conditionsTest.details.readyToRun === 'NO') {
      conditionsTest.status = "FAIL";
      conditionsTest.result = "Campaign not ready to run";
    }
    
    testResults.tests.push(conditionsTest);
    
    // Test 4: Test check-and-run endpoint (if campaign is ready)
    if (conditionsTest.details.readyToRun === 'YES') {
      try {
        const checkRunUrl = `http://localhost:${process.env.PORT || 5000}/api/email-campaigns/check-and-run/${campaignId}`;
        const response = await axios.post(checkRunUrl, {
          webhookSecret: process.env.WEBHOOK_SECRET
        }, {
          headers: { 'Content-Type': 'application/json' },
          timeout: 30000
        });
        
        testResults.tests.push({
          test: "Check-and-Run Endpoint",
          status: "PASS",
          result: response.data.message,
          details: response.data
        });
      } catch (error) {
        testResults.tests.push({
          test: "Check-and-Run Endpoint",
          status: "FAIL",
          result: error.message,
          details: { error: error.message }
        });
      }
    } else {
      testResults.tests.push({
        test: "Check-and-Run Endpoint",
        status: "SKIP",
        result: "Campaign not ready for execution",
        details: { reason: "Prerequisites not met" }
      });
    }
    
    // Summary
    const passCount = testResults.tests.filter(t => t.status === 'PASS').length;
    const failCount = testResults.tests.filter(t => t.status === 'FAIL').length;
    const skipCount = testResults.tests.filter(t => t.status === 'SKIP').length;
    
    testResults.summary = {
      total: testResults.tests.length,
      passed: passCount,
      failed: failCount,
      skipped: skipCount,
      overallStatus: failCount > 0 ? 'FAILED' : (passCount > 0 ? 'PASSED' : 'INCOMPLETE')
    };
    
    console.log(`🧪 LIFECYCLE TEST COMPLETE:`, testResults.summary);
    
    res.json({
      message: `Lifecycle test completed: ${testResults.summary.overallStatus}`,
      ...testResults
    });
    
  } catch (error) {
    console.error(`❌ Lifecycle test failed:`, error.message);
    res.status(500).json({ 
      error: 'Lifecycle test failed',
      details: error.message,
      campaignId: req.params.campaignId
    });
  }
});

// ✅ DIAGNOSTIC: Comprehensive campaign debugging endpoint
router.get('/debug/campaign-state/:campaignId', async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;
    
    console.log(`🔍 DEBUG: Comprehensive campaign state check for ${campaignId}`);
    
    const debugInfo = {
      campaignId,
      timestamp: new Date().toISOString(),
      userUid,
      userEmail,
      checks: []
    };

    // Check 1: Campaign Existence
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let source = 'campaigns';
    let campaign = null;

    if (campaignDoc.exists) {
      campaign = campaignDoc.data();
      debugInfo.checks.push({
        check: "Campaign Existence",
        status: "FOUND",
        source: "campaigns",
        result: "Campaign found in new collection"
      });
    } else {
      // ✅ CLEAN: No legacy checks
      campaignRef = db.collection("campaigns").doc(campaignId);
      campaignDoc = await campaignRef.get();
      source = 'campaigns';
      
      if (campaignDoc.exists) {
        campaign = campaignDoc.data();
        debugInfo.checks.push({
          check: "Campaign Existence",
          status: "FOUND",
          source: "campaigns",
          result: "Campaign found in legacy collection"
        });
      } else {
        debugInfo.checks.push({
          check: "Campaign Existence",
          status: "NOT_FOUND",
          result: "Campaign not found in either collection"
        });
        return res.status(404).json(debugInfo);
      }
    }

    // Check 2: Ownership
    const isOwner = source === 'campaigns' 
      ? campaign.userId === userUid 
      : campaign.userEmail === userEmail;
    
    debugInfo.checks.push({
      check: "Ownership",
      status: isOwner ? "AUTHORIZED" : "UNAUTHORIZED",
      result: isOwner ? "User owns this campaign" : "User does not own this campaign",
      expectedUserId: userUid,
      campaignUserId: campaign.userId,
      expectedUserEmail: userEmail,
      campaignUserEmail: campaign.userEmail
    });

    if (!isOwner) {
      return res.status(403).json(debugInfo);
    }

    // Check 3: Campaign Status Analysis
    debugInfo.checks.push({
      check: "Campaign Status",
      status: "INFO",
      result: `Status: ${campaign.status}, Payment: ${campaign.paymentStatus}`,
      details: {
        status: campaign.status,
        paymentStatus: campaign.paymentStatus,
        createdAt: campaign.createdAt,
        paidAt: campaign.paidAt,
        sentAt: campaign.sentAt,

      }
    });

    // Check 4: Recipients Analysis
    const recipients = Array.isArray(campaign.recipients) ? campaign.recipients : [];
    const sentRecipients = Array.isArray(campaign.sentRecipients) ? campaign.sentRecipients : [];
    const pendingRecipients = Array.isArray(campaign.pendingRecipients) ? campaign.pendingRecipients : [];

    debugInfo.checks.push({
      check: "Recipients Analysis",
      status: recipients.length > 0 ? "HAS_RECIPIENTS" : "NO_RECIPIENTS",
      result: `${recipients.length} total, ${sentRecipients.length} sent, ${pendingRecipients.length} pending`,
      details: {
        totalRecipients: recipients.length,
        sentRecipients: sentRecipients.length,
        pendingRecipients: pendingRecipients.length,
        recipientsUpdatedAt: campaign.recipientsUpdatedAt,
        webhookStatus: campaign.webhookStatus,
        webhookFailureReason: campaign.webhookFailureReason
      }
    });

    // Check 5: Gmail Account Analysis
    debugInfo.checks.push({
      check: "Gmail Account",
      status: campaign.gmailAccount ? "CONFIGURED" : "NOT_CONFIGURED",
      result: campaign.gmailAccount ? `Gmail: ${campaign.gmailAccount}` : "No Gmail account selected",
      gmailAccount: campaign.gmailAccount
    });

    // Check 6: Auto-Run Readiness
    const autoRunReady = 
      campaign.status === 'pending' &&
      campaign.paymentStatus === 'paid' &&
      recipients.length > 0 &&
      campaign.gmailAccount &&
      (campaign.emailSubject || campaign.name) &&
      (campaign.emailBody || campaign.emailContent);

    debugInfo.checks.push({
      check: "Auto-Run Readiness",
      status: autoRunReady ? "READY" : "NOT_READY",
      result: autoRunReady ? "All conditions met for auto-run" : "Missing conditions for auto-run",
      conditions: {
        statusPending: campaign.status === 'pending',
        paymentPaid: campaign.paymentStatus === 'paid',
        hasRecipients: recipients.length > 0,
        hasGmailAccount: !!campaign.gmailAccount,
        hasSubject: !!(campaign.emailSubject || campaign.name),
        hasContent: !!(campaign.emailBody || campaign.emailContent)
      }
    });

    // Check 7: Gmail Quota (if Gmail account configured)
    if (campaign.gmailAccount) {
      try {
        const dailyEmailsSent = await calculateDailyEmailsSent(campaign.gmailAccount, userUid, userEmail);
        const remainingQuota = Math.max(0, 40 - dailyEmailsSent);
        debugInfo.checks.push({
          check: "New Daily Quota",
          status: remainingQuota > 0 ? "AVAILABLE" : "EXHAUSTED",
          result: `${dailyEmailsSent}/40 emails sent today, ${remainingQuota} remaining`,
          dailyEmailsSent,
          remainingQuota
        });
      } catch (quotaError) {
        debugInfo.checks.push({
          check: "Gmail Quota",
          status: "ERROR",
          result: quotaError.message,
          error: quotaError.message
        });
      }
    }

    // Check 8: Recent Audit Logs
    try {
      const logs = await getRecentLogs(campaignId, 5);
      debugInfo.checks.push({
        check: "Recent Audit Logs",
        status: "INFO",
        result: `${logs.length} recent log entries`,
        logs: logs.map(log => ({
          type: log.type,
          message: log.message,
          source: log.source,
          timestamp: log.timestamp
        }))
      });
    } catch (logError) {
      debugInfo.checks.push({
        check: "Recent Audit Logs",
        status: "ERROR",
        result: logError.message,
        error: logError.message
      });
    }

    // Summary
    const errorCount = debugInfo.checks.filter(c => c.status === 'ERROR' || c.status === 'NOT_FOUND' || c.status === 'UNAUTHORIZED').length;
    const warningCount = debugInfo.checks.filter(c => c.status === 'NOT_READY' || c.status === 'NO_RECIPIENTS' || c.status === 'NOT_CONFIGURED').length;

    debugInfo.summary = {
      overallStatus: errorCount > 0 ? 'ERROR' : (warningCount > 0 ? 'WARNING' : 'OK'),
      errorCount,
      warningCount,
      autoRunReady,
      recommendations: []
    };

    // Add recommendations
    if (campaign.status !== 'pending') {
      debugInfo.summary.recommendations.push(`Campaign status is '${campaign.status}' but should be 'pending' for auto-run`);
    }
    if (campaign.paymentStatus !== 'paid') {
      debugInfo.summary.recommendations.push(`Payment status is '${campaign.paymentStatus}' but should be 'paid' for auto-run`);
    }
    if (recipients.length === 0) {
      debugInfo.summary.recommendations.push("Add recipients to enable auto-run");
    }
    if (!campaign.gmailAccount) {
      debugInfo.summary.recommendations.push("Configure Gmail account for sending");
    }


    res.json(debugInfo);
    
  } catch (error) {
    console.error(`❌ Debug endpoint error:`, error.message);
    res.status(500).json({ 
      error: 'Debug check failed',
      details: error.message,
      campaignId: req.params.campaignId
    });
  }
});

// ✅ PRODUCTION: Test endpoint to validate campaign readiness
router.post('/test-run/:campaignId', async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;
    
    console.log(`🧪 PRODUCTION TEST: Validating campaign ${campaignId} readiness`);
    
    // Fetch campaign
    let campaignRef = db.collection('campaigns').doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let source = 'campaigns';

    if (!campaignDoc.exists) {
      // ✅ CLEAN: No legacy fallbacks
              campaignRef = db.collection('campaigns').doc(campaignId);
      campaignDoc = await campaignRef.get();
      source = 'campaigns';

      if (!campaignDoc.exists) {
        return res.status(404).json({ error: 'Campaign not found' });
      }
    }

    const campaign = campaignDoc.data();
    const validationResults = {
      campaignId,
      source,
      ready: false,
      conditions: {},
      errors: [],
      recommendations: []
    };

    // Check all production conditions
    validationResults.conditions.status = {
      current: campaign.status,
      required: "pending",
      valid: campaign.status === "pending"
    };

    validationResults.conditions.paymentStatus = {
      current: campaign.paymentStatus,
      required: "paid",
      valid: campaign.paymentStatus === "paid"
    };

    validationResults.conditions.recipients = {
      current: Array.isArray(campaign.recipients) ? campaign.recipients.length : 0,
      required: "> 0",
      valid: Array.isArray(campaign.recipients) && campaign.recipients.length > 0
    };

    validationResults.conditions.gmailAccount = {
      current: campaign.gmailAccount || "none",
      required: "valid Gmail account",
      valid: !!campaign.gmailAccount && campaign.gmailAccount !== ""
    };

    validationResults.conditions.emailSubject = {
      current: (campaign.emailSubject || campaign.name) ? "present" : "missing",
      required: "email subject",
      valid: !!(campaign.emailSubject || campaign.name)
    };

    validationResults.conditions.emailBody = {
      current: (campaign.emailBody || campaign.emailContent) ? "present" : "missing",
      required: "email body",
      valid: !!(campaign.emailBody || campaign.emailContent)
    };

    // ✅ NEW: Check New Daily Quota if Gmail account is provided
    if (campaign.gmailAccount && campaign.userId) {
      try {
        const dailyEmailsSent = await calculateDailyEmailsSent(campaign.gmailAccount, campaign.userId, userEmail);
        const hasQuota = dailyEmailsSent < 40;
        validationResults.conditions.gmailQuota = {
          current: hasQuota ? "available" : "exhausted",
          required: "< 40 emails sent today",
          valid: hasQuota,
          dailyEmailsSent,
          remaining: Math.max(0, 40 - dailyEmailsSent)
        };
      } catch (quotaError) {
        validationResults.conditions.gmailQuota = {
          current: "exhausted",
          required: "> 0",
          valid: false
        };
        validationResults.errors.push(`Gmail quota exhausted: ${quotaError.message}`);
      }
    }

    // Determine if ready to run
    const allValid = Object.values(validationResults.conditions).every(condition => condition.valid);
    validationResults.ready = allValid;

    // Generate recommendations
    if (!validationResults.conditions.status.valid) {
      validationResults.recommendations.push("Campaign status must be 'pending'");
    }
    if (!validationResults.conditions.paymentStatus.valid) {
      validationResults.recommendations.push("Payment must be completed first");
    }
    if (!validationResults.conditions.recipients.valid) {
      validationResults.recommendations.push("Add recipients to the campaign");
    }
    if (!validationResults.conditions.gmailAccount.valid) {
      validationResults.recommendations.push("Configure a Gmail account");
    }
    if (!validationResults.conditions.emailSubject.valid) {
      validationResults.recommendations.push("Add email subject");
    }
    if (!validationResults.conditions.emailBody.valid) {
      validationResults.recommendations.push("Add email content (body)");
    }

    if (validationResults.ready) {
      res.json({
        message: "Campaign is ready to run",
        ...validationResults
      });
    } else {
      res.status(400).json({
        message: "Campaign is not ready to run",
        ...validationResults
      });
    }
    
  } catch (error) {
    console.error(`❌ Test validation failed:`, error.message);
    res.status(500).json({ 
      error: 'Test validation failed',
      details: error.message,
      campaignId: req.params.campaignId
    });
  }
});

// ✅ SPECIFICATION: Optional validation endpoint
router.post('/validate/:campaignId', async (req, res) => {
  try {
    const { campaignId } = req.params;
    
    console.log(`🔍 VALIDATION: Checking campaign ${campaignId} readiness`);
    
    // Fetch campaign
    let campaignRef = db.collection('campaigns').doc(campaignId);
    let campaignDoc = await campaignRef.get();

    if (!campaignDoc.exists) {
      // ✅ CLEAN: No legacy fallbacks
              campaignRef = db.collection('campaigns').doc(campaignId);
      campaignDoc = await campaignRef.get();

      if (!campaignDoc.exists) {
        return res.status(404).json({ 
          ready: false,
          errors: ["Campaign not found"] 
        });
      }
    }

    const campaign = campaignDoc.data();
    const errors = [];

    // Check all conditions per specification
    if (campaign.status !== 'pending') {
      errors.push(`Status is ${campaign.status}, expected 'pending'`);
    }
    
    if (campaign.paymentStatus !== 'paid') {
      errors.push(`Payment status is ${campaign.paymentStatus}, expected 'paid'`);
    }
    
    if (!Array.isArray(campaign.recipients) || campaign.recipients.length === 0) {
      errors.push("Missing recipients");
    }
    
    if (!campaign.gmailAccount || campaign.gmailAccount === '') {
      errors.push("No Gmail account selected");
    }
    
    if ((!campaign.emailSubject || campaign.emailSubject === '') && 
        (!campaign.name || campaign.name === '')) {
      errors.push("No email subject");
    }
    
    if ((!campaign.emailBody || campaign.emailBody === '') && 
        (!campaign.emailContent || campaign.emailContent === '')) {
      errors.push("No email body");
    }
    
    if (!campaign.userId || campaign.userId === '') {
      errors.push("No user ID");
    }

    // Check if already running or completed
    if (campaign.status === 'running') {
      errors.push("Already running");
    }
    
    if (campaign.status === 'completed') {
      errors.push("Already completed");
    }

    // Check Gmail quota if Gmail account exists
    if (campaign.gmailAccount && campaign.userId) {
      try {
        const userDoc = await db.collection('userTokens').doc(campaign.userId).get();
        if (userDoc.exists) {
          const accounts = userDoc.data().accounts || [];
          const gmailAccount = accounts.find(acc => acc.email === campaign.gmailAccount);
          
          if (gmailAccount) {
            const remainingQuota = await calculateRemainingQuotaFromSendLog(gmailAccount.email, campaign.userId);
            
            if (remainingQuota <= 0) {
              errors.push("quotaRemaining is 0");
            }
          } else {
            errors.push("Gmail account not found in user tokens");
          }
        } else {
          errors.push("User tokens not found");
        }
      } catch (quotaError) {
        errors.push(`Quota check failed: ${quotaError.message}`);
      }
    }

    const ready = errors.length === 0;

    res.json({
      ready,
      errors: ready ? [] : errors,
      campaignId,
      status: campaign.status,
      paymentStatus: campaign.paymentStatus,
      recipientCount: Array.isArray(campaign.recipients) ? campaign.recipients.length : 0
    });
    
  } catch (error) {
    console.error(`❌ Validation failed:`, error.message);
    res.status(500).json({ 
      ready: false,
      errors: [`Validation failed: ${error.message}`]
    });
  }
});


// ✅ TEST ENDPOINT: Validate email sending logic
router.post('/test-email-send/:campaignId', async (req, res) => {
  try {
    const { campaignId } = req.params;
    const { testEmail = 'test@example.com' } = req.body;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;
    
    console.log(`🧪 EMAIL_TEST: Testing email sending for campaign ${campaignId}`);
    
    // Get campaign data
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let source = 'campaigns';

    if (!campaignDoc.exists) {
      campaignRef = db.collection("campaigns").doc(campaignId);
      campaignDoc = await campaignRef.get();
      source = 'campaigns';
      
      if (!campaignDoc.exists) {
        return res.status(404).json({ error: "Campaign not found" });
      }
    }

    const campaign = campaignDoc.data();
    
    // Verify ownership
    const isOwner = source === 'campaigns' 
      ? campaign.userId === userUid 
      : campaign.userEmail === userEmail;
    
    if (!isOwner) {
      return res.status(403).json({ error: "Unauthorized access to campaign" });
    }

    const testResults = {
      campaignId,
      campaignName: campaign.name,
      testEmail,
      timestamp: new Date().toISOString(),
      tests: []
    };

    // Test 1: Gmail Account Validation
    try {
      const gmailAccount = campaign.gmailAccount || await getUserGmailAccountWithQuota(userUid);
      testResults.tests.push({
        test: "Gmail Account Selection",
        status: "PASS",
        result: `Using Gmail account: ${gmailAccount}`,
        gmailAccount
      });
      
      // ✅ NEW: Test 2: New Daily Quota Check
      const dailyEmailsSent = await calculateDailyEmailsSent(gmailAccount, userUid, userEmail);
      const remainingQuota = Math.max(0, 40 - dailyEmailsSent);
      testResults.tests.push({
        test: "New Daily Quota Check",
        status: remainingQuota > 0 ? "PASS" : "FAIL", 
        result: `${dailyEmailsSent}/40 emails sent today, ${remainingQuota} remaining`,
        dailyEmailsSent,
        remainingQuota
      });
      
      // Test 3: Email Content Processing
      let processedContent;
      
      // ✅ SAFEGUARD: Comprehensive validation of contentVariations for testing
      let useContentVariations = false;
      let validVariations = [];
      
      if (campaign.contentVariations && Array.isArray(campaign.contentVariations) && campaign.contentVariations.length > 0) {
        // Filter out any non-string or empty values
        validVariations = campaign.contentVariations.filter(variation => 
          typeof variation === 'string' && variation.trim().length > 0
        );
        
        if (validVariations.length > 0) {
          useContentVariations = true;
        } else {
          console.warn(`⚠️ TEST: contentVariations array exists but contains no valid string values for campaign ${campaignId}. Falling back to spintax processing.`);
        }
      } else if (campaign.contentVariations !== undefined) {
        console.warn(`⚠️ TEST: contentVariations is malformed (not an array or empty) for campaign ${campaignId}. Falling back to spintax processing.`);
      }
      
      if (useContentVariations) {
        // Use random variation from contentVariations for testing with bounds checking
        const randomIndex = Math.floor(Math.random() * validVariations.length);
        const safeIndex = Math.max(0, Math.min(randomIndex, validVariations.length - 1));
        processedContent = validVariations[safeIndex];
        console.log(`🧪 TEST: Using contentVariation ${safeIndex + 1}/${validVariations.length}`);
      } else {
        // Fallback to static email body with spintax processing
        const emailBodyContent = campaign.emailBody || campaign.emailContent || '';
        
        if (emailBodyContent.trim().length === 0) {
          console.warn(`⚠️ TEST: No valid email content found for campaign ${campaignId}. Using empty content.`);
          processedContent = '';
        } else {
          processedContent = processSpintax(emailBodyContent);
          console.log(`🧪 TEST: Using processed spintax`);
        }
      }
      testResults.tests.push({
        test: "Email Content Processing",
        status: "PASS",
        result: campaign.contentVariations && campaign.contentVariations.length > 0 
          ? `Using contentVariations (${campaign.contentVariations.length} variations available)`
          : "Spintax processed successfully",
        originalLength: (campaign.emailBody || campaign.emailContent)?.length || 0,
        processedLength: processedContent?.length || 0,
        usingContentVariations: !!(campaign.contentVariations && campaign.contentVariations.length > 0)
      });
      
      // Test 4: Actual Email Send (if requested)
      const { actualSend = false } = req.body;
      if (actualSend) {
        try {
          const sendResult = await sendEmail(gmailAccount, {
            to: testEmail,
            subject: `[TEST] ${campaign.emailSubject || campaign.name}`,
            body: `<h2>Test Email</h2><p>${processedContent}</p><p><em>This is a test email sent at ${new Date().toISOString()}</em></p>`,
            campaignId,
            userUid
          });
          
          testResults.tests.push({
            test: "Actual Email Send",
            status: "PASS",
            result: `Test email sent successfully to ${testEmail}`,
            sendResult
          });
        } catch (sendError) {
          testResults.tests.push({
            test: "Actual Email Send", 
            status: "FAIL",
            result: sendError.message,
            error: sendError.message
          });
        }
      } else {
        testResults.tests.push({
          test: "Actual Email Send",
          status: "SKIP",
          result: "Set actualSend: true to test real email sending"
        });
      }
      
    } catch (error) {
      testResults.tests.push({
        test: "Email System Validation",
        status: "FAIL",
        result: error.message,
        error: error.message
      });
    }

    // Summary
    const passCount = testResults.tests.filter(t => t.status === 'PASS').length;
    const failCount = testResults.tests.filter(t => t.status === 'FAIL').length;
    const skipCount = testResults.tests.filter(t => t.status === 'SKIP').length;
    
    testResults.summary = {
      total: testResults.tests.length,
      passed: passCount,
      failed: failCount,
      skipped: skipCount,
      overallStatus: failCount > 0 ? 'FAILED' : (passCount > 0 ? 'PASSED' : 'INCOMPLETE')
    };

    console.log(`🧪 EMAIL_TEST: Test completed for campaign ${campaignId}:`, testResults.summary);

    res.json({
      message: `Email sending test completed: ${testResults.summary.overallStatus}`,
      ...testResults
    });
    
  } catch (error) {
    console.error(`❌ Email sending test failed:`, error.message);
    res.status(500).json({ 
      error: 'Email sending test failed',
      details: error.message,
      campaignId: req.params.campaignId
    });
  }
});

// ✅ TEST ENDPOINT: Validate campaign run conditions
router.post('/test-run/:campaignId', async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;
    
    console.log(`🧪 TEST: Validating campaign ${campaignId} run conditions`);
    
    // Get campaign data
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let source = 'campaigns';

    if (!campaignDoc.exists) {
      campaignRef = db.collection("campaigns").doc(campaignId);
      campaignDoc = await campaignRef.get();
      source = 'campaigns';
      
      if (!campaignDoc.exists) {
        return res.status(404).json({ error: "Campaign not found" });
      }
    }

    const campaign = campaignDoc.data();
    
    // Verify ownership
    const isOwner = source === 'campaigns' 
      ? campaign.userId === userUid 
      : campaign.userEmail === userEmail;
    
    if (!isOwner) {
      return res.status(403).json({ error: "Unauthorized access to campaign" });
    }

    const testResults = {
      campaignId,
      campaignName: campaign.name,
      source,
      timestamp: new Date().toISOString(),
      validations: []
    };

    // Test 0: Idempotency checks (running/completed campaigns)
    if (campaign.status === CAMPAIGN_STATUS.RUNNING) {
      testResults.validations.push({
        check: "Idempotency - Running",
        expected: "Not running",
        actual: "running",
        valid: false,
        message: "⏸️ Campaign is already running - would skip execution"
      });
    }

    if (campaign.status === CAMPAIGN_STATUS.COMPLETED) {
      testResults.validations.push({
        check: "Idempotency - Completed",
        expected: "Not completed",
        actual: "completed", 
        valid: false,
        message: "✅ Campaign is already completed - would skip execution"
      });
    }

    // Test 1: Status validation
    const statusValid = campaign.status === CAMPAIGN_STATUS.PENDING;
    testResults.validations.push({
      check: "Status",
      expected: CAMPAIGN_STATUS.PENDING,
      actual: campaign.status,
      valid: statusValid,
      message: statusValid ? "✅ Status is pending" : `❌ Status is ${campaign.status}, expected 'pending'`
    });

    // Test 2: Payment status validation
    const paymentValid = campaign.paymentStatus === PAYMENT_STATUS.PAID;
    testResults.validations.push({
      check: "Payment Status",
      expected: PAYMENT_STATUS.PAID,
      actual: campaign.paymentStatus,
      valid: paymentValid,
      message: paymentValid ? "✅ Payment is paid" : `❌ Payment is ${campaign.paymentStatus}, expected 'paid'`
    });

    // Test 3: Recipients validation
    const recipientsValid = Array.isArray(campaign.recipients) && campaign.recipients.length > 0;
    testResults.validations.push({
      check: "Recipients",
      expected: "Array with length > 0",
      actual: `${Array.isArray(campaign.recipients) ? 'Array' : typeof campaign.recipients}[${campaign.recipients?.length || 0}]`,
      valid: recipientsValid,
      message: recipientsValid ? `✅ ${campaign.recipients.length} recipients available` : "❌ No recipients available"
    });

    // Test 4: Gmail account validation
    const gmailAccountValid = typeof campaign.gmailAccount === 'string' && campaign.gmailAccount !== '';
    testResults.validations.push({
      check: "Gmail Account",
      expected: "Non-empty string",
      actual: campaign.gmailAccount || 'null/undefined',
      valid: gmailAccountValid,
      message: gmailAccountValid ? `✅ Gmail account: ${campaign.gmailAccount}` : "❌ No Gmail account selected"
    });

    // Test 5: Email subject validation
    const emailSubject = campaign.emailSubject || campaign.name;
    const subjectValid = !!emailSubject;
    testResults.validations.push({
      check: "Email Subject",
      expected: "Non-empty",
      actual: emailSubject || 'null/undefined',
      valid: subjectValid,
      message: subjectValid ? "✅ Email subject present" : "❌ No email subject"
    });

    // Test 6: Email content validation
    const emailBody = campaign.emailBody || campaign.emailContent;
    const contentValid = !!emailBody;
    testResults.validations.push({
      check: "Email Content",
      expected: "Non-empty",
      actual: emailBody ? `${emailBody.substring(0, 50)}...` : 'null/undefined',
      valid: contentValid,
      message: contentValid ? "✅ Email content present" : "❌ No email content"
    });

    // ✅ NEW: Test 7: New Daily Quota check (if Gmail account is valid)
    if (gmailAccountValid) {
      try {
        const dailyEmailsSent = await calculateDailyEmailsSent(campaign.gmailAccount, userUid, userEmail);
        const remainingQuota = Math.max(0, 40 - dailyEmailsSent);
        testResults.validations.push({
          check: "New Daily Quota",
          expected: "< 40 emails sent today",
          actual: `${dailyEmailsSent}/40 sent`,
          valid: dailyEmailsSent < 40,
          dailyEmailsSent,
          remainingQuota,
          message: dailyEmailsSent < 40 ? `✅ ${remainingQuota} emails remaining today` : "❌ Daily quota exceeded (40/40)"
        });
      } catch (quotaError) {
        testResults.validations.push({
          check: "Gmail Quota",
          expected: "> 0",
          actual: "Error",
          valid: false,
          message: `❌ Quota check failed: ${quotaError.message}`
        });
      }
    } else {
      testResults.validations.push({
        check: "Gmail Quota",
        expected: "> 0",
        actual: "Skipped",
        valid: false,
        message: "⏭️ Skipped due to invalid Gmail account"
      });
    }

    // Overall result
    const passedChecks = testResults.validations.filter(v => v.valid).length;
    const totalChecks = testResults.validations.length;
    const allValid = passedChecks === totalChecks;

    testResults.summary = {
      passed: passedChecks,
      total: totalChecks,
      allValid,
      readyToRun: allValid,
      overallStatus: allValid ? "READY" : "NOT_READY"
    };

    // Optional: Trigger actual run if requested and all valid
    const { triggerRun = false } = req.body;
    if (triggerRun) {
      // Check idempotency first
      if (campaign.status === CAMPAIGN_STATUS.RUNNING) {
        testResults.runTriggered = {
          success: false,
          message: "Campaign is already running - skipped execution",
          error: "Already running"
        };
      } else if (campaign.status === CAMPAIGN_STATUS.COMPLETED) {
        testResults.runTriggered = {
          success: false,
          message: "Campaign is already completed - skipped execution", 
          error: "Already completed"
        };
      } else if (allValid) {
        try {
          await runCampaignWithRecipients(
            campaignId,
            campaign.recipients
          );
          
          testResults.runTriggered = {
            success: true,
            message: "Campaign started successfully",
            recipientCount: campaign.recipients.length
          };
        } catch (runError) {
          testResults.runTriggered = {
            success: false,
            message: runError.message,
            error: runError.message
          };
        }
      } else {
        testResults.runTriggered = {
          success: false,
          message: "Cannot trigger run - validation failed",
          error: "Validation checks failed"
        };
      }
    }

    res.json({
      message: `Validation ${allValid ? 'passed' : 'failed'}: ${passedChecks}/${totalChecks} checks passed`,
      ...testResults
    });

  } catch (error) {
    console.error(`❌ Test endpoint error for campaign ${req.params.campaignId}:`, error.message);
    res.status(500).json({ 
      error: 'Test endpoint failed',
      details: error.message,
      campaignId: req.params.campaignId
    });
  }
});

// ✅ FIRESTORE LISTENER: Watch for campaign changes and auto-trigger when conditions are met
// This handles manual Firestore updates (e.g., via Firestore Console for testing)
let campaignListeners = new Map(); // Track active listeners to avoid duplicates

// ❌ DISABLED: Firestore listener causes DUPLICATE TRIGGERS
// This listener was creating guaranteed double-sends because:
// 1. Apify completes → updates Firestore → calls checkAndRunCampaignInternal()
// 2. Same Firestore update triggers this listener → calls checkAndRunCampaignInternal() AGAIN
// 3. Result: TWO email sending loops start, causing double emails
//
// The listener is redundant because:
// - Apify already triggers campaigns directly (apifyService.js line 173)
// - PATCH endpoint already triggers campaigns directly (line 2107)
// - Both are more reliable than watching for Firestore changes
//
// FIX: Disabled 2024-01-XX to eliminate duplicate triggers
// If needed in future, use a message queue or job scheduler instead
function setupCampaignListener(campaignId, collection = 'campaigns') {
  console.log(`⚠️ DISABLED: Firestore listener for campaign ${campaignId} (prevents double-send)`);
  return; // Early return - listener disabled
  
  /* ORIGINAL CODE DISABLED - DO NOT RE-ENABLE WITHOUT FIXING DUPLICATE TRIGGER ISSUE
  const listenerId = `${collection}_${campaignId}`;
  
  // Avoid duplicate listeners
  if (campaignListeners.has(listenerId)) {
    return;
  }
  
  console.log(`🔍 Setting up Firestore listener for campaign ${campaignId} in ${collection} collection`);
  
  const campaignRef = db.collection(collection).doc(campaignId);
  
  const unsubscribe = campaignRef.onSnapshot(async (doc) => {
    try {
      if (!doc.exists) {
        console.log(`📭 Campaign ${campaignId} deleted, removing listener`);
        campaignListeners.delete(listenerId);
        unsubscribe();
        return;
      }
      
      const campaign = doc.data();
      const now = Date.now();
      
      // Avoid triggering on our own updates (debounce rapid changes)
      if (campaign.lastAutoTriggerCheck && (now - campaign.lastAutoTriggerCheck.toMillis()) < 5000) {
        return;
      }
      
      console.log(`🔍 Firestore change detected for campaign ${campaignId}:`, {
        status: campaign.status,
        paymentStatus: campaign.paymentStatus,
        recipientsCount: Array.isArray(campaign.recipients) ? campaign.recipients.length : 0,
        source: 'firestore_listener'
      });
      
      // ✅ Check if campaign meets auto-run conditions
      if (
        campaign.status === CAMPAIGN_STATUS.PENDING &&
        campaign.paymentStatus === PAYMENT_STATUS.PAID &&
        Array.isArray(campaign.recipients) &&
        campaign.recipients.length > 0
      ) {
        console.log(`🚀 FIRESTORE: Campaign ${campaignId} meets auto-run conditions, triggering checkAndRunCampaignInternal...`);
        
        try {
          // Update timestamp to prevent rapid re-triggers
          await campaignRef.update({
            lastAutoTriggerCheck: new Date()
          });
          
          // ✅ Trigger the internal auto-run logic
          const result = await checkAndRunCampaignInternal(campaignId, {
            webhookSecret: process.env.WEBHOOK_SECRET
          });
          
          console.log(`✅ FIRESTORE: Auto-run result for campaign ${campaignId}:`, result.message);
          
          // Log the trigger attempt
          const userUid = campaign.userId;
          if (userUid) {
            await addAuditLog(
              campaignId,
              LOG_TYPES.RUN_STARTED,
              `Auto-run triggered by Firestore change detection`,
              {
                triggerSource: 'firestore_listener',
                recipientCount: campaign.recipients.length,
                success: result.success,
                result: result.message
              },
              SOURCES.SYSTEM,
              userUid
            );
          }
          
        } catch (autoRunError) {
          console.error(`❌ FIRESTORE: Auto-run failed for campaign ${campaignId}:`, autoRunError.message);
          
          // Log the failure
          const userUid = campaign.userId;
          if (userUid) {
            await addAuditLog(
              campaignId,
              LOG_TYPES.ERROR,
              `Firestore auto-run failed: ${autoRunError.message}`,
              {
                triggerSource: 'firestore_listener',
                error: autoRunError.message,
                stack: autoRunError.stack?.substring(0, 500)
              },
              SOURCES.SYSTEM,
              userUid
            );
          }
        }
      }
    } catch (listenerError) {
      console.error(`❌ FIRESTORE: Listener error for campaign ${campaignId}:`, listenerError.message);
    }
  }, (error) => {
    console.error(`❌ FIRESTORE: Listener setup failed for campaign ${campaignId}:`, error.message);
    campaignListeners.delete(listenerId);
  });
  
  // Store the unsubscribe function
  campaignListeners.set(listenerId, unsubscribe);
  */
}

// ✅ INITIALIZE LISTENERS: Set up listeners for existing campaigns that might need monitoring
async function initializeCampaignListeners() {
  try {
    console.log(`🔍 Initializing Firestore listeners for pending paid campaigns...`);
    
    // Check both collections for campaigns that might need monitoring
    const collections = ['campaigns']; // ✅ CLEAN: Single source of truth
    
    for (const collectionName of collections) {
      try {
        const snapshot = await db.collection(collectionName)
          .where('status', '==', CAMPAIGN_STATUS.PENDING)
          .where('paymentStatus', '==', PAYMENT_STATUS.PAID)
          .get();
        
        console.log(`📊 Found ${snapshot.size} pending paid campaigns in ${collectionName} collection`);
        
        snapshot.forEach((doc) => {
          const campaign = doc.data();
          // Only set up listener if campaign has recipients or might get them soon
          if (Array.isArray(campaign.recipients) && campaign.recipients.length >= 0) {
            setupCampaignListener(doc.id, collectionName);
          }
        });
      } catch (collectionError) {
        console.error(`❌ Error checking ${collectionName} collection:`, collectionError.message);
      }
    }
    
    console.log(`✅ Campaign listeners initialized: ${campaignListeners.size} active listeners`);
  } catch (error) {
    console.error(`❌ Failed to initialize campaign listeners:`, error.message);
  }
}

// ✅ SETUP LISTENERS: Initialize on module load
initializeCampaignListeners();

// ✅ EXPORT LISTENER SETUP: Allow other modules to set up listeners for new campaigns
function ensureCampaignListener(campaignId, collection = 'campaigns') {
  setupCampaignListener(campaignId, collection);
}

// ✅ PHASE 1: Validation endpoint - compare quota counter vs sendLog accuracy
router.get("/validate-quota/:gmailAccount", async (req, res) => {
  try {
    const { gmailAccount } = req.params;
    
    if (!gmailAccount) {
      return res.status(400).json({ error: "Gmail account required" });
    }
    
    console.log(`🔍 Validating quota counter for ${gmailAccount}...`);
    
    const validation = await validateQuotaCounter(gmailAccount);
    
    res.json({
      success: true,
      validation,
      message: validation.match 
        ? `✅ Quota counter accurate for ${gmailAccount}` 
        : `⚠️ Quota mismatch detected for ${gmailAccount}`
    });
  } catch (error) {
    console.error("❌ Error validating quota counter:", error);
    res.status(500).json({ 
      error: "Failed to validate quota counter",
      details: error.message 
    });
  }
});

// ✅ PHASE 2: NEW ROUTE - Get campaign summaries (fast, lightweight, cached)
// This does NOT replace /api/email-campaigns - it's an additional endpoint
router.get("/summaries", async (req, res) => {
  console.log("\n=== Fetching Campaign Summaries (Phase 2) ===");
  try {
    const userUid = req.user.uid || await getUserUid(req.user.email);
    
    // Parse pagination options
    const limit = parseInt(req.query.limit) || 20;
    const cursor = req.query.cursor || null;
    const orderBy = req.query.orderBy || 'createdAt';
    const orderDirection = req.query.orderDirection || 'desc';
    
    console.log(`📊 Fetching summaries for user ${userUid}:`, { limit, orderBy, orderDirection });
    
    // Import here to avoid circular dependencies
    const { getCampaignSummaries } = require('../utils/campaignSummary');
    const { getCachedSummaries } = require('../utils/cacheManager');
    
    // Get summaries with caching (10-second TTL)
    const result = await getCachedSummaries(
      userUid,
      { limit, orderBy, orderDirection, cursor },
      async () => {
        // Fetch function - only called on cache miss
        return await getCampaignSummaries(userUid, {
          limit,
          orderBy,
          orderDirection,
          startAfter: cursor ? await db.collection('campaign_summary')
            .doc(userUid)
            .collection('campaigns')
            .doc(cursor)
            .get() : null
        });
      }
    );
    
    console.log(`✅ Retrieved ${result.summaries.length} summaries (hasMore: ${result.hasMore})`);
    
    res.json({
      success: true,
      campaigns: result.summaries,
      hasMore: result.hasMore,
      nextCursor: result.lastVisible ? result.lastVisible.id : null,
      count: result.summaries.length,
      source: 'campaign_summary',
      cached: true // Indicates caching is enabled
    });
  } catch (error) {
    console.error("❌ Error fetching campaign summaries:", error);
    
    // Fallback to main campaign collection if summaries fail
    console.log("⚠️ Falling back to main campaign collection...");
    try {
      // Redirect to existing endpoint as fallback
      return res.status(307).json({
        error: "Summary collection unavailable, use /api/email-campaigns",
        fallback: true
      });
    } catch (fallbackError) {
      res.status(500).json({ 
        error: "Failed to fetch campaigns",
        details: error.message 
      });
    }
  }
});

// ✅ PHASE 2: Cache statistics endpoint (for monitoring)
router.get("/cache-stats", async (req, res) => {
  try {
    const { getCacheStats } = require('../utils/cacheManager');
    const stats = getCacheStats();
    
    res.json({
      success: true,
      stats
    });
  } catch (error) {
    console.error("❌ Error getting cache stats:", error);
    res.status(500).json({ 
      error: "Failed to get cache statistics",
      details: error.message 
    });
  }
});

// ✅ PHASE 2: NEW ROUTE - Get single campaign with full details
// This provides full campaign data including recipients array
router.get("/full/:id", async (req, res) => {
  console.log("\n=== Fetching Full Campaign Details (Phase 2) ===");
  try {
    const { id } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    
    console.log(`📊 Fetching full details for campaign ${id}`);
    
    // Get full campaign document
    const campaignDoc = await db.collection('campaigns').doc(id).get();
    
    if (!campaignDoc.exists) {
      return res.status(404).json({ error: "Campaign not found" });
    }
    
    const campaignData = campaignDoc.data();
    
    // Verify ownership
    if (campaignData.userId !== userUid) {
      return res.status(403).json({ error: "Unauthorized" });
    }
    
    console.log(`✅ Retrieved full campaign ${id}`);
    
    res.json({
      success: true,
      campaign: {
        id: campaignDoc.id,
        ...campaignData
      },
      source: 'campaigns'
    });
  } catch (error) {
    console.error("❌ Error fetching full campaign:", error);
    res.status(500).json({ 
      error: "Failed to fetch campaign details",
      details: error.message 
    });
  }
});

// ✅ PHASE 3: Reconciliation endpoint for failed status/progress updates
router.post("/reconcile-failed-updates/:campaignId?", async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    
    console.log(`🔄 Starting reconciliation for ${campaignId || 'all campaigns'}...`);
    
    // Import reconciliation function
    const { reconcileFailedUpdates } = require("../utils/campaignProgress");
    
    // Reconcile specific campaign or all campaigns
    const results = await reconcileFailedUpdates(campaignId);
    
    res.json({
      success: true,
      message: `Reconciliation completed for ${campaignId || 'all campaigns'}`,
      results,
      processed: results.processed,
      succeeded: results.succeeded,
      failed: results.failed,
      skipped: results.skipped
    });
  } catch (error) {
    console.error("❌ Error in reconciliation:", error);
    res.status(500).json({ 
      error: "Failed to reconcile updates",
      details: error.message 
    });
  }
});

module.exports = { router, runCampaignWithRecipients, startEmailSendingProcess, ensureCampaignListener, checkAndRunCampaignInternal };
