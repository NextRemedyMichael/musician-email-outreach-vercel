const express = require("express");
const bodyParser = require("body-parser");
const cors = require("cors");
const session = require("express-session");
const passport = require("passport");
require('dotenv').config(); // ✅ FIX: Use default .env path
const jwt = require('jsonwebtoken');
const axios = require('axios');
const helmet = require('helmet');

const db = require("./db/connect"); // Firestore connection
const authRoutes = require("./routes/auth");
const profileRoutes = require("./routes/profile");
const paymentRoutes = require("./routes/paymentPage");
// ✅ Phase 3 Cleanup: Keep helper functions for internal use (webhooks), remove HTTP routes
const { router: emailCampaignsRouter, ensureCampaignListener, runCampaignWithRecipients, checkAndRunCampaignInternal, startEmailSendingProcess } = require("./routes/emailCampaigns");
const { addAuditLog, LOG_TYPES, SOURCES } = require("./utils/auditLogger");
const venuesRouter = require("./routes/venues");
const citiesRoutes = require("./routes/cities");
const accountsRoutes = require("./routes/accounts");
const accountsV2Routes = require("./routes/accounts-v2"); // ✅ AFC V2 Gmail accounts with quota
const subscribeRoutes = require("./routes/subscribepage");
// ✅ Phase 6C: Unified campaign data endpoint (single source of truth)
const campaignDataRoutes = require("./routes/campaignData");
// ✅ Phase 6A: Analytics API (pre-aggregated metrics)
const analyticsRoutes = require("./routes/analytics");
// ✅ Phase 7: Health check routes (Hardening)
const healthRoutes = require("./routes/health");
// ✅ Phase 3 Cleanup: Cache statistics monitoring endpoint
const cacheStatsRoutes = require("./routes/cacheStats");

// Helper function to calculate emails sent today using sendLog (unified approach)
async function calculateDailyEmailsSentForServer(gmailAccount, userUid, userEmail) {
  try {
    // Calculate emails sent today from sendLog
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    // ✅ OPTIMIZED: Use composite index (gmailAccount + sentAt) then filter status in-memory
    const snapshot = await db
      .collectionGroup("sendLog")
      .where("gmailAccount", "==", gmailAccount)
      .where("sentAt", ">=", today.getTime())
      .get();

    // ✅ Filter by status in memory (fast for ~40 emails/day per account)
    const sentEmails = snapshot.docs.filter(
      doc => doc.data().status === 'sent'
    );

    const emailsSentToday = sentEmails.length;
    
    console.log(`📊 Server quota calculation for ${gmailAccount}: ${emailsSentToday} sent today`);
    return emailsSentToday;
  } catch (error) {
    console.error(`❌ Server error calculating daily emails for ${gmailAccount}:`, error);
    return 0;
  }
}

const app = express();

// Middleware
app.use(bodyParser.json());

// ✅ CORS configuration - support multiple production domains + development
const allowedOrigins = [
  'http://localhost:3000',                     // Development
  'https://app.venues.nextremedy.net',         // Production frontend
  'https://api.venues.nextremedy.net',         // Production API (self-reference)
  'https://venues.nextremedy.net',             // Additional production domain
  process.env.FRONTEND_URL                     // Environment override
].filter(Boolean);  // Remove undefined values

console.log('🔒 CORS: Allowed origins:', allowedOrigins);

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept']
}));

// ✅ Handle OPTIONS preflight requests explicitly
app.options('*', cors());

// Security headers
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  crossOriginOpenerPolicy: { policy: "unsafe-none" }
}));

// JWT Secret check
if (!process.env.JWT_SECRET) {
  console.error("JWT_SECRET is not set in environment variables!");
  process.exit(1);
}

// Only in development, disable CSP
if (process.env.NODE_ENV !== 'production') {
  app.use(helmet.contentSecurityPolicy({
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'", "'unsafe-eval'"],
      connectSrc: ["'self'"],
      styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", "data:", "https:"],
    },
  }));
}

// Session middleware for Passport
app.use(
  session({
    secret: process.env.SESSION_SECRET || "default_secret",
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      maxAge: 24 * 60 * 60 * 1000 // 24 hours
    }
  })
);

// Initialize Passport
app.use(passport.initialize());
app.use(passport.session());

// Import the improved authentication middleware
const { authenticateToken } = require("./middlewares/authenticateToken");

