const express = require("express");
const router = express.Router();
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const bodyParser = require("body-parser");
const db = require("../db/connect"); // Firestore connection
const axios = require("axios");
const jwt = require("jsonwebtoken");

// Middleware to parse raw body for Stripe Webhook
router.use(bodyParser.json());

// 🔐 Helper to generate a short-lived token for a user
function getTokenForUser(email) {
  const secret = process.env.JWT_SECRET || "default_secret_key";
  return jwt.sign({ email }, secret, { expiresIn: "10m" });
}



// Add diagnostic endpoint for debugging
router.get("/debug/stripe-config", async (req, res) => {
  try {
    // Only allow in development
    if (process.env.NODE_ENV === 'production') {
      return res.status(403).json({ error: "Debug endpoint not available in production" });
    }

    const config = {
      stripeSecretKeyConfigured: !!process.env.STRIPE_SECRET_KEY,
      stripeSecretKeyPrefix: process.env.STRIPE_SECRET_KEY ? process.env.STRIPE_SECRET_KEY.substring(0, 10) + '...' : 'NOT SET',
      nodeEnv: process.env.NODE_ENV || 'not set',
      webhookSecretConfigured: !!process.env.STRIPE_WEBHOOK_SECRET,
      apifyTokenConfigured: !!process.env.APIFY_TOKEN
    };

    // Test Stripe connection
    try {
      const testIntent = await stripe.paymentIntents.create({
        amount: 100,
        currency: 'gbp',
        payment_method_types: ['card'],
        metadata: { test: 'true' }
      });
      
      config.stripeConnectionTest = 'SUCCESS';
      config.testPaymentIntentId = testIntent.id;
      
      // Clean up test intent
      await stripe.paymentIntents.cancel(testIntent.id);
      
    } catch (stripeError) {
      config.stripeConnectionTest = 'FAILED';
      config.stripeError = stripeError.message;
    }

    res.json(config);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Refresh payment intent endpoint
router.post("/refresh/:campaignId", async (req, res) => {
  const { campaignId } = req.params;
  const { name, email } = req.body;

  try {
    if (!name || !email || !campaignId) {
      return res.status(400).json({
        error: "Missing required fields: name, email, or campaignId.",
      });
    }

    console.log("🔄 Refreshing payment intent for campaign:", campaignId);

    // Try new campaigns collection first
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();

    if (!campaignDoc.exists) {
      // ✅ CLEAN: Campaign not found in campaigns/ collection
      return res.status(404).json({ error: "Campaign not found" });
    }

    const campaignData = campaignDoc.data();
    const contactTier = campaignData.contactTier;
    const targetCountry = campaignData.targetCountry;
    
    // Calculate amount with country targeting support
    let amount = contactTier === "1000" ? 25 : 15;
    
    // Add £5 for country targeting (MEO uses £5, AFC uses £10)
    const hasCountryTargeting = !!targetCountry && 
                                String(targetCountry).trim() !== '' && 
                                String(targetCountry).toLowerCase() !== 'global';
    if (hasCountryTargeting) {
      amount += 5;
      console.log(`🌍 Target Country add-on: +£5 (${targetCountry})`);
    }

    // Cancel existing payment intent if it exists and is not succeeded
    if (campaignData.paymentIntentId) {
      try {
        const existingIntent = await stripe.paymentIntents.retrieve(campaignData.paymentIntentId);
        if (existingIntent.status !== 'succeeded' && existingIntent.status !== 'canceled') {
          await stripe.paymentIntents.cancel(campaignData.paymentIntentId);
          console.log(`🗑️ Canceled existing payment intent: ${campaignData.paymentIntentId}`);
        }
      } catch (stripeError) {
        console.log(`⚠️ Could not cancel existing payment intent: ${stripeError.message}`);
      }
    }

    // Get user UID for metadata
    const { getUserUid } = require("../middlewares/authenticateToken");
    let userUid;
    try {
      userUid = await getUserUid(email);
    } catch (uidError) {
      console.warn("Failed to get user UID for payment:", uidError.message);
    }

    // Create fresh payment intent
    const paymentIntent = await stripe.paymentIntents.create({
      amount: amount * 100,
      currency: "gbp",
      payment_method_types: ["card"],
      receipt_email: email,
      metadata: {
        customer_name: name,
        customer_email: email,
        campaignId,
        contactTier,
        userId: userUid || 'unknown', // Include user UID
        environment: process.env.NODE_ENV || 'development',
        created_at: new Date().toISOString(),
        refreshed: 'true'
      },
    });

    // Update campaign with new payment intent
    await campaignRef.update({
      paymentIntentId: paymentIntent.id,
      paymentStatus: "pending",
      updatedAt: new Date(),
      lastRefreshed: new Date()
    });

    console.log("✅ Fresh Payment Intent created:", {
      id: paymentIntent.id,
      amount: paymentIntent.amount,
      status: paymentIntent.status
    });

    res.status(200).json({ 
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      amount: amount,
      refreshed: true
    });
  } catch (error) {
    console.error("❌ Error refreshing Payment Intent:", error.message);
    res.status(500).json({ 
      error: "Failed to refresh Payment Intent.",
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// 1. Create a Payment Intent
router.post("/", async (req, res) => {
  const { name, email, campaignId, isInitialIntent } = req.body;

  try {
    // ✅ FIX: Only require campaignId for initial payment intent creation
    // This matches AFC behavior where PaymentIntent is created with just campaignId
    // ✅ ENHANCED: Additional safety guards to prevent 500 errors
    if (!campaignId) {
      console.error("❌ Missing campaignId for PaymentIntent");
      return res.status(400).json({
        error: "Missing required field: campaignId.",
      });
    }
    
    // ✅ For non-initial requests, validate name and email if provided
    if (!isInitialIntent && (name || email)) {
      if (!name || !email) {
        console.error("❌ Incomplete user details:", { hasName: !!name, hasEmail: !!email });
        return res.status(400).json({
          error: "Both name and email required when providing user details.",
        });
      }
    }
    
    // ✅ Additional validation for email format
    if (email && email.trim() !== '') {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(email)) {
        console.error("❌ Invalid email format:", email);
        return res.status(400).json({
          error: "Invalid email format provided.",
        });
      }
    }
    
    // Log the request type
    if (isInitialIntent) {
      console.log("🆕 Creating initial payment intent (no user details required) for campaign:", campaignId);
    } else {
      console.log("🔄 Creating/updating payment intent with user details for campaign:", campaignId);
    }

    // Verify Stripe configuration
    if (!process.env.STRIPE_SECRET_KEY) {
      console.error("❌ STRIPE_SECRET_KEY not configured");
      return res.status(500).json({ error: "Payment system not configured" });
    }

    // ✅ ADD KEY TYPE VALIDATION
    const STRIPE_KEY = process.env.STRIPE_SECRET_KEY;
    const isTestKey = STRIPE_KEY.startsWith('sk_test_');
    const isLiveKey = STRIPE_KEY.startsWith('sk_live_');

    console.log('🔑 Stripe Backend Configuration:', {
      keyConfigured: true,
      keyType: isTestKey ? 'TEST' : isLiveKey ? 'LIVE' : 'UNKNOWN',
      environment: process.env.NODE_ENV || 'development'
    });

    // Warn about mismatches
    if (process.env.NODE_ENV === 'production' && isTestKey) {
      console.warn('⚠️ WARNING: Using TEST Stripe key in production!');
    }
    if (process.env.NODE_ENV === 'development' && isLiveKey) {
      console.warn('⚠️ WARNING: Using LIVE Stripe key in development!');
    }

    console.log("🔍 Creating payment intent for campaign:", campaignId);

    // Try new campaigns collection first
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();

    if (!campaignDoc.exists) {
      // ✅ CLEAN: No longer check emailCampaigns - campaigns/ only
      campaignDoc = await campaignRef.get();
      
      if (!campaignDoc.exists) {
        console.error("❌ Campaign not found in either collection:", campaignId);
        return res.status(404).json({ error: "Campaign not found" });
      }
    }

    const campaignData = campaignDoc.data();
    const contactTier = campaignData.contactTier;
    const subscriptionPlan = campaignData.subscriptionPlan;
    const targetCountry = campaignData.targetCountry;

    // ✅ Compute amount with subscription plan support + country targeting
    function computeServerAmount({ contactTier, subscriptionPlan, targetCountry }) {
      const planMap = {
        starter: 99, growth: 299, scale: 599,
        Starter: 99, Growth: 299, Scale: 599
      };
      
      let base = 0;
      
      if (subscriptionPlan && planMap[subscriptionPlan]) {
        console.log(`💎 Subscription plan detected: ${subscriptionPlan} = £${planMap[subscriptionPlan]}`);
        base = planMap[subscriptionPlan];
      } else {
        // Fallback to PAYG pricing
        if (!contactTier || !["500", "1000"].includes(contactTier)) {
          console.error("❌ Invalid contact tier:", contactTier);
          return null;
        }
        base = contactTier === "1000" ? 25 : 15;
      }
      
      // Add £5 for country targeting (MEO uses £5, AFC uses £10)
      const hasCountryTargeting = !!targetCountry && 
                                  String(targetCountry).trim() !== '' && 
                                  String(targetCountry).toLowerCase() !== 'global';
      if (hasCountryTargeting) {
        base += 5;
        console.log(`🌍 Target Country add-on: +£5 (${targetCountry})`);
      }
      
      return base;
    }

    const amount = computeServerAmount({ contactTier, subscriptionPlan, targetCountry });

    if (!amount || amount < 15 || amount > 700) {
      console.error("❌ Invalid payment amount:", amount);
      return res.status(400).json({ error: "Invalid payment amount. Must be between £15-£700." });
    }

    console.log(`💰 Processing payment for £${amount} (${subscriptionPlan ? `Plan: ${subscriptionPlan}` : `${contactTier} contacts`})`);

    // Get user UID for metadata
    const { getUserUid } = require("../middlewares/authenticateToken");
    let userUid;
    try {
      userUid = await getUserUid(email);
    } catch (uidError) {
      console.warn("Failed to get user UID for payment:", uidError.message);
    }

    let paymentIntent = null;
    let shouldCreateNew = true;

    // Check if there's an existing payment intent
    if (campaignData.paymentIntentId) {
      try {
        console.log(`🔍 Checking existing payment intent: ${campaignData.paymentIntentId}`);
        const existingIntent = await stripe.paymentIntents.retrieve(campaignData.paymentIntentId);
        
        // Check if the existing payment intent is still usable
        if (existingIntent.status === 'requires_payment_method' || 
            existingIntent.status === 'requires_confirmation' ||
            existingIntent.status === 'requires_action') {
          
          // Verify the amount matches (in case campaign was modified)
          if (existingIntent.amount === amount * 100) {
            console.log(`✅ Reusing existing payment intent: ${existingIntent.id}`);
            paymentIntent = existingIntent;
            shouldCreateNew = false;
          } else {
            console.log(`🔄 Amount mismatch, will create new payment intent. Existing: ${existingIntent.amount}, Required: ${amount * 100}`);
          }
        } else if (existingIntent.status === 'succeeded') {
          console.log(`✅ Payment already completed for this campaign`);
          return res.status(400).json({ 
            error: "Payment already completed for this campaign",
            paymentStatus: "already_paid"
          });
        } else {
          console.log(`🔄 Existing payment intent status: ${existingIntent.status}, creating new one`);
        }
      } catch (stripeError) {
        console.log(`⚠️ Could not retrieve existing payment intent: ${stripeError.message}, creating new one`);
      }
    }

    // Create new payment intent if needed
    if (shouldCreateNew) {
      console.log(`🆕 Creating new payment intent for £${amount} (${contactTier} contacts)`);
      
      // ✅ FIX: Only include name/email if provided (for initial intent, they may be empty)
      const paymentIntentData = {
        amount: amount * 100, // Convert to pence
        currency: "gbp",
        payment_method_types: ["card"],
        metadata: {
          campaignId,
          contactTier,
          userId: userUid || 'unknown', // Include user UID
          environment: process.env.NODE_ENV || 'development',
          created_at: new Date().toISOString(),
          isInitial: isInitialIntent ? 'true' : 'false'
        },
      };
      
      // Only add receipt_email and customer details if provided
      if (email && email.trim() !== '') {
        paymentIntentData.receipt_email = email;
        paymentIntentData.metadata.customer_email = email;
      }
      if (name && name.trim() !== '') {
        paymentIntentData.metadata.customer_name = name;
      }
      
      // ✅ Wrap Stripe call with comprehensive error handling
      try {
        paymentIntent = await stripe.paymentIntents.create(paymentIntentData);
        
        if (!paymentIntent?.client_secret) {
          throw new Error("Stripe client_secret missing from PaymentIntent response");
        }
        
        console.log("✅ New Payment Intent created successfully:", {
          id: paymentIntent.id,
          amount: paymentIntent.amount,
          currency: paymentIntent.currency,
          status: paymentIntent.status,
          hasClientSecret: !!paymentIntent.client_secret
        });
      } catch (stripeError) {
        console.error("❌ Stripe PaymentIntent creation failed:", {
          error: stripeError.message,
          type: stripeError.type,
          code: stripeError.code,
          campaignId,
          amount: paymentIntentData.amount
        });
        return res.status(500).json({ 
          error: "Failed to create Payment Intent. Please try again.",
          details: process.env.NODE_ENV === 'development' ? stripeError.message : undefined
        });
      }

      // Update campaign with new payment intent ID
      await campaignRef.update({
        paymentIntentId: paymentIntent.id,
        paymentStatus: "pending",
        updatedAt: new Date()
      });
    }

    console.log("✅ Payment Intent ready:", {
      id: paymentIntent.id,
      amount: paymentIntent.amount,
      currency: paymentIntent.currency,
      status: paymentIntent.status,
      client_secret_exists: !!paymentIntent.client_secret
    });

    res.status(200).json({ 
      clientSecret: paymentIntent.client_secret,
      paymentIntentId: paymentIntent.id,
      amount: amount,
      isExisting: !shouldCreateNew
    });
  } catch (error) {
    console.error("❌ Error creating Payment Intent:", {
      message: error.message,
      type: error.type,
      code: error.code,
      stack: error.stack
    });
    res.status(500).json({ 
      error: "Failed to create Payment Intent.",
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
});

// 2. Update payment status and trigger Make.com (async scrape)
router.post("/confirm/:campaignId", async (req, res) => {
  const { campaignId } = req.params;

  try {
    console.log(`🔍 Confirming payment for campaign: ${campaignId}`);
    
    // Try new campaigns collection first
    let campaignRef = db.collection("campaigns").doc(campaignId);
    let campaignDoc = await campaignRef.get();

    if (!campaignDoc.exists) {
      // ✅ CLEAN: No longer check emailCampaigns - campaigns/ only
      campaignDoc = await campaignRef.get();
      
      if (!campaignDoc.exists) {
        console.error("❌ Campaign not found:", campaignId);
        return res.status(404).json({ error: "Campaign not found" });
      }
    }

    const campaignData = campaignDoc.data();
    
    // Verify payment intent if it exists
    if (campaignData.paymentIntentId) {
      try {
        console.log(`🔍 Verifying payment intent: ${campaignData.paymentIntentId}`);
        const paymentIntent = await stripe.paymentIntents.retrieve(campaignData.paymentIntentId);
        
        if (paymentIntent.status !== 'succeeded') {
          console.error(`❌ Payment intent not succeeded: ${paymentIntent.status}`);
          
          // Provide more specific error messages based on status
          let errorMessage = "Payment not completed successfully";
          if (paymentIntent.status === 'requires_payment_method') {
            errorMessage = "Payment method required. Please complete the payment first.";
          } else if (paymentIntent.status === 'canceled') {
            errorMessage = "Payment was canceled. Please create a new payment.";
          } else if (paymentIntent.status === 'processing') {
            errorMessage = "Payment is still processing. Please wait a moment and try again.";
          }
          
          return res.status(400).json({ 
            error: errorMessage,
            paymentStatus: paymentIntent.status,
            requiresNewPayment: ['canceled', 'requires_payment_method'].includes(paymentIntent.status)
          });
        }
        
        console.log(`✅ Payment intent verified: ${paymentIntent.id} - ${paymentIntent.status}`);
      } catch (stripeError) {
        console.error(`❌ Error verifying payment intent:`, stripeError.message);
        
        // Handle specific Stripe errors
        if (stripeError.type === 'StripeInvalidRequestError' && 
            stripeError.message.includes('No such payment_intent')) {
          console.log(`⚠️ Payment intent not found, treating as verification failed`);
          return res.status(400).json({ 
            error: "Payment session not found. Please create a new payment.",
            requiresNewPayment: true
          });
        }
        
        return res.status(400).json({ 
          error: "Payment verification failed",
          details: stripeError.message,
          requiresNewPayment: true
        });
      }
    }

    // ✅ Step 1: Mark as paid + pending (pending execution after recipients are scraped)
    await campaignRef.update({
      paymentStatus: "paid",
      status: "pending",
      paidAt: new Date(),

    });

    console.log(`✅ Campaign ${campaignId} marked as Paid & Pending`);
    console.log(`💳 Payment Status: pending → paid`);
    console.log(`📊 Campaign Status: draft → pending`);

    // ✅ Step 1.5: Check if campaign already has recipients and can auto-run
    if (campaignData.recipients && Array.isArray(campaignData.recipients) && campaignData.recipients.length > 0) {
      console.log(`🚀 Campaign ${campaignId} has ${campaignData.recipients.length} recipients, attempting auto-run...`);
      
      try {
        // Import the runCampaignWithRecipients function
        const { runCampaignWithRecipients } = require('./emailCampaigns');
        
        await runCampaignWithRecipients(
          campaignId,
          campaignData.recipients
        );
        
        console.log(`✅ Campaign ${campaignId} auto-started successfully after payment`);
      } catch (autoRunError) {
        console.error(`❌ Auto-run failed for campaign ${campaignId}:`, autoRunError.message);
        
        // Log auto-run failure
        console.log(`⚠️ Auto-run failed for campaign ${campaignId}: ${autoRunError.message}`);
      }
    }

    // ✅ Step 2: Trigger Apify scraping using SDK v2 (non-blocking)
    if (process.env.APIFY_TOKEN) {
      setImmediate(() => {
        try {
          const { startApifyForCampaignGoogleMaps } = require('../services/apifyService');
          startApifyForCampaignGoogleMaps(campaignId, campaignData);
          console.log(`🚀 Apify SDK v2 scraping triggered for campaign ${campaignId}`);
        } catch (apifyError) {
          console.error(`❌ Apify SDK v2 trigger failed for campaign ${campaignId}:`, apifyError.message);
        }
      });
    } else {
      console.warn("⚠️ APIFY_TOKEN not configured, skipping scraping trigger");
    }

    // ✅ Step 3: Respond immediately to avoid timeout
    return res.status(200).json({
      success: true,
      message: "Payment confirmed. Scraping has started in background."
    });

  } catch (error) {
    console.error("❌ Error confirming payment:", error.message);
    return res.status(500).json({
      error: "Payment confirmed but failed to start processing.",
      details: error.message
    });
  }
});



// ✅ Note: Stripe webhook moved to server.js at /api/stripe/webhook (no auth required)

module.exports = router;
