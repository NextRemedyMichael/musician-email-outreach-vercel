/**
 * Email Campaigns Controller
 * 
 * Extracted from emailCampaigns.js as part of Phase 3 refactor
 * Contains business logic for campaign CRUD operations
 * 
 * Phase 3 Strategy: Extract business logic, leave routes as thin wrappers
 */

const admin = require('firebase-admin');
const db = require("../db/connect");
const { getUserUid } = require("../middlewares/authenticateToken");
const { validateCampaignCreation, validateCampaignUpdate } = require("../validators/campaignValidation");
const { addAuditLog, LOG_TYPES, SOURCES } = require("../utils/auditLogger");
const { CAMPAIGN_STATUS } = require("../constants/campaignStatus");
const { convertAndGenerate } = require("../core/spintax-v2/engine");
const { validateForCampaign } = require("../core/spintax-v2/validator");

// Feature flags
const USE_SPINTAX_V2 = true;
const SPINTAX_SUBJECT_ENABLED = process.env.SPINTAX_SUBJECT_ENABLED === 'true';

/**
 * Create a new campaign
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
async function createCampaign(req, res) {
  console.log("\n=== Creating Campaign Start ===");
  
  try {
    const userUid = req.user.uid || await getUserUid(req.user.email);

    // ✅ Phase 3: Use extracted validation module
    const validation = validateCampaignCreation(req.body);
    
    if (!validation.valid) {
      // Check if there's a spintax validation error (special handling)
      const spintaxError = validation.errors.find(e => e.type === 'spintax_validation');
      if (spintaxError) {
        return res.status(400).json({ 
          error: spintaxError.message,
          details: spintaxError.details,
          errors: spintaxError.errors,
          warnings: spintaxError.warnings
        });
      }
      
      // Regular validation errors
      return res.status(400).json({ 
        error: validation.errors.length === 1 ? validation.errors[0] : 'Multiple validation errors',
        errors: validation.errors 
      });
    }

    // Extract normalized data from validation
    const {
      emailSubject: emailSubjectValue,
      emailBody: emailBodyValue,
      contentVariations: finalContentVariations,
      searchTerm,
      contactTier,
      gmailAccount,
      amount
    } = validation.normalizedData;

    console.log("📊 ContentVariations processing:", {
      providedVariations: req.body.contentVariations ? req.body.contentVariations.length : 0,
      finalVariations: finalContentVariations.length,
      usingProvidedVariations: !!(req.body.contentVariations && Array.isArray(req.body.contentVariations) && req.body.contentVariations.length > 0),
      spintaxVersion: 'v2',
      validated: finalContentVariations.length > 0
    });

    // Build campaign data object
    const campaignData = {
      emailSubject: emailSubjectValue,
      emailBody: emailBodyValue,
      contentVariations: finalContentVariations,
      recipients: [],
      sentRecipients: [],
      logs: [],
      userId: userUid,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      status: "draft",
      searchTerm: searchTerm || "",
      contactTier: contactTier || "500",
      amount: amount,
      gmailAccount: gmailAccount || "",
      pendingCount: 0,
      sentCount: 0,
      percentComplete: 0,
      recipientsCount: 0,
      totalRecipients: 0,
      lastSent: null,
      paymentStatus: "pending"
    };

    // Create campaign in Firestore
    const campaignRef = await db.collection("campaigns").add(campaignData);
    const campaignId = campaignRef.id;

    console.log(`✅ Campaign created: ${campaignId}`);

    // Audit log
    await addAuditLog({
      userId: userUid,
      logType: LOG_TYPES.CAMPAIGN_CREATED,
      source: SOURCES.API,
      metadata: {
        campaignId,
        contactTier,
        gmailAccount,
        hasContentVariations: finalContentVariations.length > 0
      }
    });

    return res.status(201).json({
      message: "Campaign created successfully",
      campaignId,
      campaign: {
        id: campaignId,
        ...campaignData,
        createdAt: new Date().toISOString()
      }
    });

  } catch (error) {
    console.error("❌ Error creating campaign:", error);
    return res.status(500).json({
      error: "Failed to create campaign",
      message: error.message
    });
  }
}

/**
 * Delete a campaign
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
async function deleteCampaign(req, res) {
  const { id } = req.params;
  console.log(`\n=== Deleting Campaign: ${id} ===`);

  try {
    const userUid = req.user.uid || await getUserUid(req.user.email);

    // Check if campaign exists and belongs to user
    const campaignRef = db.collection("campaigns").doc(id);
    const campaignSnap = await campaignRef.get();

    if (!campaignSnap.exists) {
      return res.status(404).json({ error: "Campaign not found" });
    }

    const campaignData = campaignSnap.data();
    if (campaignData.userId !== userUid) {
      return res.status(403).json({ error: "Unauthorized to delete this campaign" });
    }

    // Delete the campaign
    await campaignRef.delete();

    console.log(`✅ Campaign ${id} deleted successfully`);

    // Audit log
    await addAuditLog({
      userId: userUid,
      logType: LOG_TYPES.CAMPAIGN_DELETED,
      source: SOURCES.API,
      metadata: {
        campaignId: id,
        campaignStatus: campaignData.status
      }
    });

    return res.status(200).json({
      message: "Campaign deleted successfully",
      campaignId: id
    });

  } catch (error) {
    console.error(`❌ Error deleting campaign ${id}:`, error);
    return res.status(500).json({
      error: "Failed to delete campaign",
      message: error.message
    });
  }
}

/**
 * Update a campaign
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
async function updateCampaign(req, res) {
  const { id } = req.params;
  console.log(`\n=== Updating Campaign: ${id} ===`);

  try {
    const userUid = req.user.uid || await getUserUid(req.user.email);

    // Validate update data
    const validation = validateCampaignUpdate(req.body);
    if (!validation.valid) {
      return res.status(400).json({
        error: 'Validation failed',
        errors: validation.errors
      });
    }

    // Check if campaign exists and belongs to user
    const campaignRef = db.collection("campaigns").doc(id);
    const campaignSnap = await campaignRef.get();

    if (!campaignSnap.exists) {
      return res.status(404).json({ error: "Campaign not found" });
    }

    const campaignData = campaignSnap.data();
    if (campaignData.userId !== userUid) {
      return res.status(403).json({ error: "Unauthorized to update this campaign" });
    }

    // Build update object (only include fields that are provided)
    const updateData = {
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    };

    if (req.body.emailSubject !== undefined) updateData.emailSubject = req.body.emailSubject;
    if (req.body.emailBody !== undefined) updateData.emailBody = req.body.emailBody;
    if (req.body.status !== undefined) updateData.status = req.body.status;
    if (req.body.contentVariations !== undefined) updateData.contentVariations = req.body.contentVariations;

    // Update the campaign
    await campaignRef.update(updateData);

    console.log(`✅ Campaign ${id} updated successfully`);

    // Audit log
    await addAuditLog({
      userId: userUid,
      logType: LOG_TYPES.CAMPAIGN_UPDATED,
      source: SOURCES.API,
      metadata: {
        campaignId: id,
        updatedFields: Object.keys(updateData)
      }
    });

    return res.status(200).json({
      message: "Campaign updated successfully",
      campaignId: id
    });

  } catch (error) {
    console.error(`❌ Error updating campaign ${id}:`, error);
    return res.status(500).json({
      error: "Failed to update campaign",
      message: error.message
    });
  }
}

/**
 * Get campaign by ID
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
async function getCampaign(req, res) {
  const { id } = req.params;

  try {
    const userUid = req.user.uid || await getUserUid(req.user.email);

    const campaignRef = db.collection("campaigns").doc(id);
    const campaignSnap = await campaignRef.get();

    if (!campaignSnap.exists) {
      return res.status(404).json({ error: "Campaign not found" });
    }

    const campaignData = campaignSnap.data();
    
    // Check authorization
    if (campaignData.userId !== userUid) {
      return res.status(403).json({ error: "Unauthorized" });
    }

    return res.status(200).json({
      id: campaignSnap.id,
      ...campaignData
    });

  } catch (error) {
    console.error(`❌ Error fetching campaign ${id}:`, error);
    return res.status(500).json({
      error: "Failed to fetch campaign",
      message: error.message
    });
  }
}

/**
 * List campaigns for a user
 * @param {Object} req - Express request object
 * @param {Object} res - Express response object
 */
async function listCampaigns(req, res) {
  try {
    const userUid = req.user.uid || await getUserUid(req.user.email);

    const campaignsSnapshot = await db
      .collection("campaigns")
      .where("userId", "==", userUid)
      .orderBy("createdAt", "desc")
      .get();

    const campaigns = [];
    campaignsSnapshot.forEach(doc => {
      campaigns.push({
        id: doc.id,
        ...doc.data()
      });
    });

    return res.status(200).json({
      campaigns,
      total: campaigns.length
    });

  } catch (error) {
    console.error("❌ Error listing campaigns:", error);
    return res.status(500).json({
      error: "Failed to list campaigns",
      message: error.message
    });
  }
}

module.exports = {
  createCampaign,
  deleteCampaign,
  updateCampaign,
  getCampaign,
  listCampaigns
};

