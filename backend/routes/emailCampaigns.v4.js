/**
 * Email Campaigns Routes (v4 - Modular Architecture)
 * 
 * Created as part of Phase 4A backend refactor
 * Uses extracted services for cleaner, more maintainable code
 * 
 * This is a parallel endpoint for testing before migrating to production
 * 
 * @module routes/emailCampaigns.v4
 */

const express = require("express");
const router = express.Router();
const { body, validationResult } = require("express-validator");

// Services
const { 
  sendEmail, 
  calculateRemainingQuotaFromSendLog, 
  calculateDailyEmailsSent 
} = require("../services/emailSendingService");

const { 
  getUserGmailAccountWithQuota, 
  getQuotaForEmail,
  getQuotaStatusForAllAccounts
} = require("../services/gmailManagementService");

const { 
  validateRecipients, 
  getPendingRecipients, 
  calculateProgress,
  updateCampaignProgressData
} = require("../services/recipientProcessingService");

const { 
  checkAndRunCampaignInternal, 
  runCampaignWithRecipients,
  updateCampaignStatusAndProgress
} = require("../controllers/campaignLifecycleController");

// Utilities & Middleware
const db = require("../db/connect");
const { getUserUid } = require("../middlewares/authenticateToken");
const { CAMPAIGN_STATUS, PAYMENT_STATUS } = require("../constants/campaignStatus");
const { addAuditLog, LOG_TYPES, SOURCES } = require("../utils/auditLogger");
const { convertAndGenerate, processSpintax } = require("../core/spintax-v2/engine");
const { validateForCampaign } = require("../core/spintax-v2/validator");

console.log('🚀 [EmailCampaigns v4] Routes initialized with modular architecture');

/**
 * Subscription check middleware
 * Verifies user has active subscription before allowing campaign operations
 */
const checkSubscription = async (req, res, next) => {
  try {
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const subscriptionRef = db.collection("subscriptions").doc(userUid);
    const subscriptionDoc = await subscriptionRef.get();

    if (!subscriptionDoc.exists) {
      return res.status(403).json({
        error: "No subscription found",
        message: "Please subscribe to use this feature",
        requiresSubscription: true
      });
    }

    const subscription = subscriptionDoc.data();
    const isActive = subscription.status === "active";

    if (!isActive) {
      return res.status(403).json({
        error: "Subscription inactive",
        message: "Your subscription is not active. Please renew to continue.",
        requiresSubscription: true,
        subscriptionStatus: subscription.status
      });
    }

    next();
  } catch (error) {
    console.error("[v4] Error checking subscription:", error);
    res.status(500).json({
      error: "Failed to verify subscription",
      details: error.message
    });
  }
};

// ==========================================
// CORE ROUTES
// ==========================================

/**
 * GET / - List all campaigns for user
 * Uses campaigns collection (no legacy fallbacks)
 */
router.get("/", async (req, res) => {
  console.log("[v4] === Fetching Campaigns Start ===");
  try {
    const userUid = req.user.uid || await getUserUid(req.user.email);
    
    // Get campaigns from campaigns collection
    const campaignsSnapshot = await db
      .collection("campaigns")
      .where("userId", "==", userUid)
      .orderBy("createdAt", "desc")
      .get();

    const campaigns = campaignsSnapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    }));

    console.log(`[v4] ✅ Found ${campaigns.length} campaigns for user ${userUid}`);

    res.status(200).json({
      campaigns,
      count: campaigns.length,
      source: "campaigns",
      version: "v4"
    });
  } catch (error) {
    console.error("[v4] ❌ Error fetching campaigns:", error);
    res.status(500).json({
      error: "Failed to fetch campaigns",
      details: error.message
    });
  }
});

/**
 * GET /:campaignId - Get single campaign
 * Includes subscription status check
 */
