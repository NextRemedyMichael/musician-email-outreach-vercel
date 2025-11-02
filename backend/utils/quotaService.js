/**
 * UNIFIED QUOTA SERVICE - Phase 2D (Ported from AFC)
 * 
 * Purpose: Single source of truth for all quota management
 * Combines functionality from quotaManager.js, quotaManagerV2.js, and quotaCounter.js
 * 
 * Architecture:
 * - Primary: quotaCounter system (efficient document-based tracking)
 * - Backward Compatible: All methods from legacy quota managers
 * - Hybrid: Fallback to sendLog queries when needed
 * 
 * Collection Structure:
 * emailQuotas/
 *   {gmailAccount}/
 *     daily/
 *       {YYYY-MM-DD}/
 *         - emailsSent: number
 *         - gmailAccount: string
 *         - date: string
 *         - resetAt: Timestamp
 *         - lastUpdated: Timestamp
 * 
 * @module quotaService
 * @version 1.0.0 (AFC Port to MEO)
 */

const admin = require('firebase-admin');
const db = require('../db/connect'); // MEO uses db/connect, not config/firebaseAdmin
const moment = require('moment');

// ═══════════════════════════════════════════════════════════════
// CORE UTILITY FUNCTIONS
// ═══════════════════════════════════════════════════════════════

/**
 * Get today's date in UTC (YYYY-MM-DD format)
 * @returns {string} Today's date
 */
function getTodayUTC() {
  return new Date().toISOString().split('T')[0];
}

/**
 * Get tomorrow's UTC midnight timestamp
 * @returns {Date} Tomorrow midnight
 */
function getNextUTCMidnight() {
  const tomorrow = new Date();
  tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
  tomorrow.setUTCHours(0, 0, 0, 0);
  return tomorrow;
}

// ═══════════════════════════════════════════════════════════════
// PRIMARY QUOTA FUNCTIONS (OPTIMIZED)
// ═══════════════════════════════════════════════════════════════

/**
 * Increment the daily email quota counter
 * Primary method for tracking sends
 * 
 * @param {string} gmailAccount - Gmail email address
 * @param {Object} options - Optional metadata
 * @returns {Promise<number>} New count after increment
 */
async function incrementQuotaCounter(gmailAccount, options = {}) {
  console.log(`🔵 [QUOTA-SERVICE] incrementQuotaCounter for ${gmailAccount}`);
  
  try {
    const today = getTodayUTC();
    const quotaRef = db.collection('emailQuotas')
      .doc(gmailAccount)
      .collection('daily')
      .doc(today);

    const newCount = await db.runTransaction(async (transaction) => {
      const quotaDoc = await transaction.get(quotaRef);
      const currentCount = quotaDoc.exists ? (quotaDoc.data().emailsSent || 0) : 0;
      const newCount = currentCount + 1;
      
      transaction.set(quotaRef, {
        emailsSent: newCount,
        gmailAccount: gmailAccount,
        date: today,
        resetAt: admin.firestore.Timestamp.fromDate(getNextUTCMidnight()),
        lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
        ...(options.campaignId && { lastCampaignId: options.campaignId }),
        ...(options.recipientEmail && { lastRecipient: options.recipientEmail })
      }, { merge: true });
      
      return newCount;
    });

    console.log(`✅ [QUOTA-SERVICE] Counter incremented: ${gmailAccount} → ${newCount}`);
    return newCount;
  } catch (error) {
    console.error(`❌ [QUOTA-SERVICE] Error incrementing counter:`, error);
    return null;
  }
}

/**
 * Get current daily email count from quota counter
 * Primary read method
 * 
 * @param {string} gmailAccount - Gmail email address
 * @returns {Promise<number|null>} Email count or null if error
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
      return 0;
    }

    const emailsSent = quotaDoc.data().emailsSent || 0;
    console.log(`📊 [QUOTA-SERVICE] ${gmailAccount}: ${emailsSent} sent today`);
    return emailsSent;
  } catch (error) {
    console.error(`❌ [QUOTA-SERVICE] Error reading counter:`, error);
    return null;
  }
}

/**
 * Get remaining quota for account
 * 
 * @param {string} gmailAccount - Gmail email address
 * @returns {Promise<number|null>} Remaining count or null if error
 */
