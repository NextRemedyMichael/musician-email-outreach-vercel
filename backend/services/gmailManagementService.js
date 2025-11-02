/**
 * Gmail Management Service
 * 
 * Extracted from backend/routes/emailCampaigns.js (Phase 4A)
 * Handles Gmail account selection, validation, quota management, and token operations
 * 
 * @module services/gmailManagementService
 */

const admin = require("firebase-admin");
const { getDailyQuotaHybrid } = require("../utils/quotaCounter");
const { getAuthenticatedGmailClient } = require("./gmailClient");
const db = require("../db/connect");
const moment = require("moment");

console.log('📬 [GmailManagementService] Service initialized');

/**
 * Calculate remaining email quota for a Gmail account
 * Uses hybrid approach: quota counter first, sendLog fallback
 * 
 * Note: This is a lightweight wrapper around getDailyQuotaHybrid
 * for Gmail management service consistency
 * 
 * @param {string} gmailEmail - Gmail account email
 * @param {string} userUid - User UID
 * @returns {Promise<number>} Remaining quota (0-40)
 */
async function calculateRemainingQuotaFromSendLog(gmailEmail, userUid) {
  try {
    const quotaData = await getDailyQuotaHybrid(gmailEmail);
    
    console.log(`📊 [GmailManagement] Quota for ${gmailEmail}:`, {
      emailsSent: quotaData.emailsSent,
      remaining: quotaData.remaining,
      source: quotaData.source
    });
    
    return quotaData.remaining;
  } catch (error) {
    console.error(`❌ [GmailManagement] Error calculating quota for ${gmailEmail}:`, error);
    return 40; // Return full quota on error to avoid blocking
  }
}

/**
 * Get user's Gmail account with available quota
 * Selects the account with the most remaining quota
 * 
 * @param {string} userUid - User UID
 * @returns {Promise<string>} Selected Gmail account email
 * @throws {Error} If no accounts found or all accounts have reached quota
 */
async function getUserGmailAccountWithQuota(userUid) {
  const userTokensRef = db.collection("userTokens").doc(userUid);
  const userDoc = await userTokensRef.get();
  
  if (!userDoc.exists) {
    throw new Error('User Gmail accounts not found');
  }
  
  const userData = userDoc.data();
  const accounts = userData.accounts || [];
  
  if (accounts.length === 0) {
    throw new Error('No Gmail accounts configured for this user');
  }
  
  const now = new Date();
  
  // Find account with available quota (preferring accounts with most remaining quota)
  let bestAccount = null;
  let maxQuota = 0;
  
  for (const account of accounts) {
    // Defensive: Ensure account has required fields
    if (!account || !account.email || typeof account.email !== 'string') {
      console.warn('⚠️ [GmailManagement] Skipping invalid Gmail account:', account);
      continue;
    }
    
    const remainingQuota = await calculateRemainingQuotaFromSendLog(account.email, userUid);
    
    if (remainingQuota > maxQuota) {
      maxQuota = remainingQuota;
      bestAccount = account;
    }
  }
  
  if (!bestAccount || maxQuota <= 0) {
    throw new Error('All Gmail accounts have reached their daily quota limit');
  }
  
  console.log(`📧 [GmailManagement] Selected Gmail account ${bestAccount.email} with ${maxQuota} remaining quota`);
  return bestAccount.email;
}

/**
 * Get all Gmail accounts for a user
 * 
 * @param {string} userUid - User UID
 * @returns {Promise<Array>} Array of Gmail account objects
 * @throws {Error} If user not found
 */
async function getUserGmailAccounts(userUid) {
  const userTokensRef = db.collection("userTokens").doc(userUid);
  const userDoc = await userTokensRef.get();
  
  if (!userDoc.exists) {
    throw new Error('User Gmail accounts not found');
  }
  
  const userData = userDoc.data();
  const accounts = userData.accounts || [];
  
  console.log(`📧 [GmailManagement] Found ${accounts.length} Gmail accounts for user ${userUid}`);
  return accounts;
}

/**
 * Get quota information for a specific Gmail account
 * 
 * @param {string} email - Gmail account email
 * @param {string} userUid - User UID
 * @returns {Promise<Object>} Quota information object
 * @throws {Error} If account not found or quota calculation fails
 */
