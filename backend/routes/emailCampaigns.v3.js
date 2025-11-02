/**
 * Email Campaigns Routes v3 - Phase 3 Refactored
 * 
 * Clean, modular route handlers using extracted:
 * - validators/campaignValidation
 * - controllers/emailCampaignsController  
 * - services/campaignDataService
 * 
 * This file demonstrates the Phase 3 refactor architecture.
 * Routes are thin wrappers that delegate to controllers.
 */

const express = require("express");
const router = express.Router();

// Phase 3: Use extracted modules
const {
  createCampaign,
  deleteCampaign,
  updateCampaign,
  getCampaign,
  listCampaigns
} = require("../controllers/emailCampaignsController");

console.log('✅ Phase 3: Email Campaigns v3 routes loaded (using extracted modules)');

// ==========================================
// CAMPAIGN CRUD ROUTES (Phase 3 Refactored)
// ==========================================

/**
 * POST /api/email-campaigns/v3
 * Create a new campaign
 */
router.post("/", createCampaign);

/**
 * GET /api/email-campaigns/v3
 * List all campaigns for authenticated user
 */
router.get("/", listCampaigns);

/**
 * GET /api/email-campaigns/v3/:id
 * Get single campaign by ID
 */
router.get("/:id", getCampaign);

/**
 * PUT /api/email-campaigns/v3/:id
 * Update campaign
 */
router.put("/:id", updateCampaign);

/**
 * DELETE /api/email-campaigns/v3/:id
 * Delete campaign
 */
router.delete("/:id", deleteCampaign);

// ==========================================
// HEALTH CHECK
// ==========================================

/**
 * GET /api/email-campaigns/v3/health
 * Health check endpoint
 */
router.get("/health", (req, res) => {
  res.status(200).json({
    status: "healthy",
    version: "3.0",
    architecture: "phase3-refactored",
    modules: {
      validators: "campaignValidation",
      controllers: "emailCampaignsController",
      services: "campaignDataService"
    },
    message: "Phase 3 refactored endpoints active"
  });
});

module.exports = router;

