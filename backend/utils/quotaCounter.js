/**
 * QUOTA COUNTER UTILITY
 * 
 * Purpose: Replace expensive collectionGroup("sendLog") queries with efficient
 * single-document reads for daily Gmail quota tracking (40 emails/day).
 * 
 * Collection Structure:
 * emailQuotas/
 *   {gmailAccount}/
 *     daily/
 *       {YYYY-MM-DD}/
 *         - emailsSent: number
 *         - gmailAccount: string
 *         - date: string
 *         - resetAt: Timestamp (next UTC midnight)
 *         - lastUpdated: Timestamp
 * 
 * Migration Strategy:
 * - Phase 1: Dual-write (sendLog + quota counters) with validation
 * - Phase 2: Switch reads to quota counters after 48h validation
 * - Phase 3: Keep sendLog writes for audit trail, remove sendLog queries
 */

const admin = require('firebase-admin');
const db = require('../db/connect');

/**
 * Get today's date in UTC (YYYY-MM-DD format)
 * This ensures consistent date-based quota resets at UTC midnight
 */
function getTodayUTC() {
  return new Date().toISOString().split('T')[0];
}

/**
 * Get tomorrow's UTC midnight timestamp for resetAt field
 */
function getNextUTCMidnight() {
  const tomorrow = new Date();
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  tomorrow.setUTCHours(0, 0, 0, 0);
  return tomorrow;
}

/**
 * Increment the daily email quota counter for a Gmail account
 * 
 * @param {string} gmailAccount - Gmail email address
 * @param {Object} options - Optional metadata
 * @param {string} options.campaignId - Campaign ID for debugging
 * @param {string} options.recipientEmail - Recipient email for debugging
 * @returns {Promise<number>} - New emailsSent count after increment
 */
async function incrementQuotaCounter(gmailAccount, options = {}) {
  try {
    const today = getTodayUTC();
    const quotaRef = db.collection('emailQuotas')
      .doc(gmailAccount)
      .collection('daily')
      .doc(today);

    // Use transaction to safely increment and read the new value
    const newCount = await db.runTransaction(async (transaction) => {
      const quotaDoc = await transaction.get(quotaRef);
      
      let currentCount = 0;
      if (quotaDoc.exists) {
        currentCount = quotaDoc.data().emailsSent || 0;
      }
      
      const newCount = currentCount + 1;
      
      transaction.set(quotaRef, {
        emailsSent: newCount,
        gmailAccount: gmailAccount,
        date: today,
        resetAt: admin.firestore.Timestamp.fromDate(getNextUTCMidnight()),
        lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
        // Optional metadata for debugging
        ...(options.campaignId && { lastCampaignId: options.campaignId }),
        ...(options.recipientEmail && { lastRecipient: options.recipientEmail })
      }, { merge: true });
      
      return newCount;
    });

    console.log(`✅ Quota counter incremented: ${gmailAccount} → ${newCount} emails sent on ${today}`);
    return newCount;
  } catch (error) {
    console.error(`❌ Error incrementing quota counter for ${gmailAccount}:`, error);
    // Don't throw - we don't want quota counter failures to block email sending
    // The sendLog query fallback will still work
    return null;
  }
}

/**
 * Get the current daily email count for a Gmail account from quota counters
 * 
 * @param {string} gmailAccount - Gmail email address
 * @returns {Promise<number>} - Number of emails sent today (0 if no data)
 */
async function getDailyQuotaCount(gmailAccount) {
  try {
    const today = getTodayUTC();
    const quotaDoc = await db.collection('emailQuotas')
      .doc(gmailAccount)
      .collection('daily')
      .doc(today)
      .get();

    if (!quotaDoc.exists) {
      console.log(`📊 Quota counter: ${gmailAccount} - No sends today (${today})`);
      return 0;
    }

    const emailsSent = quotaDoc.data().emailsSent || 0;
    console.log(`📊 Quota counter: ${gmailAccount} - ${emailsSent} emails sent on ${today}`);
    return emailsSent;
  } catch (error) {
    console.error(`❌ Error reading quota counter for ${gmailAccount}:`, error);
    // Return null to indicate error (not 0, which means "no sends")
    return null;
  }
}

/**
 * Calculate remaining quota for a Gmail account (40 emails/day limit)
 * 
 * @param {string} gmailAccount - Gmail email address
 * @returns {Promise<number>} - Remaining emails allowed today
 */
async function getRemainingQuota(gmailAccount) {
  const MAX_QUOTA = 40;
  const emailsSent = await getDailyQuotaCount(gmailAccount);
  
  // If counter read failed, return null to trigger fallback
  if (emailsSent === null) {
    return null;
  }
  
  const remaining = Math.max(0, MAX_QUOTA - emailsSent);
  console.log(`📊 Remaining quota: ${gmailAccount} - ${remaining} / ${MAX_QUOTA}`);
  return remaining;
}

/**
 * VALIDATION FUNCTION: Compare quota counter vs sendLog query
 * Used during Phase 1 to verify counter accuracy before switching reads
 * 
 * @param {string} gmailAccount - Gmail email address
 * @returns {Promise<Object>} - Comparison result { counter, sendLog, match, difference }
 */