// Middleware to check subscription status
const checkSubscription = async (req, res, next) => {
  try {
    const userEmail = req.user.email;
    const subscriptionRef = db.collection("users").where("email", "==", userEmail);
    const subscriptionSnapshot = await subscriptionRef.get();

    if (!subscriptionSnapshot.empty) {
      const subscriptionData = subscriptionSnapshot.docs[0].data();
      if (subscriptionData.subscriptionStatus === "active" && 
          subscriptionData.subscriptionType === "unlimited_plan" &&
          new Date(subscriptionData.endDate.toDate()) > new Date()) {
        req.isSubscribed = true;
      } else {
        req.isSubscribed = false;
      }
    } else {
      req.isSubscribed = false;
    }

    next();
  } catch (error) {
    console.error("Error checking subscription status:", error);
    res.status(500).json({ error: "Failed to check subscription status" });
  }
};


// ✅ Routes
app.use("/api/auth", authRoutes);
app.use("/api/profile", authenticateToken, profileRoutes);
app.use("/api/payment", authenticateToken, paymentRoutes);
app.use("/api/email-campaigns", authenticateToken, emailCampaignsRouter); // ✅ Email campaigns router (for testing)
app.use("/api/venues", authenticateToken, venuesRouter);
app.use("/api/cities", authenticateToken, citiesRoutes);
app.use("/api/accounts", authenticateToken, accountsRoutes);
app.use("/api/accounts-v2", authenticateToken, accountsV2Routes);
app.use("/api/campaign-data", authenticateToken, campaignDataRoutes); // ✅ Unified campaign endpoint
app.use("/api/analytics", authenticateToken, analyticsRoutes);
app.use("/api/health", healthRoutes); // Auth handled inside route
app.use("/api/cache", cacheStatsRoutes); // ✅ Phase 3: Cache monitoring (dev/admin only)
app.use("/api/subscribe", authenticateToken, subscribeRoutes);

// ✅ Webhook and tracking endpoints (no authentication required)
// Email open tracking pixel
app.get("/api/track-open", async (req, res) => {
  try {
    const { campaignId, recipient } = req.query;

    if (!campaignId || !recipient) {
      return res.status(400).send("Invalid tracking parameters.");
    }

    // ✅ FIXED: Store tracking data in both collections for consistency
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let source = 'campaigns';
    
    if (!campaignDoc.exists) {
      // ✅ CLEAN: Campaign not found in campaigns/ collection
      console.warn(`⚠️ Campaign ${campaignId} not found in campaigns collection for tracking`);
      return res.status(404).send('Campaign not found');
    }
    
    if (campaignDoc.exists) {
      // Store tracking data in the same collection as the campaign
      const trackingRef = campaignRef.collection("opens").doc(recipient);
      const trackingDoc = await trackingRef.get();

      if (!trackingDoc.exists) {
        // ✅ First-time open - update both tracking record and campaign metrics
        await trackingRef.set({ 
          openedAt: new Date(),
          campaignId: campaignId,
          recipient: recipient
        });

        await campaignRef.update({
          openedCount: admin.firestore.FieldValue.increment(1),
        });
      }
    } else {
      console.warn(`⚠️ Campaign ${campaignId} not found in either collection for open tracking`);
    }

    // ✅ Serve transparent 1x1 PNG pixel
    res.set("Content-Type", "image/png");
    res.status(200).send(
      Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAAD91JpzAAAAEElEQVR4nGNgYGBgAAAABQABDQottAAAAABJRU5ErkJggg==",
        "base64"
      )
    );
  } catch (error) {
    console.error("❌ Error tracking open:", error);
    res.status(500).send("Error tracking open.");
  }
});

