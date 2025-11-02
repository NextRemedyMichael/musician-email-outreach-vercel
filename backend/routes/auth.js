const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const db = require("../db/connect"); // Firestore connection
const passport = require("passport");
const { google } = require("googleapis");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const session = require("express-session");
const { authenticateToken, getUserUid } = require("../middlewares/authenticateToken");


const router = express.Router();
const SECRET_KEY = process.env.JWT_SECRET || "default_secret_key";

// Helper function to calculate remaining quota using sendLog
async function calculateRemainingQuota(gmailEmail, userUid) {
  try {
    // Calculate emails sent today from sendLog
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);

    // ✅ OPTIMIZED: Use composite index (gmailAccount + sentAt) then filter status in-memory
    const snapshot = await db
      .collectionGroup("sendLog")
      .where("gmailAccount", "==", gmailEmail)
      .where("sentAt", ">=", today.getTime())
      .get();

    // ✅ Filter by status in memory (fast for ~40 emails/day per account)
    const sentEmails = snapshot.docs.filter(
      doc => doc.data().status === 'sent'
    );

    const emailsSentToday = sentEmails.length;
    const remainingQuota = Math.max(0, 40 - emailsSentToday);
    
    console.log(`📊 Quota calculation for ${gmailEmail}: ${emailsSentToday} sent today, ${remainingQuota} remaining`);
    return remainingQuota;
  } catch (error) {
    console.error(`❌ Error calculating quota for ${gmailEmail}:`, error);
    return 40; // Return full quota on error to avoid blocking
  }
}


// Ensure environment variables are set
// Configure Google OAuth
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
const GOOGLE_CALLBACK_URL = process.env.GOOGLE_CALLBACK_URL;

// Configure session middleware
router.use(
  session({
    secret: process.env.SESSION_SECRET || "your-secret-key",
    resave: false,
    saveUninitialized: false,
    cookie: {
      secure: process.env.NODE_ENV === "production",
      httpOnly: true,
      maxAge: 24 * 60 * 60 * 1000, // 24 hours
    },
  })
);

// Initialize Passport and restore authentication state from session
router.use(passport.initialize());
router.use(passport.session());

passport.serializeUser((user, done) => {
  done(null, user.email);
});

passport.deserializeUser(async (email, done) => {
  try {
    // Find user by email to get their UID
    const usersRef = db.collection("users").where("email", "==", email).limit(1);
    const userSnapshot = await usersRef.get();
    
    if (userSnapshot.empty) {
      return done(null, null);
    }
    
    const userDoc = userSnapshot.docs[0];
    const userData = userDoc.data();
    const uid = userDoc.id;
    
    done(null, { email, uid, ...userData });
  } catch (error) {
    done(error, null);
  }
});

// Passport Google Strategy
passport.use(
  new GoogleStrategy(
    {
      clientID: GOOGLE_CLIENT_ID,
      clientSecret: GOOGLE_CLIENT_SECRET,
      callbackURL: GOOGLE_CALLBACK_URL,
      passReqToCallback: true,
    },
    async (req, accessToken, refreshToken, profile, done) => {
      try {
        const state = req.query.state ? JSON.parse(req.query.state) : {};
        const mainUserToken = state.mainUserToken || null;
    
        const email = profile.emails[0].value;
        const user = {
          googleId: profile.id,
          email,
          displayName: profile.displayName,
          accessToken,
          refreshToken,
          mainUserToken, // pass this through
        };
    
        return done(null, user);
      } catch (error) {
        return done(error, null);
      }
    }
    
  )
);

// **Google OAuth login**
router.get("/google", (req, res, next) => {
  const { mainUserToken } = req.query;

  // Store it in `state` so Google can send it back
  const state = mainUserToken ? JSON.stringify({ mainUserToken }) : null;

  passport.authenticate("google", {
    scope: [
      "https://www.googleapis.com/auth/gmail.send",
      "https://www.googleapis.com/auth/userinfo.email",
      "https://www.googleapis.com/auth/userinfo.profile",
      "openid",
    ],
    accessType: "offline",
    prompt: "consent select_account",
    state, // Pass state for tracking flow
  })(req, res, next);
});




