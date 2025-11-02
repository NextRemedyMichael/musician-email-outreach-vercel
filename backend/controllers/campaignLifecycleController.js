/**
 * Campaign Lifecycle Controller
 * 
 * Extracted from backend/routes/emailCampaigns.js (Phase 4A)
 * Handles campaign state transitions, auto-resume, execution, and lifecycle management
 * 
 * @module controllers/campaignLifecycleController
 */

const { google } = require("googleapis");
const admin = require("firebase-admin");
const db = require("../db/connect");
const { sendEmail: sendEmailService, calculateRemainingQuotaFromSendLog, calculateDailyEmailsSent } = require("../services/emailSendingService");
const { getUserGmailAccountWithQuota } = require("../services/gmailManagementService");
const { updateCampaignProgressData, getPendingRecipients } = require("../services/recipientProcessingService");
const { getCampaignFromBothCollections, checkCampaignReadyToRun } = require("../services/campaignService");
const { updateCampaignSummary, incrementSummarySentCount } = require("../utils/campaignSummary");
const { addAuditLog, LOG_TYPES, SOURCES } = require("../utils/auditLogger");
const { CAMPAIGN_STATUS, PAYMENT_STATUS } = require("../constants/campaignStatus");
const { safeUpdateCampaignProgress } = require("../utils/campaignProgressWrapper");
const { getUserUid } = require("../middlewares/authenticateToken");
const { incrementQuotaCounter } = require("../utils/quotaCounter");
const { processSpintax } = require("../core/spintax-v2/engine");

// Feature flag for subject spinning (off by default)
const SPINTAX_SUBJECT_ENABLED = process.env.SPINTAX_SUBJECT_ENABLED === 'true';

console.log('🔄 [CampaignLifecycleController] Controller initialized');

/**
 * Update campaign status and progress with triple-write resilience
 * 
 * @param {string} campaignId - Campaign ID
 * @param {Object} updateData - Update data
 * @param {string} userUid - User UID
 * @returns {Promise<boolean>} True if update successful
 */
async function updateCampaignStatusAndProgress(campaignId, updateData, userUid) {
  console.log(`📊 [Lifecycle] Updating campaign ${campaignId} with triple-write resilience`);
  
  // Use the new triple-write wrapper for maximum resilience
  const result = await safeUpdateCampaignProgress(
    db.collection('campaigns').doc(campaignId),
    campaignId,
    updateData,
    { 
      source: 'campaignLifecycleController',
      userUid: userUid
    }
  );
  
  if (!result.success) {
    console.error(`❌ [Lifecycle] All update methods failed for campaign ${campaignId}`);
    return false;
  }
  
  console.log(`✅ [Lifecycle] Campaign ${campaignId} updated successfully via ${result.method}`);
  return true;
}

/**
 * Run campaign with specific recipients
 * Sets campaign to running status and starts email sending process
 * 
 * @param {string} campaignId - Campaign ID
 * @param {Array} recipients - Array of recipient emails or objects
 * @returns {Promise<Object>} Result object with message and status
 */
