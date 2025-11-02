/**
 * SUBSCRIPTION VALIDATION MIDDLEWARE
 * 
 * Checks if user has an active subscription before allowing campaign run operations.
 * 
 * Phase 6B: Extracted from emailCampaigns.js (line 198-240) for unified endpoint usage
 * 
 * Usage:
 * router.post('/run/:id', authenticateToken, checkSubscription, async (req, res) => { ... });
 * 
 * Sets on req object:
 * - req.isSubscribed: boolean (true if active subscription)
 * - req.campaignUsage: number (campaigns run this period)
 * - req.usageReset: Date (when usage resets)
 * - req.subscriptionDocRef: Firestore DocumentReference
 */

const admin = require('firebase-admin');
const db = admin.firestore();

/**
 * Middleware to check user subscription status and campaign usage
 * Validates subscription type (unlimited_musician or agency_manager)
 * Automatically resets usage counter if reset period has passed
 * 
 * @param {Object} req - Express request object (requires req.user.email)
 * @param {Object} res - Express response object
 * @param {Function} next - Express next middleware function
 */
const checkSubscription = async (req, res, next) => {
  try {
    const userEmail = req.user.email;
    console.log(`🔐 [Subscription] Checking subscription for: ${userEmail}`);
    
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

      console.log(`🔐 [Subscription] User subscription status:`, {
        isActive,
        type: subscriptionData.subscriptionType,
        usage: req.campaignUsage,
        resetDate: req.usageReset
      });

      // ✅ Reset usage if needed (monthly reset)
      if (isActive && req.usageReset && now > req.usageReset) {
        console.log(`🔄 [Subscription] Resetting usage counter for ${userEmail}`);
        
        await subscriptionDocRef.update({
          campaignUsage: 0,
          usageReset: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000), // +30 days
        });

        req.campaignUsage = 0;
        req.usageReset = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
        
        console.log(`✅ [Subscription] Usage reset complete for ${userEmail}`);
      }

    } else {
      console.log(`⚠️ [Subscription] No subscription found for ${userEmail}`);
      req.isSubscribed = false;
      req.campaignUsage = 0;
      req.usageReset = null;
    }

    next();
  } catch (error) {
    console.error("❌ [Subscription] Error checking subscription status:", error);
    res.status(500).json({ 
      error: "Failed to check subscription status",
      details: error.message 
    });
  }
};

module.exports = { checkSubscription };