// Response tracking for Make.com webhooks
app.post("/api/track-response/:campaignId", async (req, res) => {
  try {
    const { campaignId } = req.params;
    const { recipient, responseType, content } = req.body;

    if (!campaignId || !recipient || !responseType) {
      return res.status(400).json({ error: "Missing required parameters" });
    }

    // ✅ FIXED: Update campaign metrics in both collections
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    
    if (!campaignDoc.exists) {
      // ✅ CLEAN: Campaign not found in campaigns/ collection
      console.warn(`⚠️ Campaign ${campaignId} not found in campaigns collection for response tracking`);
      return res.status(404).json({ error: 'Campaign not found' });
    }
    
    if (campaignDoc.exists) {
      // Update campaign metrics
      await campaignRef.update({
        responses: admin.firestore.FieldValue.increment(1),
        "metrics.responses": admin.firestore.FieldValue.arrayUnion({
          recipient,
          responseType,
          content,
          sentAt: new Date()
        })
      });
    } else {
      console.warn(`⚠️ Campaign ${campaignId} not found in either collection for response tracking`);
      return res.status(404).json({ error: "Campaign not found" });
    }

    res.json({ message: "Response tracked successfully" });
  } catch (error) {
    console.error('Error tracking response:', error);
    res.status(500).json({ error: "Failed to track response" });
  }
});
app.post("/api/stripe/webhook", bodyParser.raw({ type: "application/json" }), async (req, res) => {
  const sig = req.headers["stripe-signature"];
  const endpointSecret = process.env.STRIPE_WEBHOOK_SECRET;

  let event;

  try {
    const stripe = require('stripe')(process.env.STRIPE_SECRET_KEY);
    event = stripe.webhooks.constructEvent(req.body, sig, endpointSecret);

    if (event.type === "payment_intent.succeeded") {
      const paymentIntent = event.data.object;
      const campaignId = paymentIntent.metadata.campaignId;
      const userUid = paymentIntent.metadata.userId; // Should be included in payment metadata

      if (!campaignId) {
        console.error("Campaign ID missing in payment metadata.");
        return res.status(400).json({ error: "Campaign ID missing in payment metadata." });
      }

      console.log(`💳 Processing payment success for campaign ${campaignId}, user ${userUid}`);

      // Try new campaigns collection first
      let campaignRef = db.collection("campaigns").doc(campaignId);
      let campaignDoc = await campaignRef.get();
      let updated = false;

      if (campaignDoc.exists) {
        const campaignData = campaignDoc.data();
        const updateData = {
          paymentStatus: "paid",
          status: "pending",
          paidAt: new Date()
        };
        
        // ✅ FIX: Initialize pendingRecipients and totalRecipients if recipients exist but these fields are missing
        if (Array.isArray(campaignData.recipients) && campaignData.recipients.length > 0) {
          if (!Array.isArray(campaignData.pendingRecipients) || campaignData.pendingRecipients.length === 0) {
            updateData.pendingRecipients = campaignData.recipients.slice(); // Clone the recipients array
            console.log(`🔧 Initializing pendingRecipients with ${campaignData.recipients.length} recipients`);
          }
          if (!campaignData.totalRecipients || campaignData.totalRecipients === 0) {
            updateData.totalRecipients = campaignData.recipients.length;
            updateData.progress = `0/${campaignData.recipients.length}`;
            updateData.percentComplete = 0;
            console.log(`🔧 Initializing totalRecipients to ${campaignData.recipients.length}`);
          }
        }
        
        await campaignRef.update(updateData);
        console.log(`✅ [STRIPE WEBHOOK] Campaign ${campaignId} marked as Paid & Pending`);
        console.log(`💳 [STRIPE WEBHOOK] Payment Status: ${campaignData.paymentStatus || 'pending'} → paid`);
        console.log(`📊 [STRIPE WEBHOOK] Campaign Status: ${campaignData.status || 'draft'} → pending`);
        updated = true;
        
        // ✅ Setup Firestore listener for this campaign (if not already exists)
        ensureCampaignListener(campaignId, 'campaigns');
        console.log(`🔍 Firestore listener ensured for campaign ${campaignId}`);
        
        // ✅ FIXED: Always trigger auto-run check after payment (regardless of recipients)
        console.log(`🚀 Campaign ${campaignId} payment completed, triggering auto-run check...`);
        
        try {
          // ✅ Phase 3 Cleanup: Use internal function instead of HTTP endpoint
          const runResult = await checkAndRunCampaignInternal(campaignId, {
            webhookSecret: process.env.WEBHOOK_SECRET
          });
          
          console.log(`✅ Auto-run check triggered for campaign ${campaignId}:`, runResult.message);
        } catch (autoRunError) {
          console.error(`❌ Auto-run check failed for campaign ${campaignId}:`, autoRunError.message);
        }
        
        // ✅ NEW: Trigger Apify Google Maps scraping (non-blocking)
        // This will populate recipients if they don't exist yet
        if (!campaignData.recipients || campaignData.recipients.length === 0) {
          console.log(`🔍 No recipients found, triggering Apify scraping for campaign ${campaignId}`);
          
          setImmediate(() => {
            try {
              const { startApifyForCampaignGoogleMaps } = require('./services/apifyService');
              startApifyForCampaignGoogleMaps(campaignId, campaignData);
            } catch (apifyError) {
              console.error(`❌ Apify trigger failed for campaign ${campaignId}:`, apifyError.message);
            }
          });
        } else {
          console.log(`✅ Campaign ${campaignId} already has ${campaignData.recipients.length} recipients, skipping Apify scraping`);
        }
      } else {
        // ✅ CLEAN: Campaign not found in campaigns/ collection
        campaignDoc = await campaignRef.get();

        if (campaignDoc.exists) {
          const campaignData = campaignDoc.data();
          const updateData = {
            paymentStatus: "paid",
            status: "pending",
            paidAt: new Date()
          };
          
          // ✅ FIX: Initialize pendingRecipients and totalRecipients if recipients exist but these fields are missing
          if (Array.isArray(campaignData.recipients) && campaignData.recipients.length > 0) {
            if (!Array.isArray(campaignData.pendingRecipients) || campaignData.pendingRecipients.length === 0) {
              updateData.pendingRecipients = campaignData.recipients.slice(); // Clone the recipients array
              console.log(`🔧 Initializing pendingRecipients with ${campaignData.recipients.length} recipients`);
            }
            if (!campaignData.totalRecipients || campaignData.totalRecipients === 0) {
              updateData.totalRecipients = campaignData.recipients.length;
              updateData.progress = `0/${campaignData.recipients.length}`;
              updateData.percentComplete = 0;
              console.log(`🔧 Initializing totalRecipients to ${campaignData.recipients.length}`);
            }
          }
          
          await campaignRef.update(updateData);
          console.log(`✅ Campaign ${campaignId} payment status updated to Paid and status to Pending (campaigns collection).`);
          updated = true;
          
          // ✅ Setup Firestore listener for this campaign (if not already exists)
          // ✅ CLEAN: Only campaigns/ listeners needed
          console.log(`🔍 Firestore listener ensured for campaign ${campaignId}`);
          
          // ✅ FIXED: Always trigger auto-run check after payment (legacy collection)
          console.log(`🚀 Campaign ${campaignId} payment completed, triggering auto-run check...`);
          
          try {
            // ✅ Phase 3 Cleanup: Use internal function instead of HTTP endpoint
            const runResult = await checkAndRunCampaignInternal(campaignId, {
              webhookSecret: process.env.WEBHOOK_SECRET
            });
            
            console.log(`✅ Auto-run check triggered for campaign ${campaignId}:`, runResult.message);
          } catch (autoRunError) {
            console.error(`❌ Auto-run check failed for campaign ${campaignId}:`, autoRunError.message);
          }
          
          // ✅ NEW: Trigger Apify Google Maps scraping (non-blocking) - legacy path
          if (!campaignData.recipients || campaignData.recipients.length === 0) {
            console.log(`🔍 No recipients found (legacy), triggering Apify scraping for campaign ${campaignId}`);
            
            setImmediate(() => {
              try {
                const { startApifyForCampaignGoogleMaps } = require('./services/apifyService');
                startApifyForCampaignGoogleMaps(campaignId, campaignData);
              } catch (apifyError) {
                console.error(`❌ Apify trigger failed for campaign ${campaignId}:`, apifyError.message);
              }
            });
          } else {
            console.log(`✅ Campaign ${campaignId} already has ${campaignData.recipients.length} recipients (legacy), skipping Apify scraping`);
          }
        }
      }

      if (!updated) {
        console.error(`❌ Campaign ${campaignId} not found in either collection.`);
      }
    }

    res.status(200).send("Event received");
  } catch (err) {
    console.error("Webhook signature verification failed:", err.message);
    res.status(400).send(`Webhook Error: ${err.message}`);
  }
});

