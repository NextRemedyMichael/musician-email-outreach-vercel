const express = require("express");
const router = express.Router();
const stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
const bodyParser = require("body-parser");
const db = require("../db/connect"); // Firestore connection

router.use(bodyParser.json());

// ✅ 1. Get subscription status
router.get("/status", async (req, res) => {
  try {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) return res.status(401).json({ error: "No token provided" });

    const tokenPayload = JSON.parse(Buffer.from(token.split(".")[1], "base64").toString());
    const email = tokenPayload.email;
    if (!email) return res.status(400).json({ error: "No email found in token" });

    const userRef = db.collection("users").where("email", "==", email);
    const userSnapshot = await userRef.get();
    if (userSnapshot.empty) return res.json({ isSubscribed: false });

    const userData = userSnapshot.docs[0].data();
    const isSubscribed =
      userData.subscriptionStatus === "active" &&
      new Date(userData.endDate.toDate()) > new Date();

    res.json({ isSubscribed, subscriptionType: userData.subscriptionType || null });
  } catch (error) {
    console.error("Error checking subscription status:", error);
    res.status(500).json({ error: "Failed to check subscription status" });
  }
});

// ✅ 2. Create payment intent for plan
router.post("/", async (req, res) => {
  const { name, email, plan } = req.body;

  try {
    if (!name || !email || !plan) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    const planPricing = {
      unlimited_musician: 29900, // £299
      agency_manager: 59900      // £599
    };

    const amount = planPricing[plan];
    if (!amount) {
      return res.status(400).json({ error: "Invalid or unsupported plan type" });
    }

    const paymentIntent = await stripe.paymentIntents.create({
      amount,
      currency: "gbp",
      payment_method_types: ["card"],
      receipt_email: email,
      metadata: {
        customer_name: name,
        customer_email: email,
        subscription_type: plan
      },
    });

    console.log(`✅ Payment Intent created for ${plan}: ${paymentIntent.id}`);
    res.status(200).json({ clientSecret: paymentIntent.client_secret, plan });
  } catch (error) {
    console.error("❌ Stripe Error:", error.message);
    res.status(500).json({ error: "Failed to create subscription payment" });
  }
});

// ✅ 3. Confirm subscription and update Firestore
// Update user subscription status
router.post("/confirm", async (req, res) => {
  const { email, plan } = req.body;

  if (!email || !plan) {
    return res.status(400).json({ error: "Missing email or plan in request" });
  }

  try {
    const userRef = db.collection("users").where("email", "==", email);
    const userSnapshot = await userRef.get();

    const now = new Date();
    const nextMonth = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

    const newData = {
      subscriptionStatus: "active",
      subscriptionType: plan, // ✅ use passed plan
      startDate: now,
      endDate: nextMonth,
      campaignUsage: 0,
      usageReset: nextMonth,
    };

    if (userSnapshot.empty) {
      await db.collection("users").add({
        email,
        ...newData,
      });
    } else {
      const userDoc = userSnapshot.docs[0];
      await userDoc.ref.update(newData);
    }

    res.status(200).json({ success: true, message: "Subscription updated" });

  } catch (error) {
    console.error("❌ Firestore update error:", error.message);
    res.status(500).json({ error: "Failed to update subscription status" });
  }
});


module.exports = router;
