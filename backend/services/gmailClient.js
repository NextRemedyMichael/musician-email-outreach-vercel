// utils/gmailClient.js
const { google } = require("googleapis");
const db = require("../db/connect");

const getAuthenticatedGmailClient = async (gmailEmail, userUid = null) => {
  let foundAccount = null;
  let userDocId = null;

  if (userUid) {
    // Use provided UID directly
    const userDoc = await db.collection("userTokens").doc(userUid).get();
    if (userDoc.exists) {
      const accounts = userDoc.data().accounts || [];
      foundAccount = accounts.find(acc => acc.email === gmailEmail);
      userDocId = userUid;
    }
  } else {
    // Fallback: search across all userTokens documents
    const userSnapshot = await db.collection("userTokens").get();
    userSnapshot.forEach(doc => {
      const accounts = doc.data().accounts || [];
      const match = accounts.find(acc => acc.email === gmailEmail);
      if (match) {
        foundAccount = match;
        userDocId = doc.id;
      }
    });
  }

  if (!foundAccount) throw new Error(`Gmail account ${gmailEmail} not found`);

  const { accessToken, refreshToken } = foundAccount;

  const oAuth2Client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    process.env.GOOGLE_CALLBACK_URL
  );

  oAuth2Client.setCredentials({ access_token: accessToken, refresh_token: refreshToken });

  // Refresh the token if expired or invalid
  try {
    const { credentials } = await oAuth2Client.refreshAccessToken();
    oAuth2Client.setCredentials(credentials);

    // Update Firestore with new token and tokenExpiry
    if (userDocId) {
      const userDoc = await db.collection("userTokens").doc(userDocId).get();
      if (userDoc.exists) {
        const updatedAccounts = userDoc.data().accounts.map(acc => {
          if (acc.email === gmailEmail) {
            return {
              ...acc,
              accessToken: credentials.access_token,
              refreshToken: credentials.refresh_token || acc.refreshToken,
              tokenExpiry: new Date(credentials.expiry_date || Date.now() + 3600 * 1000)
            };
          }
          return acc;
        });

        await db.collection("userTokens").doc(userDocId).update({
          accounts: updatedAccounts
        });
      }
    }

    return google.gmail({ version: "v1", auth: oAuth2Client });
  } catch (error) {
    console.error("Failed to refresh token:", error.message);
    throw new Error("Failed to refresh access token");
  }
};

module.exports = { getAuthenticatedGmailClient };