// ✅ Cron endpoints (no authentication required)
app.post("/api/cron/resume-campaigns", async (req, res) => {
  try {
    // Verify cron secret if provided
    const cronSecret = req.headers['x-cron-secret'];
    if (process.env.CRON_SECRET && cronSecret !== process.env.CRON_SECRET) {
      return res.status(401).json({ error: "Invalid cron secret" });
    }

    console.log("🔄 Starting automatic campaign resume process...");
    
    // 🔧 Option 4 (Hybrid) Fix – Payment + Quota Full
    // Get all quota-paused campaigns (not manual pauses, if any exist in future)
    const pausedCampaignsSnapshot = await db
      .collection("campaigns")
      .where("status", "==", "running")
      .where("paused", "==", true)
      .where("pauseType", "==", "quota") // ✅ NEW: Only resume quota-paused campaigns
      .get();

    if (pausedCampaignsSnapshot.empty) {
      console.log("📝 No paused campaigns found");
      return res.json({ message: "No paused campaigns to resume", resumed: 0 });
    }

    let totalResumed = 0;
    const batch = db.batch();
    const resumedCampaigns = []; // ✅ Track which campaigns were actually resumed
    
    // Group campaigns by userId to check their Gmail quotas
    const campaignsByUser = {};
    pausedCampaignsSnapshot.forEach((doc) => {
      const data = doc.data();
      const userId = data.userId;
      if (!campaignsByUser[userId]) {
        campaignsByUser[userId] = [];
      }
      campaignsByUser[userId].push({ id: doc.id, data });
    });

    // Check quota for each user and resume their campaigns if quota is available
    for (const [userId, campaigns] of Object.entries(campaignsByUser)) {
      try {
        const userTokensDoc = await db.collection("userTokens").doc(userId).get();
        if (!userTokensDoc.exists) {
          console.log(`⚠️ No Gmail accounts found for user ${userId}`);
          continue;
        }

        const userData = userTokensDoc.data();
        const accounts = userData.accounts || [];
        const userEmail = userData.email || "";
        const now = new Date();
        
        // ✅ NEW: Check if any account has available quota using New Daily Quota system
        let hasAvailableQuota = false;
        for (const account of accounts) {
          // Use the same calculation as in the email campaigns route
          const dailyEmailsSent = await calculateDailyEmailsSentForServer(account.email, userId, userEmail);
          
          if (dailyEmailsSent < 40) {
            hasAvailableQuota = true;
            console.log(`✅ Account ${account.email} has available quota: ${dailyEmailsSent}/40 used`);
            break;
          } else {
            console.log(`❌ Account ${account.email} quota exhausted: ${dailyEmailsSent}/40 used`);
          }
        }

        if (hasAvailableQuota) {
          // Resume all paused campaigns for this user
          for (const campaign of campaigns) {
            const campaignRef = db.collection("campaigns").doc(campaign.id);
            // 🔧 Option 4 (Hybrid) Fix – Payment + Quota Full
            batch.update(campaignRef, { 
              paused: false,
              pauseType: null, // ✅ NEW: Clear pause type when resuming
              resumedAt: new Date(),
              pauseReason: null,
              autoResumedBy: "cron"
            });
            totalResumed++;
            resumedCampaigns.push({ id: campaign.id, status: campaign.data.status }); // ✅ Track resumed campaigns
            console.log(`✅ Resumed campaign ${campaign.id} for user ${userId} (pauseType: quota cleared)`);
          }
        } else {
          console.log(`⏳ No available quota for user ${userId}, keeping campaigns paused`);
        }
      } catch (error) {
        console.error(`❌ Error processing user ${userId}:`, error);
      }
    }

    if (totalResumed > 0) {
      await batch.commit();
      console.log(`🎉 Successfully resumed ${totalResumed} campaigns`);
      
      // ✅ Wait for Firestore to propagate changes
      await new Promise(resolve => setTimeout(resolve, 2000));
      console.log(`⏳ Waited 2s for Firestore propagation`);
      
      // ✅ CRITICAL: Restart the email sending process for each resumed campaign
      for (const campaign of resumedCampaigns) {
        try {
          console.log(`🚀 Restarting email process for campaign ${campaign.id} (status: ${campaign.status})...`);
          
          if (campaign.status === 'running') {
            // Campaign was paused mid-send, restart the email loop directly
            await startEmailSendingProcess(campaign.id);
          } else if (campaign.status === 'pending') {
            // Campaign never started, use check-and-run to initialize it
            await checkAndRunCampaignInternal(campaign.id);
          } else {
            console.log(`⚠️ Campaign ${campaign.id} has unexpected status: ${campaign.status}`);
          }
        } catch (restartError) {
          console.error(`❌ Error restarting campaign ${campaign.id}:`, restartError.message);
        }
      }
    }

    res.json({ 
      message: `Resumed ${totalResumed} paused campaigns`, 
      resumed: totalResumed,
      totalPausedFound: pausedCampaignsSnapshot.size
    });
  } catch (error) {
    console.error("❌ Error in cron resume process:", error);
    res.status(500).json({ error: "Failed to resume paused campaigns" });
  }
});