router.get(
  "/google/callback",
  passport.authenticate("google", {
    failureRedirect: `${process.env.FRONTEND_URL}/dashboard?error=auth_failed`,
    session: true,
  }),
  async (req, res) => {
    try {
      if (!req.user || !req.user.accessToken) {
        console.error("❌ OAuth Failed: No access token received.");
        return res.redirect(`${process.env.FRONTEND_URL}/dashboard?error=no_user_data`);
      }

      const mainUserToken = req.user.mainUserToken || null;
      const newGmailEmail = req.user.email;

      let mainUserUid = null;
      let mainUserEmail = newGmailEmail;

      // If this is adding to an existing user (mainUserToken provided)
      if (mainUserToken) {
        try {
          const decoded = jwt.verify(mainUserToken, SECRET_KEY);
          if (decoded?.email) {
            mainUserEmail = decoded.email;
            
            // Get the main user's UID from the users collection
            const usersRef = db.collection("users").where("email", "==", decoded.email).limit(1);
            const userSnapshot = await usersRef.get();
            
            if (!userSnapshot.empty) {
              mainUserUid = userSnapshot.docs[0].id;
            }
          }
        } catch (err) {
          console.warn("⚠ Invalid mainUserToken. Falling back to OAuth email.");
        }
      }

      // If no mainUserUid found, find/create user by email
      if (!mainUserUid) {
        const usersRef = db.collection("users").where("email", "==", mainUserEmail).limit(1);
        const userSnapshot = await usersRef.get();
        
        if (!userSnapshot.empty) {
          mainUserUid = userSnapshot.docs[0].id;
        } else {
          // Create new user document
          const newUserRef = await db.collection("users").add({
            email: mainUserEmail,
            createdAt: new Date(),
          });
          mainUserUid = newUserRef.id;
        }
      }

      console.log(`✅ Adding Gmail ${newGmailEmail} under user UID: ${mainUserUid}`);

      // 🔍 Get token expiry from Google's token info endpoint
      const tokenInfo = await fetch(
        `https://www.googleapis.com/oauth2/v1/tokeninfo?access_token=${req.user.accessToken}`
      )
        .then(res => res.json())
        .catch(err => {
          console.warn("⚠ Failed to fetch token info:", err);
          return {};
        });

      const expiresIn = tokenInfo?.expires_in || 3600; // Fallback to 1 hour
      const now = new Date();
      const nextDay = new Date(now);
      nextDay.setUTCHours(0, 0, 0, 0);
      nextDay.setUTCDate(nextDay.getUTCDate() + 1);

      // Use UID as document ID for userTokens
      const userTokensRef = db.collection("userTokens").doc(mainUserUid);
      const userSnapshot = await userTokensRef.get();
      const existingData = userSnapshot.exists ? userSnapshot.data() : { accounts: [] };

      const newAccount = {
        email: newGmailEmail,
        accessToken: req.user.accessToken,
        refreshToken: req.user.refreshToken || null,
        isAuthorized: true,
        scopes: [
          "https://www.googleapis.com/auth/gmail.send",
          "https://www.googleapis.com/auth/gmail.compose",
          "https://www.googleapis.com/auth/gmail.modify",
          "https://www.googleapis.com/auth/userinfo.email",
          "https://www.googleapis.com/auth/userinfo.profile",
          "https://mail.google.com/",
        ],
        tokenExpiry: new Date(Date.now() + expiresIn * 1000),
      };

      // ✅ Replace existing account if it matches, otherwise add
      let updatedAccounts = (existingData.accounts || []).map(acc =>
        acc.email === newGmailEmail ? { ...acc, ...newAccount, refreshToken: newAccount.refreshToken || acc.refreshToken } : acc
      );

      const exists = existingData.accounts.some(acc => acc.email === newGmailEmail);
      if (!exists) {
        updatedAccounts.push(newAccount);
      }

      await userTokensRef.set({ accounts: updatedAccounts }, { merge: true });

      // ✅ Create JWT with UID instead of email
      const jwtToken = jwt.sign({ email: mainUserEmail, uid: mainUserUid }, SECRET_KEY, { expiresIn: "24h" });

      // ✅ Now redirect accordingly
      if (mainUserToken) {
        return res.redirect(`${process.env.FRONTEND_URL}/close?token=${jwtToken}&add=true`);
      } else {
        return res.redirect(`${process.env.FRONTEND_URL}/auth-callback?success=true&token=${jwtToken}`);
      }

    } catch (error) {
      console.error("❌ Error in Google callback:", error);
      return res.redirect(`${process.env.FRONTEND_URL}/dashboard?error=auth_failed`);
    }
  }
);






