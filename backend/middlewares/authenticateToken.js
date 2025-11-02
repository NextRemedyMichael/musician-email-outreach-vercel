const jwt = require("jsonwebtoken");
const db = require("../db/connect");
const admin = require("firebase-admin");

const JWT_SECRET = process.env.JWT_SECRET || "default_secret_key";

const authenticateToken = async (req, res, next) => {
  const authHeader = req.headers["authorization"];
  const token = authHeader && authHeader.split(" ")[1];

  if (!token) {
    return res.status(401).json({ error: "No token provided" });
  }

  try {
    // First try Firebase ID token verification
    if (token.length > 100) { // Firebase tokens are typically much longer
      try {
        const decodedToken = await admin.auth().verifyIdToken(token);
        // Ensure we have a consistent UID
        const uid = decodedToken.uid || decodedToken.sub || decodedToken.email;
        if (!uid) {
          throw new Error('Missing UID from Firebase token');
        }
        
        req.user = {
          uid: uid,
          email: decodedToken.email || decodedToken.firebase?.identities?.email?.[0],
          isFirebaseToken: true,
          ...decodedToken
        };
        
        console.log("✅ Firebase token verified for user:", req.user.email, "UID:", req.user.uid);
        return next();
      } catch (firebaseError) {
        // ✅ Enhanced error handling for Firebase token issues
        if (firebaseError.message.includes('no "kid" claim')) {
          console.warn("⚠️ Firebase token missing 'kid' claim — skipping Firebase verification, falling back to JWT");
        } else if (firebaseError.message.includes('expired')) {
          console.warn("⚠️ Firebase token expired — falling back to JWT verification");
        } else {
          console.log("🔄 Firebase token verification failed, trying JWT:", firebaseError.message);
        }
      }
    }
    
    // Fallback to JWT verification
    const decoded = jwt.verify(token, JWT_SECRET);
    
    // Ensure we have consistent user identification
    const uid = decoded.uid || decoded.sub || decoded.email;
    if (!uid) {
      throw new Error('Missing UID from JWT token');
    }
    
    req.user = {
      uid: uid,
      email: decoded.email,
      isFirebaseToken: false,
      ...decoded
    };
    
    console.log("✅ JWT token verified for user:", req.user.email, "UID:", req.user.uid);
    next();
  } catch (error) {
    console.error("❌ Token verification error:", error.message);
    return res.status(403).json({ error: "Invalid or expired token" });
  }
};

// Helper function to get user UID from email if not in token
const getUserUid = async (userEmail) => {
  if (!userEmail) {
    throw new Error("Email is required to get user UID");
  }
  
  try {
    const usersRef = db.collection("users").where("email", "==", userEmail).limit(1);
    const userSnapshot = await usersRef.get();
    
    if (userSnapshot.empty) {
      console.warn(`User not found in users collection for email: ${userEmail}`);
      // Return the email as fallback UID for backward compatibility
      return userEmail;
    }
    
    return userSnapshot.docs[0].id;
  } catch (error) {
    console.error("Error getting user UID:", error);
    // Return the email as fallback UID for backward compatibility
    return userEmail;
  }
};

module.exports = { authenticateToken, getUserUid };