async function getQuotaForEmail(email, userUid) {
  if (!email) {
    throw new Error("Email parameter is required");
  }

  const userTokensRef = db.collection("userTokens").doc(userUid);
  const userDoc = await userTokensRef.get();

  if (!userDoc.exists) {
    throw new Error("User tokens not found");
  }

  const userData = userDoc.data();
  const accounts = userData.accounts || [];
  const account = accounts.find(acc => acc.email === email);

  if (!account) {
    throw new Error(`Gmail account ${email} not found`);
  }

  const remainingQuota = await calculateRemainingQuotaFromSendLog(email, userUid);
  const quotaUsed = 40 - remainingQuota;
  
  // Calculate next reset (tomorrow at UTC midnight)
  const nextReset = new Date();
  nextReset.setUTCHours(0, 0, 0, 0);
  nextReset.setUTCDate(nextReset.getUTCDate() + 1);

  return {
    remainingQuota,
    nextReset: moment(nextReset).fromNow(),
    nextResetDate: nextReset,
    totalQuota: 40,
    used: quotaUsed,
    email: email,
    percentUsed: Math.round((quotaUsed / 40) * 100)
  };
}

/**
 * Validate Gmail account exists and has valid tokens
 * 
 * @param {string} email - Gmail account email
 * @param {string} userUid - User UID
 * @returns {Promise<boolean>} True if account is valid
 * @throws {Error} If account not found or invalid
 */
async function validateGmailAccount(email, userUid) {
  if (!email) {
    throw new Error("Email parameter is required");
  }

  const userTokensRef = db.collection("userTokens").doc(userUid);
  const userDoc = await userTokensRef.get();

  if (!userDoc.exists) {
    throw new Error("User tokens not found");
  }

  const userData = userDoc.data();
  const accounts = userData.accounts || [];
  const account = accounts.find(acc => acc.email === email);

  if (!account) {
    throw new Error(`Gmail account ${email} not found`);
  }

  // Check if account has required fields
  if (!account.refreshToken) {
    throw new Error(`Gmail account ${email} is missing refresh token`);
  }

  // Try to get authenticated client to verify tokens are valid
  try {
    const gmail = await getAuthenticatedGmailClient(email, userUid);
    if (!gmail) {
      throw new Error(`Failed to authenticate Gmail account ${email}`);
    }
    
    console.log(`✅ [GmailManagement] Gmail account ${email} validated successfully`);
    return true;
  } catch (error) {
    console.error(`❌ [GmailManagement] Gmail account ${email} validation failed:`, error.message);
    throw new Error(`Gmail account ${email} authentication failed: ${error.message}`);
  }
}

/**
 * Get quota status for all user's Gmail accounts
 * 
 * @param {string} userUid - User UID
 * @returns {Promise<Array>} Array of quota status objects
 */
async function getQuotaStatusForAllAccounts(userUid) {
  const accounts = await getUserGmailAccounts(userUid);
  
  const quotaStatuses = await Promise.all(
    accounts.map(async (account) => {
      try {
        if (!account.email) {
          return {
            email: 'unknown',
            error: 'Invalid account (missing email)'
          };
        }
        
        const quotaInfo = await getQuotaForEmail(account.email, userUid);
        return {
          ...quotaInfo,
          accountName: account.email
        };
      } catch (error) {
        console.error(`❌ [GmailManagement] Error getting quota for ${account.email}:`, error.message);
        return {
          email: account.email,
          error: error.message,
          remainingQuota: 0,
          used: 0,
          totalQuota: 40
        };
      }
    })
  );
  
  console.log(`📊 [GmailManagement] Retrieved quota status for ${quotaStatuses.length} accounts`);
  return quotaStatuses;
}

/**
 * Check if any Gmail account has available quota
 * 
 * @param {string} userUid - User UID
 * @returns {Promise<boolean>} True if at least one account has quota available
 */
async function hasAnyAccountWithQuota(userUid) {
  try {
    const account = await getUserGmailAccountWithQuota(userUid);
    return !!account;
  } catch (error) {
    console.error(`❌ [GmailManagement] No accounts with available quota:`, error.message);
    return false;
  }
}

/**
 * Get Gmail account by email
 * 
 * @param {string} email - Gmail account email
 * @param {string} userUid - User UID
 * @returns {Promise<Object>} Gmail account object
 * @throws {Error} If account not found
 */
async function getGmailAccountByEmail(email, userUid) {
  const userTokensRef = db.collection("userTokens").doc(userUid);
  const userDoc = await userTokensRef.get();

  if (!userDoc.exists) {
    throw new Error("User tokens not found");
  }

  const userData = userDoc.data();
  const accounts = userData.accounts || [];
  const account = accounts.find(acc => acc.email === email);

  if (!account) {
    throw new Error(`Gmail account ${email} not found`);
  }

  return account;
}

// Export all Gmail management functions
module.exports = {
  getUserGmailAccountWithQuota,
  getUserGmailAccounts,
  getQuotaForEmail,
  validateGmailAccount,
  getQuotaStatusForAllAccounts,
  hasAnyAccountWithQuota,
  getGmailAccountByEmail,
  calculateRemainingQuotaFromSendLog // Export for use by other services
};