async function validateQuotaCounter(gmailAccount) {
  try {
    const today = getTodayUTC();
    
    // Method 1: Read from quota counter
    const counterCount = await getDailyQuotaCount(gmailAccount);
    
    // Method 2: Query sendLog (existing method)
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    
    // ✅ OPTIMIZED: Use composite index (gmailAccount + sentAt) then filter status in-memory
    const sendLogSnapshot = await db
      .collectionGroup("sendLog")
      .where("gmailAccount", "==", gmailAccount)
      .where("sentAt", ">=", todayStart.getTime())
      .get();
    
    // ✅ Filter by status in memory (fast for ~40 emails/day per account)
    const sentEmails = sendLogSnapshot.docs.filter(
      doc => doc.data().status === 'sent'
    );
    
    const sendLogCount = sentEmails.length;
    
    // Compare results
    const match = counterCount === sendLogCount;
    const difference = counterCount - sendLogCount;
    
    const result = {
      gmailAccount,
      date: today,
      counter: counterCount,
      sendLog: sendLogCount,
      match,
      difference,
      accuracy: counterCount > 0 ? (Math.min(counterCount, sendLogCount) / Math.max(counterCount, sendLogCount) * 100).toFixed(2) + '%' : 'N/A'
    };
    
    if (!match) {
      console.warn(`⚠️ QUOTA MISMATCH: ${gmailAccount}`, result);
    } else {
      console.log(`✅ QUOTA MATCH: ${gmailAccount} - Both methods agree: ${counterCount} emails`);
    }
    
    return result;
  } catch (error) {
    console.error(`❌ Error validating quota counter for ${gmailAccount}:`, error);
    return {
      gmailAccount,
      error: error.message,
      match: false
    };
  }
}

/**
 * HYBRID QUOTA FUNCTION: Use counter with sendLog fallback
 * During Phase 1 validation period, this provides safety net
 * 
 * @param {string} gmailAccount - Gmail email address
 * @returns {Promise<Object>} - { emailsSent, remaining, source }
 */
async function getDailyQuotaHybrid(gmailAccount) {
  const MAX_QUOTA = 40;
  
  try {
    // Try quota counter first
    let emailsSent = await getDailyQuotaCount(gmailAccount);
    let source = 'counter';
    
    // If counter failed or returned null, fall back to sendLog
    if (emailsSent === null) {
      console.warn(`⚠️ Quota counter failed for ${gmailAccount}, falling back to sendLog`);
      
      const todayStart = new Date();
      todayStart.setUTCHours(0, 0, 0, 0);
      
      // ✅ OPTIMIZED: Use composite index (gmailAccount + sentAt) then filter status in-memory
      const sendLogSnapshot = await db
        .collectionGroup("sendLog")
        .where("gmailAccount", "==", gmailAccount)
        .where("sentAt", ">=", todayStart.getTime())
        .get();
      
      // ✅ Filter by status in memory (fast for ~40 emails/day per account)
      const sentEmails = sendLogSnapshot.docs.filter(
        doc => doc.data().status === 'sent'
      );
      
      emailsSent = sentEmails.length;
      source = 'sendLog_fallback';
      console.log(`📊 Fallback quota: ${gmailAccount} - ${emailsSent} emails (from sendLog)`);
    }
    
    const remaining = Math.max(0, MAX_QUOTA - emailsSent);
    
    return {
      emailsSent,
      remaining,
      maxQuota: MAX_QUOTA,
      source,
      gmailAccount
    };
  } catch (error) {
    console.error(`❌ Error in hybrid quota lookup for ${gmailAccount}:`, error);
    // Return safe default (full quota) to avoid blocking sends
    return {
      emailsSent: 0,
      remaining: MAX_QUOTA,
      maxQuota: MAX_QUOTA,
      source: 'error_default',
      error: error.message
    };
  }
}

/**
 * Batch validation: Check quota counter accuracy for multiple accounts
 * Useful for monitoring and reports
 * 
 * @param {Array<string>} gmailAccounts - Array of Gmail addresses
 * @returns {Promise<Object>} - Summary statistics
 */
async function validateQuotaCountersBatch(gmailAccounts) {
  console.log(`\n🔍 VALIDATING QUOTA COUNTERS FOR ${gmailAccounts.length} ACCOUNTS...\n`);
  
  const results = await Promise.all(
    gmailAccounts.map(account => validateQuotaCounter(account))
  );
  
  const matches = results.filter(r => r.match).length;
  const mismatches = results.filter(r => !r.match).length;
  const accuracy = (matches / results.length * 100).toFixed(2);
  
  const summary = {
    totalAccounts: gmailAccounts.length,
    matches,
    mismatches,
    accuracy: accuracy + '%',
    results
  };
  
  console.log(`\n📊 VALIDATION SUMMARY:`);
  console.log(`   Total Accounts: ${summary.totalAccounts}`);
  console.log(`   Matches: ${summary.matches} ✅`);
  console.log(`   Mismatches: ${summary.mismatches} ⚠️`);
  console.log(`   Accuracy: ${summary.accuracy}`);
  
  if (mismatches > 0) {
    console.log(`\n⚠️ MISMATCHED ACCOUNTS:`);
    results.filter(r => !r.match).forEach(r => {
      console.log(`   - ${r.gmailAccount}: counter=${r.counter}, sendLog=${r.sendLog}, diff=${r.difference}`);
    });
  }
  
  return summary;
}

module.exports = {
  // Core functions
  incrementQuotaCounter,
  getDailyQuotaCount,
  getRemainingQuota,
  
  // Hybrid/validation functions (Phase 1)
  getDailyQuotaHybrid,
  validateQuotaCounter,
  validateQuotaCountersBatch,
  
  // Utilities
  getTodayUTC,
  getNextUTCMidnight
};