async function getRemainingQuota(gmailAccount) {
  const MAX_QUOTA = 40;
  const emailsSent = await getDailyQuotaCount(gmailAccount);
  
  if (emailsSent === null) {
    return null;
  }
  
  return Math.max(0, MAX_QUOTA - emailsSent);
}

/**
 * HYBRID: Use counter with sendLog fallback
 * Safety net during migration
 * 
 * @param {string} gmailAccount - Gmail email address
 * @returns {Promise<Object>} { emailsSent, remaining, source }
 */
async function getDailyQuotaHybrid(gmailAccount) {
  const MAX_QUOTA = 40;
  const today = getTodayUTC();
  
  try {
    let emailsSent = await getDailyQuotaCount(gmailAccount);
    let source = 'counter';
    
    // Fallback to sendLog if counter failed
    if (emailsSent === null) {
      console.warn(`⚠️ [QUOTA-SERVICE] Counter failed, using sendLog fallback`);
      
      const todayStart = new Date();
      todayStart.setUTCHours(0, 0, 0, 0);
      
      const sendLogSnapshot = await db
        .collectionGroup("sendLog")
        .where("gmailAccount", "==", gmailAccount)
        .where("sentAt", ">=", todayStart.getTime())
        .where("status", "==", "sent")
        .get();
      
      emailsSent = sendLogSnapshot.size;
      source = 'sendLog_fallback';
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
    console.error(`❌ [QUOTA-SERVICE] Error in hybrid lookup:`, error);
    return {
      emailsSent: 0,
      remaining: MAX_QUOTA,
      maxQuota: MAX_QUOTA,
      source: 'error_default',
      error: error.message
    };
  }
}

// ═══════════════════════════════════════════════════════════════
// LEGACY COMPATIBILITY WRAPPERS (quotaManager.js API)
// ═══════════════════════════════════════════════════════════════

/**
 * Get quota status (quotaManager.js compatibility)
 * Wraps getDailyQuotaHybrid for backward compatibility
 * 
 * @param {string} gmailAccount - Gmail account email
 * @returns {Promise<Object>} Quota status object
 */
async function getQuotaStatus(gmailAccount) {
  console.log(`📊 [QUOTA-SERVICE] getQuotaStatus (legacy wrapper) for ${gmailAccount}`);
  
  try {
    const hybrid = await getDailyQuotaHybrid(gmailAccount);
    
    // Return format matching quotaManager.js
    return {
      count: hybrid.emailsSent,
      totalQuota: hybrid.maxQuota,
      lastReset: moment().startOf('day').toISOString(),
      available: hybrid.remaining,
      source: hybrid.source
    };
  } catch (error) {
    console.error('❌ [QUOTA-SERVICE] Error in getQuotaStatus:', error);
    throw new Error(`Failed to get quota status: ${error.message}`);
  }
}

/**
 * Get sending statistics (quotaManager.js compatibility)
 * Uses sendLog for historical data
 * 
 * @param {string} gmailAccount - Gmail account email
 * @param {number} days - Days to look back (default: 7)
 * @returns {Promise<Object>} Sending statistics
 */
async function getSendingStats(gmailAccount, days = 7) {
  console.log(`📈 [QUOTA-SERVICE] getSendingStats for ${gmailAccount} (${days} days)`);
  
  try {
    const startDate = moment().subtract(days, 'days').startOf('day').toDate();
    
    const logsSnapshot = await db.collection('globalSendLog')
      .where('userId', '==', gmailAccount)
      .where('sentAt', '>=', startDate.toISOString())
      .get();
    
    // Sort in-memory
    const sortedDocs = logsSnapshot.docs.sort((a, b) => {
      const aTime = a.data().sentAt ? new Date(a.data().sentAt).getTime() : 0;
      const bTime = b.data().sentAt ? new Date(b.data().sentAt).getTime() : 0;
      return bTime - aTime;
    });
    
    let totalSent = 0;
    let totalFailed = 0;
    let totalCampaigns = 0;
    const dailyStats = {};
    
    sortedDocs.forEach(doc => {
      const log = doc.data();
      totalSent += log.successfulSends || 0;
      totalFailed += log.failedSends || 0;
      totalCampaigns++;
      
      const day = moment(log.sentAt).format('YYYY-MM-DD');
      if (!dailyStats[day]) {
        dailyStats[day] = { sent: 0, failed: 0, campaigns: 0 };
      }
      dailyStats[day].sent += log.successfulSends || 0;
      dailyStats[day].failed += log.failedSends || 0;
      dailyStats[day].campaigns++;
    });
    
    return {
      totalSent,
      totalFailed,
      totalCampaigns,
      dailyStats,
      period: `${days} days`,
      gmailAccount
    };
  } catch (error) {
    console.error('❌ [QUOTA-SERVICE] Error getting stats:', error);
    throw error;
  }
}

/**
 * Get all accounts quota status (quotaManager.js compatibility)
 * Scans emailQuotas collection
 * 
 * @returns {Promise<Array>} Array of account quota info
 */
async function getAllAccountsQuotaStatus() {
  console.log(`🔧 [QUOTA-SERVICE] getAllAccountsQuotaStatus`);
  
  try {
    const quotasSnapshot = await db.collection('emailQuotas').get();
    const accounts = [];
    const today = getTodayUTC();
    
    for (const accountDoc of quotasSnapshot.docs) {
      const gmailAccount = accountDoc.id;
      const hybrid = await getDailyQuotaHybrid(gmailAccount);
      
      accounts.push({
        gmailAccount,
        count: hybrid.emailsSent,
        totalQuota: hybrid.maxQuota,
        available: hybrid.remaining,
        utilizationPercent: Math.round((hybrid.emailsSent / hybrid.maxQuota) * 100),
        lastReset: moment().startOf('day').toISOString(),
        source: hybrid.source
      });
    }
    
    return accounts.sort((a, b) => b.utilizationPercent - a.utilizationPercent);
  } catch (error) {
    console.error('❌ [QUOTA-SERVICE] Error getting all accounts:', error);
    throw error;
  }
}

// ═══════════════════════════════════════════════════════════════
// LEGACY COMPATIBILITY WRAPPERS (quotaManagerV2.js API)
// ═══════════════════════════════════════════════════════════════

/**
 * Calculate remaining quota from sendLog (quotaManagerV2.js compatibility)
 * Uses hybrid method with sendLog fallback
 * 
 * @param {string} gmailEmail - Gmail account email
 * @param {string} userUid - Firebase UID (unused in new system)
 * @returns {Promise<number>} Remaining quota
 */
async function calculateRemainingQuotaFromSendLog(gmailEmail, userUid) {
  // Note: For best performance, call getDailyQuotaHybrid() directly with caching
  try {
    const hybrid = await getDailyQuotaHybrid(gmailEmail);
    return hybrid.remaining;
  } catch (error) {
    console.error(`❌ [QUOTA-SERVICE] Error calculating quota for ${gmailEmail}:`, error);
    return 40; // Safe default
  }
}

/**
 * Calculate daily emails sent (quotaManagerV2.js compatibility)
 * Uses hybrid method
 * 
 * @param {string} gmailAccount - Gmail account email
 * @param {string} userUid - Firebase UID (unused)
 * @param {string} userEmail - User email (unused)
 * @returns {Promise<number>} Emails sent today
 */
async function calculateDailyEmailsSent(gmailAccount, userUid, userEmail) {
  console.log(`📊 [QUOTA-SERVICE] calculateDailyEmailsSent (legacy V2 wrapper)`);
  
  try {
    const hybrid = await getDailyQuotaHybrid(gmailAccount);
    return hybrid.emailsSent;
  } catch (error) {
    console.error(`❌ [QUOTA-SERVICE] Error in V2 wrapper:`, error);
    return 0;
  }
}

/**
 * Check quota availability (quotaManagerV2.js compatibility)
 * Uses hybrid method
 * 
 * @param {string} gmailAccount - Gmail account email
 * @param {string} userUid - Firebase UID (unused)
 * @param {string} userEmail - User email (unused)
 * @param {number} requestedCount - Emails to send
 * @returns {Promise<Object>} Quota availability status
 */
async function checkQuotaAvailability(gmailAccount, userUid, userEmail, requestedCount = 1) {
  console.log(`🔍 [QUOTA-SERVICE] checkQuotaAvailability (V2 wrapper)`);
  
  try {
    const hybrid = await getDailyQuotaHybrid(gmailAccount);
    
    return {
      available: hybrid.remaining >= requestedCount,
      dailySent: hybrid.emailsSent,
      maxDailyQuota: hybrid.maxQuota,
      remaining: hybrid.remaining
    };
  } catch (error) {
    console.error(`❌ [QUOTA-SERVICE] Error checking availability:`, error);
    return {
      available: false,
      dailySent: 0,
      maxDailyQuota: 40,
      remaining: 0
    };
  }
}

// ═══════════════════════════════════════════════════════════════
// VALIDATION & MONITORING
// ═══════════════════════════════════════════════════════════════

/**
 * Validate quota counter accuracy against sendLog
 * 
 * @param {string} gmailAccount - Gmail email address
 * @returns {Promise<Object>} Validation result
 */
async function validateQuotaCounter(gmailAccount) {
  try {
    const today = getTodayUTC();
    const counterCount = await getDailyQuotaCount(gmailAccount);
    
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    
    const sendLogSnapshot = await db
      .collectionGroup("sendLog")
      .where("gmailAccount", "==", gmailAccount)
      .where("sentAt", ">=", todayStart.getTime())
      .where("status", "==", "sent")
      .get();
    
    const sendLogCount = sendLogSnapshot.size;
    const match = counterCount === sendLogCount;
    
    return {
      gmailAccount,
      date: today,
      counter: counterCount,
      sendLog: sendLogCount,
      match,
      difference: counterCount - sendLogCount
    };
  } catch (error) {
    console.error(`❌ [QUOTA-SERVICE] Validation error:`, error);
    return {
      gmailAccount,
      error: error.message,
      match: false
    };
  }
}

// ═══════════════════════════════════════════════════════════════
// EXPORTS - UNIFIED API
// ═══════════════════════════════════════════════════════════════

module.exports = {
  // ═══ Core Functions (Primary API) ═══
  incrementQuotaCounter,
  getDailyQuotaCount,
  getRemainingQuota,
  getDailyQuotaHybrid,
  
  // ═══ Legacy quotaManager.js Compatibility ═══
  getQuotaStatus,
  getSendingStats,
  getAllAccountsQuotaStatus,
  
  // ═══ Legacy quotaManagerV2.js Compatibility ═══
  calculateRemainingQuotaFromSendLog, // Primary method for AFC /accounts-v2/current
  calculateDailyEmailsSent,
  checkQuotaAvailability,
  
  // ═══ Validation & Utilities ═══
  validateQuotaCounter,
  getTodayUTC,
  getNextUTCMidnight
};

/**
 * MEO AFC CONVERSION NOTES:
 * 
 * This unified service is directly ported from AFC's working implementation.
 * All legacy APIs are preserved for backward compatibility.
 * New code should use: getDailyQuotaHybrid() for reads
 *                      incrementQuotaCounter() for writes
 * 
 * The calculateRemainingQuotaFromSendLog() method is the one used by
 * AFC's /api/accounts-v2/current endpoint - this is our primary interface.
 */