// Add /api/users/me endpoint
app.get("/api/users/me", authenticateToken, async (req, res) => {
  try {
    const userDoc = await db.collection("users").doc(req.user.email).get();
    if (!userDoc.exists) {
      return res.status(404).json({ error: "User not found" });
    }
    const userData = userDoc.data();
    res.json(userData);
  } catch (error) {
    console.error("Error fetching user data:", error);
    res.status(500).json({ error: "Failed to fetch user data" });
  }
});

// ✅ All email campaign routes moved to emailCampaigns.js router for better organization and dual-collection support



// Settings route
app.get("/api/settings", (req, res) => {
  try {
    res.json({
      settings: { emailNotifications: true, darkMode: false, language: "English" },
    });
  } catch (error) {
    console.error("Settings error:", error.message);
    res.status(500).json({ error: "Failed to fetch settings." });
  }
});

// Root route
app.get("/", (req, res) => {
  res.send("Backend is running.");
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error(err.stack);
  res.status(500).json({ error: 'Something went wrong!', message: err.message });
});

// ✅ DISABLED: Legacy campaign continuation logic replaced by new automation system
// This old logic used outdated status values and conflicted with the new lifecycle automation
const continuePendingCampaigns = async () => {
  try {
    console.log("⚠️ Legacy campaign continuation disabled - using new automation system");
    return; // Exit early - new system handles this via check-and-run endpoint
    
    // OLD LOGIC DISABLED:
    // console.log("🔄 Checking for campaigns with pending recipients...");
    // const today = new Date().toISOString().split('T')[0];
    // const campaignsSnapshot = await db
    // ✅ CLEAN: Removed legacy collection reference
    //   .where("status", "==", "Partially Sent")
    //   .get();

    const campaignsToProcess = [];
    campaignsSnapshot.forEach((doc) => {
      const data = doc.data();
      if (data.pendingRecipients && 
          data.pendingRecipients.length > 0 && 
          data.lastSentDate !== today &&
          data.status !== "Paused") {
        campaignsToProcess.push({
          id: doc.id,
          data: data
        });
      }
    });

    console.log(`📧 Found ${campaignsToProcess.length} campaigns ready to auto-continue`);

    // Process each campaign automatically
    for (const campaign of campaignsToProcess) {
      try {
        console.log(`🚀 Auto-continuing campaign: ${campaign.data.name} (${campaign.id})`);
        
        // Import the helper function
        const { runCampaignWithRecipients } = require('./routes/emailCampaigns');
        
        await runCampaignWithRecipients(
          campaign.id,
          campaign.data.pendingRecipients
        );
        
        console.log(`✅ Successfully continued campaign: ${campaign.data.name}`);
        
      } catch (error) {
        console.error(`❌ Error auto-continuing campaign ${campaign.id}:`, error);
        
        // Mark campaign as paused with reason
        await db.collection("campaigns").doc(campaign.id).update({
          status: "Paused",
          pauseReason: error.message.includes('quota') || error.message.includes('429') || error.message.includes('403') 
            ? "Gmail quota/rate limit exceeded" 
            : error.message.includes('webhook') || error.message.includes('Make')
            ? "Make.com processing failed"
            : `Auto-continuation failed: ${error.message}`,
          pausedAt: new Date()
        });
        
        console.log(`⏸️ Campaign ${campaign.id} paused due to: ${error.message}`);
      }
    }

  } catch (error) {
    console.error("❌ Error in automated campaign continuation:", error);
  }
};