router.get("/:campaignId", checkSubscription, async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);

    const campaignRef = db.collection("campaigns").doc(campaignId);
    const campaignDoc = await campaignRef.get();

    if (!campaignDoc.exists) {
      return res.status(404).json({
        error: "Campaign not found",
        campaignId
      });
    }

    const campaign = { id: campaignDoc.id, ...campaignDoc.data() };

    // Verify user owns this campaign
    if (campaign.userId !== userUid) {
      return res.status(403).json({
        error: "Access denied",
        message: "You do not have permission to view this campaign"
      });
    }

    // Calculate real-time progress
    const progressData = await calculateProgress(campaignId);

    res.status(200).json({
      ...campaign,
      realTimeProgress: progressData,
      version: "v4"
    });
  } catch (error) {
    console.error(`[v4] ❌ Error fetching campaign ${req.params.campaignId}:`, error);
    res.status(500).json({
      error: "Failed to fetch campaign",
      details: error.message
    });
  }
});

/**
 * POST / - Create new campaign
 * Validates campaign data and creates in campaigns collection
 */
router.post("/", async (req, res) => {
  try {
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const {
      name,
      emailSubject,
      emailBody,
      emailContent,
      recipients,
      gmailAccount,
      contentVariations
    } = req.body;

    // Validate required fields
    if (!name || !recipients || !Array.isArray(recipients) || recipients.length === 0) {
      return res.status(400).json({
        error: "Invalid campaign data",
        message: "Campaign name and recipients are required"
      });
    }

    // Validate recipients
    const validationResult = validateRecipients(recipients);
    if (validationResult.invalidCount > 0) {
      return res.status(400).json({
        error: "Invalid recipients",
        message: `${validationResult.invalidCount} invalid email addresses found`,
        invalid: validationResult.invalid
      });
    }

    // Create campaign document
    const campaignData = {
      userId: userUid,
      name,
      emailSubject: emailSubject || name,
      emailBody: emailBody || emailContent || '',
      emailContent: emailContent || emailBody || '',
      recipients: validationResult.valid,
      gmailAccount: gmailAccount || null,
      contentVariations: contentVariations || [],
      status: CAMPAIGN_STATUS.DRAFT,
      paymentStatus: PAYMENT_STATUS.UNPAID,
      createdAt: new Date(),
      updatedAt: new Date(),
      sentCount: 0,
      totalRecipients: validationResult.validCount,
      progress: `0/${validationResult.validCount}`,
      percentComplete: 0
    };

    const campaignRef = await db.collection("campaigns").add(campaignData);

    console.log(`[v4] ✅ Campaign created: ${campaignRef.id}`);

    // Add audit log
    await addAuditLog(
      campaignRef.id,
      LOG_TYPES.CREATED,
      "Campaign created via v4 endpoint",
      {
        recipientCount: validationResult.validCount,
        hasSpintax: (emailBody || emailContent || '').includes('{')
      },
      SOURCES.USER,
      userUid
    );

    res.status(201).json({
      success: true,
      campaignId: campaignRef.id,
      campaign: {
        id: campaignRef.id,
        ...campaignData
      },
      version: "v4"
    });
  } catch (error) {
    console.error("[v4] ❌ Error creating campaign:", error);
    res.status(500).json({
      error: "Failed to create campaign",
      details: error.message
    });
  }
});

/**
 * POST /run/:campaignId - Manually run campaign
 * Uses lifecycle controller for execution
 */
