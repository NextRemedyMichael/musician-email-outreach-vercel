/**
 * Gmail Accounts V2 API
 * 
 * ✅ PORTED FROM: AFC backend/routes/accounts-v2.js
 * Uses unified quota service for accurate Gmail quota tracking
 * 
 * Key Features:
 * - Fetches authorized Gmail accounts from userTokens collection
 * - Calculates remaining quota using quotaService.calculateRemainingQuotaFromSendLog()
 * - Returns account list with quota information for dropdown display
 * 
 * @route GET /api/accounts-v2/current - Get current user's Gmail accounts with quota
 */

const express = require("express");
const db = require("../db/connect"); // MEO uses db/connect, not config/firebaseAdmin
const admin = require("firebase-admin");
const quotaService = require("../utils/quotaService");
const { getCachedQuota } = require("../utils/quotaCache"); // ✅ Phase 2: Quota caching
const router = express.Router();

/**
 * Get Gmail accounts for current user (v2)
 * 
 * @returns {Object} { success, email, accounts: [{ email, quotaRemaining, isAuthorized, ... }] }
 */
router.get("/current", async (req, res) => {
  try {
    const userId = req.user.uid;
    const userEmail = req.user.email;

    console.log("🔍 Gmail v2 - Fetching accounts for user:", userId);

    const userRef = db.collection("userTokens").doc(userId);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      console.log("📝 Gmail v2 - User document not found, creating empty document");
      await userRef.set({ 
        email: userEmail, 
        accounts: [] 
      });
      return res.json({ 
        success: true,
        email: userEmail, 
        accounts: [] 
      });
    }

    const userData = userDoc.data();
    const accounts = Array.isArray(userData.accounts) ? userData.accounts : [];

    // Filter out unauthorized accounts
    const authorizedAccounts = accounts
      .filter(acc => acc.isAuthorized !== false);

    // ✅ AFC PATTERN: Direct quota calculation WITHOUT caching (matches AFC exactly)
    // No cache = no cache stampede, no GC overhead, instant response
    const accountsWithQuota = await Promise.all(authorizedAccounts.map(async account => {
      // ✅ Phase 2: Use cached quota (60s TTL, reduces Firestore reads)
      const result = await getCachedQuota(account.email);
      const remainingQuota = result.remaining;
      
      return {
        email: account.email,
        addedAt: account.addedAt,
        isAuthorized: account.isAuthorized,
        lastRefreshed: account.lastRefreshed,
        scopes: account.scopes || [],
        quotaRemaining: remainingQuota,
        // Legacy field for backward compatibility
        remainingQuota: remainingQuota
      };
    }));

    console.log("✅ Gmail v2 - Found accounts:", accountsWithQuota.length);

    res.json({
      success: true,
      email: userEmail,
      accounts: accountsWithQuota
    });

  } catch (error) {
    console.error("❌ Gmail v2 - Error fetching accounts:", error);
    res.status(500).json({
      success: false,
      error: "Failed to fetch Gmail accounts",
      details: error.message
    });
  }
});

/**
 * Remove Gmail account (v2)
 * 
 * @body { email: string }
 * @returns {Object} { success, message, accountCount }
 */
const removeGmailAccount = async (req, res) => {
  try {
    const { email } = req.body;
    const userId = req.user.uid;

    if (!email) {
      return res.status(400).json({
        success: false,
        error: "Email parameter is required"
      });
    }

    console.log("🗑️ Gmail v2 - Removing account:", email, "for user:", userId);

    const userRef = db.collection("userTokens").doc(userId);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return res.status(404).json({
        success: false,
        error: "User document not found"
      });
    }

    const userData = userDoc.data();
    const accounts = userData.accounts || [];

    // Remove the account
    const updatedAccounts = accounts.filter(acc => acc.email !== email);

    if (updatedAccounts.length === accounts.length) {
      return res.status(404).json({
        success: false,
        error: "Gmail account not found"
      });
    }

    await userRef.update({ accounts: updatedAccounts });

    console.log("✅ Gmail v2 - Account removed successfully");

    res.json({
      success: true,
      message: "Gmail account removed successfully",
      accountCount: updatedAccounts.length
    });

  } catch (error) {
    console.error("❌ Gmail v2 - Error removing account:", error);
    res.status(500).json({
      success: false,
      error: "Failed to remove Gmail account",
      details: error.message
    });
  }
};

/**
 * Update Gmail account authorization status (v2)
 * 
 * @body { email: string, isAuthorized: boolean }
 * @returns {Object} { success, message }
 */
router.post("/update-authorization", async (req, res) => {
  try {
    const { email, isAuthorized } = req.body;
    const userId = req.user.uid;

    if (!email || typeof isAuthorized !== 'boolean') {
      return res.status(400).json({
        success: false,
        error: "Email and isAuthorized (boolean) parameters are required"
      });
    }

    console.log("🔄 Gmail v2 - Updating authorization for:", email, "to:", isAuthorized);

    const userRef = db.collection("userTokens").doc(userId);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return res.status(404).json({
        success: false,
        error: "User document not found"
      });
    }

    const userData = userDoc.data();
    const accounts = userData.accounts || [];

    // Update the account
    const updatedAccounts = accounts.map(acc => {
      if (acc.email === email) {
        return { ...acc, isAuthorized };
      }
      return acc;
    });

    const accountExists = accounts.some(acc => acc.email === email);
    if (!accountExists) {
      return res.status(404).json({
        success: false,
        error: "Gmail account not found"
      });
    }

    await userRef.update({ accounts: updatedAccounts });

    console.log("✅ Gmail v2 - Authorization updated successfully");

    res.json({
      success: true,
      message: "Gmail account authorization updated successfully"
    });

  } catch (error) {
    console.error("❌ Gmail v2 - Error updating authorization:", error);
    res.status(500).json({
      success: false,
      error: "Failed to update Gmail account authorization",
      details: error.message
    });
  }
});

/**
 * Get Gmail account details (v2)
 * 
 * @param {string} email - Gmail account email
 * @returns {Object} { success, account: {...} }
 */
router.get("/:email", async (req, res) => {
  try {
    const { email } = req.params;
    const userId = req.user.uid;

    console.log("🔍 Gmail v2 - Getting account details for:", email);

    const userRef = db.collection("userTokens").doc(userId);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      return res.status(404).json({
        success: false,
        error: "User document not found"
      });
    }

    const userData = userDoc.data();
    const accounts = userData.accounts || [];
    const account = accounts.find(acc => acc.email === email);

    if (!account) {
      return res.status(404).json({
        success: false,
        error: "Gmail account not found"
      });
    }

    // Return account details (excluding sensitive tokens)
    const accountDetails = {
      email: account.email,
      isAuthorized: account.isAuthorized,
      addedAt: account.addedAt,
      lastRefreshed: account.lastRefreshed,
      scopes: account.scopes || [],
      tokenExpiry: account.tokenExpiry
    };

    res.json({
      success: true,
      account: accountDetails
    });

  } catch (error) {
    console.error("❌ Gmail v2 - Error getting account details:", error);
    res.status(500).json({
      success: false,
      error: "Failed to get Gmail account details",
      details: error.message
    });
  }
});

// Register both routes for backward compatibility
router.post("/remove", removeGmailAccount);
router.post("/remove-gmail-account", removeGmailAccount);

module.exports = router;