// **Get user's Gmail accounts**
router.get("/accounts/gmail", authenticateToken, async (req, res) => {
  try {
    if (!req.user || !req.user.email) {
      return res.status(401).json({ error: "User not authenticated" });
    }

    const userEmail = req.user.email;
    console.log("🔍 Fetching Gmail accounts for:", userEmail);

    // Get user UID with better error handling
    let userUid;
    try {
      userUid = req.user.uid || await getUserUid(userEmail);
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
        email: userEmail
      });
      return res.json({ 
        accounts: [],
        debug: { userUid, message: "New user - created empty account structure" }
      });
    }

    const userData = userDoc.data();
    const userAccounts = Array.isArray(userData.accounts) ? userData.accounts : [];

    // ✅ FIX: Make quota calculation optional for fast initial fetch
    // Query parameter: ?includeQuota=false for instant response (100ms vs 6000-9000ms)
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

      console.log("✅ Found accounts for user:", userEmail, accountsWithQuota.length, "(with quotas)");
      res.json({ 
        accounts: accountsWithQuota,
        debug: { userUid, totalAccounts: accountsWithQuota.length, mode: 'full' }
      });
    } else {
      // ✅ Fast fetch without quota calculation (instant! 40-90x faster)
      console.log("⚡ Fast fetch mode: Skipping quota calculation for", userAccounts.length, "accounts");
      const accountsBasic = userAccounts.map(account => ({
        ...account,
        remainingQuota: 40, // Placeholder - will be updated by lazy loading if needed
        isAuthorized: !!account.accessToken
      }));

      console.log("✅ Found accounts for user:", userEmail, accountsBasic.length, "(fast mode)");
      res.json({ 
        accounts: accountsBasic,
        debug: { userUid, totalAccounts: accountsBasic.length, mode: 'fast' }
      });
    }
  } catch (error) {
    console.error("❌ Error fetching Gmail accounts:", error);
    res.status(500).json({ 
      error: "Failed to get Gmail accounts",
      details: error.message,
      accounts: []
    });
  }
});


// **Remove a Gmail account from userTokens (without deleting other accounts)**
router.delete("/accounts/gmail/:email", authenticateToken, async (req, res) => {
  try {
    const { email } = req.params;
    const userEmail = req.user.email;

    // Find user UID from users collection
    const usersRef = db.collection("users").where("email", "==", userEmail).limit(1);
    const userSnapshot = await usersRef.get();
    
    if (userSnapshot.empty) {
      return res.status(404).json({ error: "User not found" });
    }
    
    const userUid = userSnapshot.docs[0].id;
    const userTokensRef = db.collection("userTokens").doc(userUid);
    const userTokensSnapshot = await userTokensRef.get();

    if (!userTokensSnapshot.exists) {
      return res.status(404).json({ error: "User tokens not found" });
    }

    let userData = userTokensSnapshot.data();
    userData.accounts = userData.accounts.filter((acc) => acc.email !== email);

    if (userData.accounts.length === 0) {
      await userTokensRef.delete(); // Delete document if no accounts left
    } else {
      await userTokensRef.set(userData, { merge: true });
    }

    res.json({ message: "Account removed successfully" });
  } catch (error) {
    console.error("❌ Error removing Gmail account:", error);
    res.status(500).json({ error: "Failed to remove Gmail account" });
  }
});


module.exports = router;