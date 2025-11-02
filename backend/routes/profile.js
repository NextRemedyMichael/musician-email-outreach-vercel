 const express = require("express");
const jwt = require("jsonwebtoken");
const { body, validationResult } = require("express-validator");
const multer = require("multer");
const db = require("../db/connect"); // Firestore connection
const { getUserUid } = require("../middlewares/authenticateToken");

const router = express.Router();
const SECRET_KEY = process.env.JWT_SECRET || "default_secret_key";

// Configure multer for file uploads
const upload = multer({ dest: "uploads/" });

// Ensure this middleware is defined above (it is in your full file)
// ✅ Note: Authentication is handled at server level via app.use("/api/profile", authenticateToken, profileRoutes)

// 🔐 Apply middleware to this route
router.get("/", async (req, res) => {
  console.log("Incoming request to /api/profile");
  console.log("User from token:", req.user);

  if (!req.user || !req.user.email) {
    return res.status(401).json({ error: "Unauthorized: No user email found in token" });
  }

  try {
    const email = req.user.email;
    console.log("Looking for user profile with email:", email);

    // First, check the users collection
    let userDoc = await db.collection("users").doc(email).get();

    if (!userDoc.exists) {
      console.log("User not found in 'users' collection, checking 'userTokens'...");

      // If not found, check the userTokens collection (for Google login users) using userId
      const userUid = req.user.uid || await getUserUid(email);
      userDoc = await db.collection("userTokens").doc(userUid).get();
      if (!userDoc.exists) {
        console.log("User profile not found in Firestore for email:", email);
        return res.status(404).json({ message: "User profile not found" });
      }
    }

    const userProfile = userDoc.data();
    userProfile.email = email; // ✅ Make sure frontend gets the email
    console.log("User profile found:", userProfile);
    res.status(200).json(userProfile);
  } catch (error) {
    console.error("Error fetching profile:", error);
    res.status(500).json({ error: "Failed to fetch user profile" });
  }
});

/** 🔹 2. Update User Profile */
router.put(
  "/",
  [
    body("email").isEmail().withMessage("Invalid email format"),
    body("username").isLength({ min: 3 }).withMessage("Username must be at least 3 characters long"),
    body("role").notEmpty().withMessage("Role is required"),
  ],
  async (req, res) => {
    const token = req.headers.authorization?.split(" ")[1]; // Extract token from Authorization header
    if (!token) {
      return res.status(401).json({ error: "Unauthorized" });
    }

    try {
      // Decode the token to get the user's email
      const decoded = jwt.verify(token, SECRET_KEY);
      const email = decoded.email;

      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { username, role } = req.body;

      // Check if user exists in 'users' or 'userTokens'
      let userRef = db.collection("users").doc(email);
      let userDoc = await userRef.get();

      if (!userDoc.exists) {
        console.log("User not found in 'users' collection, checking 'userTokens'...");
        const userUid = req.user.uid || await getUserUid(email);
        userRef = db.collection("userTokens").doc(userUid); // Update in userTokens using userId
        userDoc = await userRef.get();

        if (!userDoc.exists) {
          console.log("User profile not found for update:", email);
          return res.status(404).json({ message: "User profile not found" });
        }
      }

      // Update the user's profile
      await userRef.update({ username, role });

      // Fetch updated user profile
      const updatedProfile = (await userRef.get()).data();

      res.status(200).json({ message: "Profile updated successfully", userProfile: updatedProfile });
    } catch (error) {
      console.error("Error updating profile:", error);
      res.status(500).json({ error: "Failed to update user profile" });
    }
  }
);

/** 🔹 3. Upload Profile Picture */
router.post("/upload", upload.single("profilePicture"), async (req, res) => {
  const token = req.headers.authorization?.split(" ")[1]; // Extract token from Authorization header
  if (!token) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    // Decode the token to get the user's email
    const decoded = jwt.verify(token, SECRET_KEY);
    const email = decoded.email;

    if (!req.file) {
      return res.status(400).json({ message: "No file uploaded" });
    }

    const profilePicturePath = req.file.path;

    // Check if user exists in 'users' or 'userTokens'
    let userRef = db.collection("users").doc(email);
    let userDoc = await userRef.get();

    if (!userDoc.exists) {
      console.log("User not found in 'users' collection, checking 'userTokens'...");
      const userUid = req.user.uid || await getUserUid(email);
      userRef = db.collection("userTokens").doc(userUid); // Store in userTokens using userId
      userDoc = await userRef.get();

      if (!userDoc.exists) {
        console.log("User profile not found for upload:", email);
        return res.status(404).json({ message: "User profile not found" });
      }
    }

    // Update the user's profile picture
    await userRef.update({ profilePicture: profilePicturePath });

    res.status(200).json({
      message: "Profile picture uploaded successfully",
      profilePicturePath,
    });
  } catch (error) {
    console.error("Error uploading profile picture:", error);
    res.status(500).json({ error: "Failed to upload profile picture" });
  }
});

/** 🔹 4. Delete User Profile */
router.delete("/", async (req, res) => {
  const token = req.headers.authorization?.split(" ")[1]; // Extract token from Authorization header
  if (!token) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  try {
    // Decode the token to get the user's email
    const decoded = jwt.verify(token, SECRET_KEY);
    const email = decoded.email;

    // Delete the user's profile from Firestore
    let userRef = db.collection("users").doc(email);
    let userDoc = await userRef.get();

    if (!userDoc.exists) {
      console.log("User not found in 'users' collection, checking 'userTokens'...");
      const userUid = req.user.uid || await getUserUid(email);
      userRef = db.collection("userTokens").doc(userUid); // Delete from userTokens using userId
      userDoc = await userRef.get();

      if (!userDoc.exists) {
        console.log("User profile not found for deletion:", email);
        return res.status(404).json({ message: "User profile not found" });
      }
    }

    await userRef.delete();
    res.status(200).json({ message: "User profile deleted successfully" });
  } catch (error) {
    console.error("Error deleting profile:", error);
    res.status(500).json({ error: "Failed to delete user profile" });
  }
});

module.exports = router;