router.post("/run/:campaignId", checkSubscription, async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);

    console.log(`[v4] 🚀 Manual run triggered for campaign ${campaignId}`);

    // Fetch campaign
    const campaignRef = db.collection("campaigns").doc(campaignId);
    const campaignDoc = await campaignRef.get();

    if (!campaignDoc.exists) {
      return res.status(404).json({
        error: "Campaign not found",
        campaignId
      });
    }

    const campaign = campaignDoc.data();

    // Verify user owns this campaign
    if (campaign.userId !== userUid) {
      return res.status(403).json({
        error: "Access denied",
        message: "You do not have permission to run this campaign"
      });
    }

    // Check campaign status
    if (campaign.status === CAMPAIGN_STATUS.RUNNING) {
      return res.status(400).json({
        error: "Campaign already running",
        message: "This campaign is already in progress"
      });
    }

    if (campaign.status === CAMPAIGN_STATUS.COMPLETED) {
      return res.status(400).json({
        error: "Campaign already completed",
        message: "This campaign has already finished"
      });
    }

    // Get pending recipients
    const pendingRecipients = await getPendingRecipients(campaignId);

    if (pendingRecipients.length === 0) {
      return res.status(400).json({
        error: "No pending recipients",
        message: "All recipients have already been contacted"
      });
    }

    // Run campaign using lifecycle controller
    const runResult = await runCampaignWithRecipients(campaignId, pendingRecipients);

    // Add audit log
    await addAuditLog(
      campaignId,
      LOG_TYPES.RUN_STARTED,
      "Campaign manually started via v4 endpoint",
      {
        recipientCount: pendingRecipients.length,
        gmailAccount: campaign.gmailAccount
      },
      SOURCES.USER,
      userUid
    );

    res.status(200).json({
      success: true,
      message: runResult.message,
      campaignId,
      recipientCount: pendingRecipients.length,
      status: runResult.status,
      version: "v4"
    });
  } catch (error) {
    console.error(`[v4] ❌ Error running campaign ${req.params.campaignId}:`, error);
    res.status(500).json({
      error: "Failed to run campaign",
      details: error.message
    });
  }
});

/**
 * POST /check-and-run/:campaignId - Auto-trigger campaign
 * Uses lifecycle controller with atomic locking
 */
router.post('/check-and-run/:campaignId', async (req, res) => {
  try {
    const { campaignId } = req.params;
    const { webhookSecret } = req.body;

    console.log(`[v4] 🔍 Check-and-run endpoint called for campaign ${campaignId}`);

    // Call the internal function from lifecycle controller
    const result = await checkAndRunCampaignInternal(campaignId, { webhookSecret });

    if (result.success) {
      res.status(200).json({
        ...result,
        version: "v4"
      });
    } else {
      res.status(400).json({
        ...result,
        version: "v4"
      });
    }
  } catch (error) {
    console.error('[v4] ❌ Error in check-and-run:', error);
    res.status(500).json({
      error: 'Failed to check and run campaign',
      details: error.message,
      campaignId: req.params.campaignId,
      version: "v4"
    });
  }
});

/**
 * GET /quota/:email - Get quota for specific Gmail account
 * Uses Gmail management service
 */
router.get("/quota/:email", async (req, res) => {
  try {
    const { email } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    
    if (!email) {
      return res.status(400).json({ error: "Email parameter is required" });
    }

    const quotaInfo = await getQuotaForEmail(email, userUid);

    res.json({
      ...quotaInfo,
      version: "v4"
    });
  } catch (error) {
    console.error("[v4] ❌ Error fetching quota:", error);
    res.status(500).json({
      error: "Failed to fetch quota",
      details: error.message,
      email: req.params.email
    });
  }
});

/**
 * GET /quota-status - Get quota status for all user's Gmail accounts
 * Uses Gmail management service
 */
router.get("/quota-status", async (req, res) => {
  try {
    const userUid = req.user.uid || await getUserUid(req.user.email);
    
    const quotaStatuses = await getQuotaStatusForAllAccounts(userUid);

    res.json({
      accounts: quotaStatuses,
      count: quotaStatuses.length,
      version: "v4"
    });
  } catch (error) {
    console.error("[v4] ❌ Error fetching quota status:", error);
    res.status(500).json({
      error: "Failed to fetch quota status",
      details: error.message
    });
  }
});

/**
 * POST /preview-spintax - Preview spintax variations
 * Uses spintax v2 engine
 */
