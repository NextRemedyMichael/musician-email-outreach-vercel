const express = require("express");
const router = express.Router();
const db = require("../db/connect"); // Firestore connection
const { authenticateToken, getUserUid } = require("../middlewares/authenticateToken"); // Middleware to verify JWT
// ✅ PHASE 1: Quota counter system for efficient daily quota tracking
const { getDailyQuotaHybrid } = require("../utils/quotaCounter");

// ✅ PHASE 1: Hybrid quota function - uses quota counter with sendLog fallback
async function calculateRemainingQuota(gmailEmail, userUid) {
  try {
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

// Get current Gmail account info (Protected Route)
router.get("/current", async (req, res) => {
  try {
    const userEmail = req.user.email;
    res.json({ email: userEmail });
  } catch (error) {
    console.error("❌ Error getting current account:", error);
    res.status(500).json({ error: "Failed to get current account information" });
  }
});

// ✅ Update Gmail account token (Protected Route)
router.post("/update-token", async (req, res) => {
  try {
    const { token } = req.body;
    const userEmail = req.user.email;

    if (!token || !userEmail) {
      return res.status(400).json({ error: "Token and user email are required" });
    }

    // Get user UID
    const userUid = req.user.uid || await getUserUid(userEmail);
    const userDoc = db.collection("userTokens").doc(userUid);

    await userDoc.set(
      {
        googleToken: token,
        lastUpdated: new Date(),
      },
      { merge: true } // ✅ Prevents Firestore write errors if doc doesn't exist
    );

    res.json({ message: "Token updated successfully" });
  } catch (error) {
    console.error("❌ Error updating token:", error);
    res.status(500).json({ error: "Failed to update account token" });
  }
});

// ✅ Update Gmail session (Ensure document exists before updating)
router.post("/update-session", async (req, res) => {
  try {
    console.log("🔄 Received update-session request:", req.body);
    const { email, googleToken } = req.body;

    if (!email || !googleToken) {
      console.log("⚠️ Missing required fields:", { email: !!email, googleToken: !!googleToken });
      return res.status(400).json({ error: "Email and token are required" });
    }

    // Find user UID from email
    const userUid = await getUserUid(email);
    const userDoc = db.collection("userTokens").doc(userUid);
    await userDoc.set(
      {
        email: email,
        googleToken: googleToken,
        lastUpdated: new Date(),
      },
      { merge: true } // ✅ Merges data instead of overwriting
    );

    console.log("✅ Session updated successfully for:", email);
    res.json({ message: "Session updated successfully" });
  } catch (error) {
    console.error("❌ Error in update-session:", error);
    res.status(500).json({ error: "Failed to update session", details: error.message });
  }
});

// ✅ Get Gmail accounts (Ensure Firestore data exists)
router.get("/gmail", async (req, res) => {
  try {
    console.log("🔍 Fetching Gmail accounts for:", req.user.email);

    // Get user UID with better error handling
    let userUid;
    try {
      userUid = req.user.uid || await getUserUid(req.user.email);
    } catch (uidError) {
      console.error("❌ Failed to get user UID:", uidError);
      return res.status(400).json({ 
        error: "Failed to identify user",
        accounts: []
      });
    }

    const userRef = db.collection("userTokens").doc(userUid);
    const userDoc = await userRef.get();

    if (!userDoc.exists) {
      console.log("⚠️ User tokens not found for UID:", userUid);
      // Create empty document structure for new users
      await userRef.set({
        accounts: [],
        createdAt: new Date(),
        email: req.user.email
      });
      return res.json({ 
        accounts: [],
        debug: { userUid, message: "New user - created empty account structure" }
      });
    }

    const userData = userDoc.data();
    const userAccounts = Array.isArray(userData.accounts) ? userData.accounts : [];

    // ✅ FIX: Make quota calculation optional for fast initial fetch
    // Query parameter: ?includeQuota=false for instant response (100ms vs 500-3000ms)
    const includeQuota = req.query.includeQuota !== 'false'; // Default true for backwards compatibility
    
    if (includeQuota) {
      // Full fetch with quota calculation (slower but complete)
      console.log("📊 Calculating quotas for", userAccounts.length, "accounts (slow mode)");
      const accountsWithQuota = await Promise.all(userAccounts.map(async account => {
        const remainingQuota = await calculateRemainingQuota(account.email, userUid);
        
        return {
          ...account,
          remainingQuota,
          isAuthorized: !!account.accessToken
        };
      }));

      console.log("✅ Found accounts for user:", req.user.email, accountsWithQuota.length, "(with quotas)");
      res.json({ 
        accounts: accountsWithQuota,
        debug: { userUid, totalAccounts: accountsWithQuota.length, mode: 'full' }
      });
    } else {
      // ✅ Fast fetch without quota calculation (instant! 8-34x faster)
      console.log("⚡ Fast fetch mode: Skipping quota calculation for", userAccounts.length, "accounts");
      const accountsBasic = userAccounts.map(account => ({
        ...account,
        remainingQuota: 40, // Placeholder - will be updated by lazy loading if needed
        isAuthorized: !!account.accessToken
      }));

      console.log("✅ Found accounts for user:", req.user.email, accountsBasic.length, "(fast mode)");
      res.json({ 
        accounts: accountsBasic,
        debug: { userUid, totalAccounts: accountsBasic.length, mode: 'fast' }
      });
    }
  } catch (error) {
    console.error("❌ Error getting Gmail accounts:", error);
    res.status(500).json({ 
      error: "Failed to get Gmail accounts",
      details: error.message,
      accounts: []
    });
  }
});

module.exports = router;