// ✅ PRODUCTION: Resume paused campaigns when quota resets
const resumePausedCampaigns = async () => {
  try {
    console.log('🔄 Checking for paused campaigns to resume...');
    
    const pausedCampaigns = await db.collection('campaigns')
      .where('status', '==', 'running')
      .where('paused', '==', true)
      .get();
    
    for (const doc of pausedCampaigns.docs) {
      const campaign = doc.data();
      const campaignId = doc.id;
      
      // ✅ NEW: Check if quota has reset for this Gmail account using New Daily Quota system
      try {
        // Get userEmail for the calculation
        const userTokensDoc = await db.collection("userTokens").doc(campaign.userId).get();
        const userEmail = userTokensDoc.exists ? userTokensDoc.data()?.email : "";
        
        const dailyEmailsSent = await calculateDailyEmailsSentForServer(campaign.gmailAccount, campaign.userId, userEmail);
        
        if (dailyEmailsSent >= 40) {
          console.log(`⏳ Campaign ${campaignId} still has quota exhausted: ${dailyEmailsSent}/40`);
          continue; // Skip this campaign, quota still exhausted
        }
        
        console.log(`✅ Campaign ${campaignId} quota available: ${dailyEmailsSent}/40, resuming...`);
        // If quota is available - resume campaign
        await doc.ref.update({
          paused: false,
          pauseReason: null,
          pausedAt: null,
          resumedAt: new Date()
        });
        
        // Restart the email sending process via checkAndRunCampaignInternal for idempotency
        const { checkAndRunCampaignInternal } = require('./routes/emailCampaigns');
        await checkAndRunCampaignInternal(campaignId, {
          webhookSecret: process.env.WEBHOOK_SECRET
        });
        
        console.log(`✅ Resumed campaign ${campaignId} (${campaign.name}) - quota available`);
        
      } catch (quotaError) {
        // Still paused due to quota
        console.log(`⏸️ Campaign ${campaignId} still paused - quota not available`);
      }
    }
    
  } catch (error) {
    console.error('❌ Error checking paused campaigns:', error);
  }
};