router.post("/preview-spintax", async (req, res) => {
  try {
    const { template, count = 5 } = req.body;

    if (!template) {
      return res.status(400).json({
        error: "Template is required",
        message: "Please provide a spintax template to preview"
      });
    }

    // Validate spintax syntax
    const validation = validateForCampaign(template);
    if (!validation.valid) {
      return res.status(400).json({
        error: "Invalid spintax syntax",
        message: validation.error,
        details: validation.details
      });
    }

    // Generate variations
    const result = convertAndGenerate(template, { count: Math.min(count, 20) });

    res.json({
      success: true,
      variations: result.variations,
      count: result.variations.length,
      metadata: result.metadata,
      version: "v4"
    });
  } catch (error) {
    console.error("[v4] ❌ Error previewing spintax:", error);
    res.status(400).json({
      error: "Failed to preview spintax",
      details: error.message
    });
  }
});

/**
 * DELETE /:id - Delete campaign
 * Removes campaign and all associated data
 */
router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);

    const campaignRef = db.collection("campaigns").doc(id);
    const campaignDoc = await campaignRef.get();

    if (!campaignDoc.exists) {
      return res.status(404).json({
        error: "Campaign not found",
        campaignId: id
      });
    }

    const campaign = campaignDoc.data();

    // Verify user owns this campaign
    if (campaign.userId !== userUid) {
      return res.status(403).json({
        error: "Access denied",
        message: "You do not have permission to delete this campaign"
      });
    }

    // Delete campaign and sendLog subcollection
    const sendLogSnapshot = await campaignRef.collection('sendLog').get();
    const batch = db.batch();
    
    sendLogSnapshot.docs.forEach(doc => {
      batch.delete(doc.ref);
    });
    
    batch.delete(campaignRef);
    await batch.commit();

    // Add audit log
    await addAuditLog(
      id,
      LOG_TYPES.DELETED,
      "Campaign deleted via v4 endpoint",
      {
        campaignName: campaign.name,
        status: campaign.status
      },
      SOURCES.USER,
      userUid
    );

    console.log(`[v4] ✅ Campaign ${id} deleted successfully`);

    res.status(200).json({
      success: true,
      message: "Campaign deleted successfully",
      campaignId: id,
      version: "v4"
    });
  } catch (error) {
    console.error(`[v4] ❌ Error deleting campaign ${req.params.id}:`, error);
    res.status(500).json({
      error: "Failed to delete campaign",
      details: error.message
    });
  }
});

/**
 * GET /:campaignId/progress - Get real-time campaign progress
 * Uses recipient processing service
 */
router.get("/:campaignId/progress", async (req, res) => {
  try {
    const { campaignId } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);

    // Verify campaign exists and user owns it
    const campaignRef = db.collection("campaigns").doc(campaignId);
    const campaignDoc = await campaignRef.get();

    if (!campaignDoc.exists) {
      return res.status(404).json({
        error: "Campaign not found",
        campaignId
      });
    }

    const campaign = campaignDoc.data();

    if (campaign.userId !== userUid) {
      return res.status(403).json({
        error: "Access denied",
        message: "You do not have permission to view this campaign's progress"
      });
    }

    // Calculate real-time progress
    const progressData = await calculateProgress(campaignId);

    res.json({
      ...progressData,
      campaignId,
      version: "v4"
    });
  } catch (error) {
    console.error(`[v4] ❌ Error fetching campaign progress ${req.params.campaignId}:`, error);
    res.status(500).json({
      error: "Failed to fetch campaign progress",
      details: error.message
    });
  }
});

// ==========================================
// ROUTE REGISTRATION & EXPORT
// ==========================================

module.exports = router;

// Log route summary
console.log('✅ [EmailCampaigns v4] Routes registered:');
console.log('  - GET / (list campaigns)');
console.log('  - GET /:campaignId (get campaign)');
console.log('  - POST / (create campaign)');
console.log('  - POST /run/:campaignId (run campaign)');
console.log('  - POST /check-and-run/:campaignId (auto-trigger)');
console.log('  - GET /quota/:email (get quota)');
console.log('  - GET /quota-status (get all quota status)');
console.log('  - POST /preview-spintax (preview spintax)');
console.log('  - DELETE /:id (delete campaign)');
console.log('  - GET /:campaignId/progress (get progress)');
console.log('📦 [EmailCampaigns v4] 10 critical routes available for testing');