async function runCampaignWithRecipients(campaignId, recipients) {
  console.log(`🚀 [Lifecycle] Starting campaign ${campaignId} with ${recipients.length} recipients`);
  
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
 * Create raw email for Gmail API
 * 
 * @param {Object} options - Email options
 * @param {string} options.to - Recipient email
 * @param {string} options.from - Sender email
 * @param {string} options.subject - Email subject
 * @param {string} options.body - Email body (HTML)
 * @returns {string} Base64 encoded email
 */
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

/**
 * Start email sending process with 12±1 minute intervals
 * Handles quota management, deduplication, and progress tracking
 * 
 * @param {string} campaignId - Campaign ID
 * @returns {Promise<void>}
 */
async function startEmailSendingProcess(campaignId) {
  console.log(`📧 [Lifecycle] Starting email sending process for campaign ${campaignId}`);
  
  const campaignRef = db.collection('campaigns').doc(campaignId);
  const snap = await campaignRef.get();
  
  if (!snap.exists) {
    console.log(`❌ [Lifecycle] Campaign ${campaignId} not found, stopping email process`);
    return;
  }

  const data = snap.data();
  
  // Set email sending running flag
  if (data.isEmailSendingRunning) {
    console.log(`🔒 [Lifecycle] isEmailSendingRunning already true (set by atomic lock) - continuing with email loop...`);
  } else {
    // Set flag if not already set (for backward compatibility with direct manual calls)
    await campaignRef.update({
      isEmailSendingRunning: true,
      emailSendingStartedAt: new Date()
    });
    console.log(`🔒 [Lifecycle] isEmailSendingRunning set to true - starting email loop...`);
  }

  // Main email sending loop
  const sendNextEmail = async () => {
    try {
      // Re-fetch campaign to get current state
      let campaignRef = db.collection('campaigns').doc(campaignId);
      let campaignSnap = await campaignRef.get();
      
      if (!campaignSnap.exists) {
        console.log(`❌ [Lifecycle] Campaign ${campaignId} not found in campaigns collection, stopping email process`);
        // Release lock before exiting
        await campaignRef.update({
          isEmailSendingRunning: false,
          emailSendingCompletedAt: new Date()
        }).catch(err => console.error('[Lifecycle] Failed to release lock:', err));
        return;
      }
      
      const campaign = campaignSnap.data();
      console.log(`📊 [Lifecycle] Found campaign in campaigns collection`);
      
      // Check if campaign is still running
      if (campaign.status !== "running") {
        console.log(`📊 [Lifecycle] Campaign ${campaignId} status is ${campaign.status}, stopping email process`);
        // Release lock before exiting
        await campaignRef.update({
          isEmailSendingRunning: false,
          emailSendingCompletedAt: new Date()
        }).catch(err => console.error('[Lifecycle] Failed to release lock:', err));
        return;
      }
      
      // Get remaining recipients to send to
      const sentRecipients = campaign.sentRecipients || [];
      const allRecipients = campaign.recipients || [];
      const pendingRecipients = allRecipients.filter(r => !sentRecipients.includes(r));
      
      if (pendingRecipients.length === 0) {
        // Campaign completed
        const totalRecipients = allRecipients.length;
        const sentCount = sentRecipients.length;
        const failedCount = totalRecipients - sentCount;
        
        // Update campaign to completed status with full progress information + release lock
        await campaignRef.update({
          status: "completed",
          completedAt: new Date(),
          sentCount: sentCount,
          failedCount: failedCount,
          totalRecipients: totalRecipients,
          progress: `${sentCount}/${totalRecipients}`,
          percentComplete: 100,
          emailsSent: sentCount, // Legacy field for compatibility
          pendingRecipients: [], // Clear pending recipients
          // Release lock on completion
          isEmailSendingRunning: false,
          emailSendingCompletedAt: new Date()
        });
        console.log(`✅ [Lifecycle] Campaign ${campaignId} completed! Sent to ${sentCount} recipients`);
        return;
      }
      
      // Check Gmail quota
      const userDoc = await db.collection('userTokens').doc(campaign.userId).get();
      const accounts = userDoc.data().accounts || [];
      const gmailAccountObj = accounts.find(acc => acc.email === campaign.gmailAccount);
      
      if (!gmailAccountObj) {
        console.error(`❌ [Lifecycle] Gmail account ${campaign.gmailAccount} not found for campaign ${campaignId}`);
        return;
      }
      
      // Check quota availability
      try {
        const userEmail = userDoc.data()?.email || "";
        const dailyEmailsSent = await calculateDailyEmailsSent(campaign.gmailAccount, campaign.userId, userEmail);
        
        // ⚡ TEST MODE: Use lower quota limit for testing
        const quotaLimit = campaign.testMode === true ? 2 : 40;
        
        if (dailyEmailsSent >= quotaLimit) {
          // 🔧 Option 4 (Hybrid) Fix – Payment + Quota Full
          // Pause campaign until quota resets, with explicit pauseType for cron filtering
          await campaignRef.update({
            paused: true,
            pauseType: 'quota', // ✅ NEW: Explicit pause type for auto-resume
            pauseReason: `New Daily Quota exceeded: ${dailyEmailsSent}/${quotaLimit} emails sent today${campaign.testMode ? ' (TEST MODE)' : ''}`,
            pausedAt: new Date()
          });
          console.log(`⏸️ [Lifecycle] Campaign ${campaignId} paused due to quota limit (${dailyEmailsSent}/${quotaLimit}) - pauseType: quota${campaign.testMode ? ' [TEST MODE]' : ''}`);
          return;
        }
        
        console.log(`✅ [Lifecycle] New Daily Quota check passed: ${dailyEmailsSent}/${quotaLimit} emails sent today for ${campaign.gmailAccount}${campaign.testMode ? ' [TEST MODE]' : ''}`);
      } catch (quotaError) {
        console.error(`❌ [Lifecycle] Error checking New Daily Quota:`, quotaError);
        throw quotaError;
      }
      
      // Send email to next recipient
      const nextRecipientData = pendingRecipients[0];
      
      // Handle recipients as objects with email and name fields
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
        console.error(`❌ [Lifecycle] Invalid recipient format:`, nextRecipientData);
        // Skip this recipient and schedule next
        // ⚡ TEST MODE: Use shorter interval for testing
        const intervalMs = campaign.testMode === true ? 5000 : (11 + Math.random() * 2) * 60 * 1000;
        setTimeout(sendNextEmail, intervalMs);
        return;
      }
      
      // DEDUPLICATION: Check if this email was already sent today (prevents double-sends)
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
          console.log(`⏭️ [Lifecycle] DEDUP: Skipping ${recipientEmail} - already sent today at ${existingSend.sentAt.toDate().toISOString()}`);
          
          // Remove from pending recipients
          pendingRecipients.shift();
          await campaignRef.update({
            pendingRecipients: pendingRecipients,
            duplicatesPrevented: (campaign.duplicatesPrevented || 0) + 1,
            updatedAt: new Date()
          });
          
          // Schedule next email immediately (no wait for duplicates)
          setTimeout(sendNextEmail, 1000);
          return;
        }
        
        console.log(`✅ [Lifecycle] DEDUP: No duplicate found for ${recipientEmail}, proceeding with send`);
      } catch (dedupError) {
        console.error(`⚠️ [Lifecycle] DEDUP: Error checking for duplicates (proceeding anyway):`, dedupError.message);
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
        // emailBody already declared above
        const hasPreSpunVariations = campaign.contentVariations && campaign.contentVariations.length > 0;
        
        if (hasPreSpunVariations) {
          // Pick one pre-spun variation randomly
          const randomIndex = Math.floor(Math.random() * campaign.contentVariations.length);
          emailBody = campaign.contentVariations[randomIndex];
          console.log(`📧 [Lifecycle] Using pre-spun variation ${randomIndex + 1}/${campaign.contentVariations.length} for email to ${recipientEmail}`);
        } else {
          // Fallback: process Spintax at send-time (legacy support)
          const staticBody = campaign.emailBody || campaign.emailContent || '';
          
          if (staticBody.trim().length === 0) {
            console.warn(`⚠️ [Lifecycle] No valid email content found for campaign ${campaignId}. Using empty body.`);
            emailBody = '';
          } else {
            emailBody = processSpintax(staticBody);
            console.log(`📧 [Lifecycle] Using processed spintax for email to ${recipientEmail}`);
          }
        }
        
        // Log Spintax processing results
        console.log(`[Lifecycle] [Spintax] using ${hasPreSpunVariations ? 'pre-spun-variation' : 'processSpintax()'} for campaign ${campaignId}`);
        console.log(`[Lifecycle] [Spintax] subject mode: ${SPINTAX_SUBJECT_ENABLED ? 'spun' : 'plain'}`);
        console.log(`[Lifecycle] 🌀 Spintax subject:`, emailSubject);
        console.log(`[Lifecycle] 🌀 Spintax body:`, emailBody);
        console.log(`[Lifecycle] 🔍 Test mode check: campaign.testMode = ${campaign.testMode}`);
        
        // ⚡ TEST MODE: Use mock sending to avoid Gmail API issues
        if (campaign.testMode === true) {
          console.log(`[Lifecycle] ⚡ TEST MODE ACTIVE - Using mock sender`);
          const { mockSendEmail } = require('./mockGmailSender');
          await mockSendEmail(campaignId, campaign, nextRecipientData, emailSubject, emailBody);
        } else {
          // Production: Real Gmail API sending
          const rawMessage = createRawEmail({
            to: recipientEmail,
            from: gmailAccountObj.email,
            subject: emailSubject,
            body: emailBody,
          });

          await gmail.users.messages.send({
            userId: "me",
            requestBody: {
              raw: rawMessage,
            },
          });
        }
  
        // ⚡ TEST MODE: Mock sender already handled sendLog and quota, only do summary
        if (campaign.testMode === true) {
          await incrementSummarySentCount(campaign.userId, campaignId).catch(err => {
            console.warn('[Lifecycle] ⚠️ Test mode summary increment failed (non-blocking):', err.message);
          });
          console.log(`✅ [Lifecycle] [TEST MODE] Mock send complete for ${recipientEmail}`);
        } else {
          // Production: Triple-write pattern: sendLog + quota counter + summary
          await Promise.all([
            // Write 1: SendLog entry (audit trail)
            campaignRef.collection('sendLog').add({
              recipientEmail: recipientEmail,
              sentAt: new Date(),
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
              console.warn('[Lifecycle] ⚠️ Auto-send summary increment failed (non-blocking):', err.message);
            })
          ]);
          
          console.log(`✅ [Lifecycle] Auto-send triple-write complete: sendLog + quotaCounter + summary for ${gmailAccountObj.email}`);
        }
        
        // Update sent recipients list using original recipient data format
        const updatedSentRecipients = [...sentRecipients, nextRecipientData];
        const totalRecipients = allRecipients.length;
        
        // Get actual sent count from sendLog for consistency
        const sendLogSnapshot = await campaignRef.collection('sendLog')
          .where("status", "==", "sent")
          .get();
        const sentCount = sendLogSnapshot.size;
        
        const percentComplete = totalRecipients > 0 ? Math.round((sentCount / totalRecipients) * 100) : 0;
        const progress = `${sentCount}/${totalRecipients}`;
        
        // Update campaign progress after each successful email send
        const remainingPendingRecipients = allRecipients.filter(r => !updatedSentRecipients.includes(r));
        
        // Check if campaign is now complete
        if (remainingPendingRecipients.length === 0) {
          // Campaign completed - update with completed status
          console.log(`🎯 [Lifecycle] UPDATING CAMPAIGN ${campaignId} TO COMPLETED STATUS`);
          console.log(`📊 [Lifecycle] Final stats: ${progress} (100%) - ${sentCount} sent, ${totalRecipients} total`);
          
          const completionUpdate = {
            status: "completed",
            completedAt: new Date(),
            sentRecipients: updatedSentRecipients,
            lastSentAt: new Date(),
            lastSent: new Date(), // Aggregation field for cost optimization
            sentCount: sentCount,
            progress: progress,
            percentComplete: 100, // Always 100% when completed
            emailsSent: sentCount,
            totalRecipients: totalRecipients,
            pendingRecipients: [],
            failedCount: totalRecipients - sentCount
          };
          
          // Set firstSent if this is the first email sent
          if (sentCount === 1) {
            completionUpdate.firstSent = new Date();
          }
          
          // Add lock release to completion update
          completionUpdate.isEmailSendingRunning = false;
          completionUpdate.emailSendingCompletedAt = new Date();
          
          try {
            await updateCampaignStatusAndProgress(campaignId, completionUpdate, campaign.userId);
            console.log(`🎉 ✅ [Lifecycle] Campaign ${campaignId} FIRESTORE UPDATE COMPLETED! Status: completed, Progress: ${progress}`);
          } catch (updateError) {
            console.error(`❌ [Lifecycle] CRITICAL: Failed to update campaign ${campaignId} to completed:`, updateError);
            console.error(`❌ [Lifecycle] Update data:`, completionUpdate);
            throw updateError;
          }
          return; // Stop the email sending process
        } else {
          // Campaign still in progress - update with running status
          console.log(`📊 [Lifecycle] UPDATING CAMPAIGN ${campaignId} PROGRESS`);
          console.log(`📈 [Lifecycle] Progress stats: ${progress} (${percentComplete}%) - ${remainingPendingRecipients.length} remaining`);
          
          const progressUpdate = {
            sentRecipients: updatedSentRecipients,
            lastSentAt: new Date(),
            lastSent: new Date(), // Aggregation field for cost optimization
            sentCount: sentCount,
            progress: progress,
            percentComplete: percentComplete,
            emailsSent: sentCount,
            totalRecipients: totalRecipients,
            pendingRecipients: remainingPendingRecipients
          };
          
          // Set firstSent if this is the first email sent
          if (sentCount === 1) {
            progressUpdate.firstSent = new Date();
          }
          
          try {
            await updateCampaignStatusAndProgress(campaignId, progressUpdate, campaign.userId);
            console.log(`📊 ✅ [Lifecycle] Campaign ${campaignId} FIRESTORE PROGRESS UPDATED! Progress: ${progress} (${percentComplete}%)`);
          } catch (updateError) {
            console.error(`❌ [Lifecycle] CRITICAL: Failed to update campaign ${campaignId} progress:`, updateError);
            console.error(`❌ [Lifecycle] Update data:`, progressUpdate);
            throw updateError;
          }
        }
        
        console.log(`✅ [Lifecycle] Campaign ${campaignId}: Sent email to ${recipientEmail} (${recipientName}) - ${updatedSentRecipients.length}/${allRecipients.length}`);
        
        // Schedule next email with 12±1 minute interval (11-13 minutes)
        // ⚡ TEST MODE: Use 5-second interval for testing (when testMode=true in campaign)
        let intervalMs;
        if (campaign.testMode === true) {
          intervalMs = 5000; // 5 seconds for testing
          console.log(`⚡ [Lifecycle] TEST MODE - Using 5-second interval for campaign ${campaignId}`);
        } else {
          intervalMs = (11 + Math.random() * 2) * 60 * 1000; // 11-13 minutes in production
        }
        const nextSendTime = new Date(Date.now() + intervalMs);
        console.log(`⏰ [Lifecycle] Campaign ${campaignId}: Next email scheduled for ${nextSendTime.toISOString()}`);
        
        setTimeout(sendNextEmail, intervalMs);
        
      } catch (error) {
        console.error(`❌ [Lifecycle] Campaign ${campaignId}: Failed to send to ${recipientEmail}:`, error.message);
        // Log failure directly to sendLog
        await campaignRef.collection('sendLog').add({
          recipientEmail: recipientEmail,
          sentAt: new Date(),
          status: 'failed',
          gmailAccount: gmailAccountObj.email,
          subject: emailSubject,
          error: error.message
        });
        
        // Still schedule next email after failure
        // ⚡ TEST MODE: Use shorter interval for testing
        const intervalMs = campaign.testMode === true ? 5000 : (11 + Math.random() * 2) * 60 * 1000;
        setTimeout(sendNextEmail, intervalMs);
      }
      
    } catch (error) {
      console.error(`❌ [Lifecycle] Campaign ${campaignId}: Email process error:`, error.message);
      
      // On critical error, release lock and stop the loop
      try {
        await campaignRef.update({
          isEmailSendingRunning: false,
          emailSendingCompletedAt: new Date(),
          error: error.message,
          errorAt: new Date()
        });
        console.log(`🛑 [Lifecycle] Campaign ${campaignId} stopped due to critical error`);
      } catch (updateError) {
        console.error(`[Lifecycle] Failed to update campaign after error:`, updateError);
      }
      
      // Don't retry - stop the loop on critical errors
      return;
    }
  };
  
  // Start sending immediately
  sendNextEmail();
}