// Run the automated continuation every hour (3600000 ms)
setInterval(continuePendingCampaigns, 3600000);

// Run paused campaign resume check every hour
setInterval(resumePausedCampaigns, 3600000);

// Run once on startup after 5 seconds
setTimeout(continuePendingCampaigns, 5000);
setTimeout(resumePausedCampaigns, 10000);

// ✅ Apify webhook endpoint for campaign scraping completion (no auth required)
// ✅ Apify webhook endpoint - uses new SDK v2 controller
const { handleApifyWebhook } = require('./controllers/apifyController');
app.post("/api/apify-webhook/:campaignId", handleApifyWebhook);

// ✅ External webhook endpoint for Make.com to update campaign recipients (no auth required)
app.patch("/api/external/campaigns/:campaignId", async (req, res) => {
  try {
    const { campaignId } = req.params;
    const { recipients, status, paymentStatus, webhookSecret } = req.body;

    // Optional webhook secret validation for security
    if (process.env.WEBHOOK_SECRET && webhookSecret !== process.env.WEBHOOK_SECRET) {
      return res.status(401).json({ error: "Invalid webhook secret" });
    }

    console.log(`🧠 Recipients added: ${Array.isArray(recipients) ? recipients.length : 0}`);
    console.log(`🔗 External webhook updating campaign ${campaignId}:`, { 
      recipientsCount: Array.isArray(recipients) ? recipients.length : 0,
      status, 
      paymentStatus 
    });

    // Try new collection first
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();
    let source = 'campaigns';

    if (!campaignDoc.exists) {
      // ✅ CLEAN: No legacy fallbacks
      // ✅ CLEAN: No longer check emailCampaigns - campaigns/ only
      campaignDoc = await campaignRef.get();
      source = 'campaigns';

      if (!campaignDoc.exists) {
        return res.status(404).json({ error: "Campaign not found" });
      }
    }

    const updateData = {};
    if (Array.isArray(recipients)) {
      updateData.recipients = Array.from(new Set(recipients)); // remove duplicates
      updateData.pendingRecipients = updateData.recipients; // Set as pending initially
      updateData.updatedAt = new Date(); // Track when recipients were updated
      console.log(`📧 External webhook: Updated recipients count: ${updateData.recipients.length}`);
    }
    if (status) {
      updateData.status = status;
    }
    if (paymentStatus) {
      updateData.paymentStatus = paymentStatus;
      if (paymentStatus === "paid") {
        updateData.paidAt = new Date();
      }
    }

    await campaignRef.update(updateData);

    console.log(`✅ External webhook: Campaign ${campaignId} updated successfully (${source}):`, updateData);
    
    // ✅ Ensure Firestore listener is set up for this campaign
    ensureCampaignListener(campaignId, source);
    console.log(`🔍 Firestore listener ensured for campaign ${campaignId} (${source})`);
    
    // ✅ AUTO-TRIGGER: If recipients were updated, automatically check if campaign should run
    if (Array.isArray(recipients) && recipients.length > 0) {
      try {
        console.log(`🔁 checkAndRunCampaignInternal triggered`);
        console.log(`🚀 SERVER: Auto-triggering check-and-run for campaign ${campaignId}...`);
        
        // ✅ Phase 3 Cleanup: Use internal function instead of HTTP endpoint
        const runResult = await checkAndRunCampaignInternal(campaignId, {
          webhookSecret: process.env.WEBHOOK_SECRET
        });

        console.log(`✅ SERVER: Auto-trigger completed:`, runResult.message);
        
        // ✅ NEW: Schedule fallback retry if auto-run didn't succeed
        if (runResult && !runResult.success && 
            !runResult.alreadyRunning && !runResult.alreadyCompleted) {
          console.log(`⏰ SERVER: Scheduling fallback retry for campaign ${campaignId} in 30 seconds...`);
          
          setTimeout(async () => {
            try {
              console.log(`🔄 SERVER FALLBACK: Retrying auto-run for campaign ${campaignId}...`);
              
              const fallbackResponse = await axios.post(checkRunUrl, {
                webhookSecret: process.env.WEBHOOK_SECRET
              }, {
                headers: { 'Content-Type': 'application/json' },
                timeout: 30000
              });
              
              console.log(`🔄 SERVER FALLBACK: Result for campaign ${campaignId}:`, fallbackResponse.data.message);
            } catch (fallbackError) {
              console.error(`❌ SERVER FALLBACK: Retry failed for campaign ${campaignId}:`, fallbackError.message);
            }
          }, 30000); // 30 seconds delay
        }
        
      } catch (autoTriggerError) {
        console.error(`❌ SERVER: Auto-trigger failed for campaign ${campaignId}:`, autoTriggerError.message);
        
        // Enhanced error logging for debugging
        if (autoTriggerError.response) {
          console.error(`❌ SERVER: HTTP Error ${autoTriggerError.response.status}:`, autoTriggerError.response.data);
        } else if (autoTriggerError.code === 'ECONNREFUSED') {
          console.error(`❌ SERVER: Connection refused - is the server running on port ${process.env.PORT || 5000}?`);
        } else {
          console.error(`❌ SERVER: Auto-trigger error details:`, {
            message: autoTriggerError.message,
            code: autoTriggerError.code,
            stack: autoTriggerError.stack?.substring(0, 500)
          });
        }
        
        // Don't fail the webhook response, just log the error
      }
    }
    
    res.json({ 
      message: "Campaign updated successfully via external webhook", 
      update: updateData, 
      source,
      campaignId,
      timestamp: new Date().toISOString(),
      autoTriggerAttempted: Array.isArray(recipients) && recipients.length > 0,
      // ✅ FRONTEND REFRESH INSTRUCTION: Include JavaScript to trigger refresh
      frontendRefreshScript: `
        // Trigger campaign refresh in frontend
        if (typeof window !== 'undefined' && window.triggerCampaignRefresh) {
          window.triggerCampaignRefresh('webhook');
        } else {
          window.dispatchEvent(new CustomEvent('refreshCampaigns', { 
            detail: { source: 'webhook', campaignId: '${campaignId}' } 
          }));
        }
      `
    });
  } catch (error) {
    console.error("❌ External webhook error:", error);
    res.status(500).json({ error: "Failed to update campaign via webhook" });
  }
});

// ✅ No Redis/BullMQ - MEO runs entirely on Firestore + in-memory caching
console.log('📋 [Server] Running without external queue system (Firestore + in-memory only)');

// Graceful shutdown handler
async function gracefulShutdown(signal) {
  console.log(`\n📴 [Server] Received ${signal}, shutting down gracefully...`);
  
  try {
    console.log('✅ [Server] Shutdown complete');
    process.exit(0);
  } catch (error) {
    console.error('❌ [Server] Error during shutdown:', error.message);
    process.exit(1);
  }
}

// Handle shutdown signals
process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
process.on('SIGINT', () => gracefulShutdown('SIGINT'));

const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});

module.exports = app;