/**
 * Check and run campaign (internal logic)
 * Includes atomic locking to prevent race conditions and duplicate sends
 * 
 * @param {string} campaignId - Campaign ID
 * @param {Object} options - Options (e.g., webhookSecret)
 * @returns {Promise<Object>} Result object with success status and metadata
 */
async function checkAndRunCampaignInternal(campaignId, options = {}) {
  try {
    const { webhookSecret } = options;

    // Optional webhook secret validation for security
    if (process.env.WEBHOOK_SECRET && webhookSecret !== process.env.WEBHOOK_SECRET) {
      throw new Error("Invalid webhook secret");
    }

    console.log(`🔁 [Lifecycle] checkAndRunCampaignInternal triggered for campaign ${campaignId}`);
    console.log(`🔍 [Lifecycle] INTERNAL: Checking if campaign ${campaignId} is ready to run...`);

    // Try campaigns collection
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let source = 'campaigns';

    if (!campaignDoc.exists) {
      campaignRef = db.collection("campaigns").doc(campaignId);
      campaignDoc = await campaignRef.get();
      source = 'campaigns';

      if (!campaignDoc.exists) {
        throw new Error("Campaign not found");
      }
    }

    const campaign = campaignDoc.data();

    // IDEMPOTENT: First check if campaign is already running or completed to prevent re-execution
    if (campaign.status === CAMPAIGN_STATUS.RUNNING) {
      console.log(`⏸️ [Lifecycle] INTERNAL: Campaign ${campaignId} is already running - skipping execution`);
      return { 
        success: true,
        message: 'Campaign is already running',
        campaignId,
        currentStatus: campaign.status,
        alreadyRunning: true
      };
    }

    if (campaign.status === CAMPAIGN_STATUS.COMPLETED) {
      console.log(`✅ [Lifecycle] INTERNAL: Campaign ${campaignId} is already completed - skipping execution`);
      return { 
        success: true,
        message: 'Campaign is already completed',
        campaignId,
        currentStatus: campaign.status,
        alreadyCompleted: true
      };
    }

    // ATOMIC LOCK: Use Firestore transaction to prevent race conditions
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
          console.log(`⏸️ [Lifecycle] ATOMIC: Lock already held for campaign ${campaignId}`);
          return false; // Lock acquisition failed
        }
        
        // Check if already running or completed (double-check in transaction)
        if (freshData.status === CAMPAIGN_STATUS.RUNNING || 
            freshData.status === CAMPAIGN_STATUS.COMPLETED) {
          console.log(`⏸️ [Lifecycle] ATOMIC: Campaign ${campaignId} already ${freshData.status}`);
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
        
        console.log(`✅ [Lifecycle] ATOMIC: Lock acquired for campaign ${campaignId}`);
        return true; // Lock acquisition successful
      });
    } catch (lockError) {
      console.error(`❌ [Lifecycle] ATOMIC: Lock acquisition error for campaign ${campaignId}:`, lockError.message);
      return {
        success: false,
        message: `Lock acquisition failed: ${lockError.message}`,
        campaignId,
        error: lockError.message
      };
    }
    
    if (!lockAcquired) {
      console.log(`⏸️ [Lifecycle] ATOMIC: Skipping duplicate trigger for ${campaignId} - lock not acquired`);
      return { 
        success: true, 
        message: 'Lock already held by another trigger',
        campaignId,
        alreadySending: true,
        lockAcquisitionFailed: true
      };
    }
    
    console.log(`🔒 [Lifecycle] ATOMIC: Lock successfully acquired, campaign ${campaignId} now protected`);
    
    // Refresh campaign data after lock acquisition
    const freshCampaignDoc = await campaignRef.get();
    const freshCampaign = freshCampaignDoc.data();

    // Log all field states for debugging using correct field names (using fresh data)
    console.log(`🧠 [Lifecycle] Campaign ${campaignId} field validation:`, {
      status: freshCampaign.status,
      paymentStatus: freshCampaign.paymentStatus,
      recipientsCount: Array.isArray(freshCampaign.recipients) ? freshCampaign.recipients.length : 'NOT_ARRAY',
      hasGmailAccount: !!freshCampaign.gmailAccount && freshCampaign.gmailAccount !== '',
      gmailAccount: freshCampaign.gmailAccount,
      hasEmailSubject: !!(freshCampaign.emailSubject || freshCampaign.name),
      hasEmailBody: !!(freshCampaign.emailBody || freshCampaign.emailContent),
      emailSubject: (freshCampaign.emailSubject || freshCampaign.name) ? '[PRESENT]' : '[MISSING]',
      emailBody: (freshCampaign.emailBody || freshCampaign.emailContent) ? '[PRESENT]' : '[MISSING]',
      userId: freshCampaign.userId ? '[PRESENT]' : '[MISSING]'
    });

    // Get Gmail account data for validation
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
      console.error(`❌ [Lifecycle] Error checking Gmail tokens:`, tokenError.message);
    }

    // Check ALL conditions exactly as specified (using fresh data after lock)
    // Note: status is already "running" because we set it in the atomic transaction
    if (
      freshCampaign.status === CAMPAIGN_STATUS.RUNNING &&
      freshCampaign.paymentStatus === PAYMENT_STATUS.PAID &&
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
      console.log(`✅ [Lifecycle] INTERNAL: Campaign ${campaignId} meets ALL specification conditions. Starting execution...`);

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
            gmailAccount: freshCampaign.gmailAccount,
            recipientCount: freshCampaign.recipients.length,
            triggerSource: 'internal_check_and_run',
            selectedGmailAccount: freshCampaign.gmailAccount,
            runResult: runResult.message
          },
          SOURCES.SYSTEM,
          freshCampaign.userId
        );

        console.log(`✅ [Lifecycle] INTERNAL: Campaign ${campaignId} started successfully`);
        return { 
          success: true,
          message: 'Campaign started successfully',
          campaignId,
          recipientCount: freshCampaign.recipients.length,
          status: 'running',
          runResult
        };
      } catch (runError) {
        console.error(`❌ [Lifecycle] INTERNAL: Auto-run failed for campaign ${campaignId}:`, runError.message);
        
        // Log auto-run failure
        console.error(`❌ [Lifecycle] Auto-run failed for campaign ${campaignId}:`, runError.message);
        
        throw runError; // Re-throw to maintain existing error handling
      }
    } else {
      // 🔧 Option 4 (Hybrid) Fix – Payment + Quota Full
      // Special case: If payment succeeded but quota is exhausted, mark as paused (not stuck in pending)
      // This ensures the campaign auto-resumes when quota resets at midnight
      if (
        freshCampaign.paymentStatus === PAYMENT_STATUS.PAID &&
        !hasQuota &&
        hasValidTokens &&
        Array.isArray(freshCampaign.recipients) &&
        freshCampaign.recipients.length > 0 &&
        freshCampaign.gmailAccount &&
        (freshCampaign.emailSubject || freshCampaign.name) &&
        (freshCampaign.emailBody || freshCampaign.emailContent) &&
        freshCampaign.userId
      ) {
        console.log(`⏸️ [Lifecycle] Campaign ${campaignId} paid but quota exhausted (${hasQuota ? 'has' : 'no'} quota) - marking as paused for auto-resume`);
        
        await campaignRef.update({
          status: CAMPAIGN_STATUS.RUNNING, // Change from "pending" to "running" so cron can find it
          paused: true,
          pauseType: 'quota', // ✅ NEW: Explicit pause type for cron filtering
          pauseReason: 'Awaiting quota reset (payment received, quota full)',
          pausedAt: new Date(),
          quotaExhaustedAt: new Date()
        });
        
        console.log(`✅ [Lifecycle] Campaign ${campaignId} will auto-resume when quota resets (pauseType: quota)`);
        
        return {
          success: true,
          message: 'Campaign paused due to quota limit, will auto-resume when quota resets',
          campaignId,
          pausedDueToQuota: true,
          pauseType: 'quota',
          willAutoResume: true
        };
      }
      
      // Log why campaign cannot run (other failures)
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

      console.log(`🚫 [Lifecycle] Missing field: ${reasons.join(', ')}`);
      console.log(`⏸️ [Lifecycle] INTERNAL: Campaign ${campaignId} not ready to run: ${reasons.join(', ')}`);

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
    console.error('[Lifecycle] ❌ INTERNAL: Error in check-and-run:', error);
    throw error;
  }
}

// Export all campaign lifecycle functions
module.exports = {
  updateCampaignStatusAndProgress,
  runCampaignWithRecipients,
  startEmailSendingProcess,
  checkAndRunCampaignInternal
};

