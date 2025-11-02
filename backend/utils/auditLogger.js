const admin = require('firebase-admin');
const db = require('../db/connect');

/**
 * Campaign Audit Logger
 * Tracks all key events in campaign lifecycle
 */

const LOG_TYPES = {
  CREATED: 'created',
  STATUS_UPDATED: 'status_updated',
  RECIPIENTS_UPDATED: 'recipients_updated',
  WEBHOOK_TRIGGERED: 'webhook_triggered',
  WEBHOOK_FAILED: 'webhook_failed',
  WEBHOOK_RETRIED: 'webhook_retried',
  RUN_STARTED: 'run_started',
  RUN_PAUSED: 'run_paused',
  RUN_COMPLETED: 'run_completed',
  PAYMENT_UPDATED: 'payment_updated',
  DELETED: 'deleted',
  ERROR: 'error'
};

const SOURCES = {
  FRONTEND: 'frontend',
  WEBHOOK: 'webhook',
  SYSTEM: 'system',
  MAKE_COM: 'make_com',
  CRON: 'cron'
};

/**
 * Add an audit log entry for a campaign
 * @param {string} campaignId - The campaign ID
 * @param {string} type - Log type from LOG_TYPES
 * @param {string} message - Human readable message
 * @param {object} metadata - Additional metadata
 * @param {string} source - Source from SOURCES
 * @param {string} userId - User ID who triggered the action
 */
async function addAuditLog(campaignId, type, message, metadata = {}, source = SOURCES.SYSTEM, userId = null) {
  try {
    if (!campaignId || !type || !message) {
      console.warn('❌ AuditLogger: Missing required parameters', { campaignId, type, message });
      return null;
    }

    // ✅ MIGRATION: Only check campaigns/ collection - single source of truth
    const campaignDoc = await db.collection('campaigns').doc(campaignId).get();
    const collectionName = 'campaigns';
    
    if (!campaignDoc.exists) {
      console.warn(`❌ AuditLogger: Campaign ${campaignId} not found in campaigns collection`);
      return null;
    }

    const logEntry = {
      timestamp: admin.firestore.FieldValue.serverTimestamp(),
      type,
      message,
      metadata: {
        ...metadata,
        updatedBy: userId,
        source,
        collection: collectionName
      }
    };

    // Add log to subcollection
    const logRef = await db.collection(collectionName)
      .doc(campaignId)
      .collection('logs')
      .add(logEntry);

    console.log(`📝 AuditLogger: Added log entry for campaign ${campaignId}:`, {
      type,
      message,
      source,
      logId: logRef.id
    });

    return logRef.id;
  } catch (error) {
    console.error('❌ AuditLogger: Error adding audit log:', error);
    return null;
  }
}

/**
 * Get recent audit logs for a campaign
 * @param {string} campaignId - The campaign ID
 * @param {number} limit - Number of logs to retrieve (default 5)
 * @returns {Array} Array of log entries
 */
async function getRecentLogs(campaignId, limit = 5) {
  try {
    if (!campaignId) {
      console.warn('❌ AuditLogger: Missing campaignId for getRecentLogs');
      return [];
    }

    // Try campaigns collection first
    let logsSnapshot = await db.collection('campaigns')
      .doc(campaignId)
      .collection('logs')
      .orderBy('timestamp', 'desc')
      .limit(limit)
      .get();

    // ✅ MIGRATION: No longer check legacy collection - campaigns/ is single source of truth

    const logs = [];
    logsSnapshot.forEach(doc => {
      logs.push({
        id: doc.id,
        ...doc.data()
      });
    });

    return logs;
  } catch (error) {
    console.error('❌ AuditLogger: Error getting recent logs:', error);
    return [];
  }
}

/**
 * Get all audit logs for a campaign
 * @param {string} campaignId - The campaign ID
 * @returns {Array} Array of all log entries
 */
async function getAllLogs(campaignId) {
  try {
    if (!campaignId) {
      console.warn('❌ AuditLogger: Missing campaignId for getAllLogs');
      return [];
    }

    // Try campaigns collection first
    let logsSnapshot = await db.collection('campaigns')
      .doc(campaignId)
      .collection('logs')
      .orderBy('timestamp', 'desc')
      .get();

    // ✅ MIGRATION: No longer check legacy collection - campaigns/ is single source of truth

    const logs = [];
    logsSnapshot.forEach(doc => {
      logs.push({
        id: doc.id,
        ...doc.data()
      });
    });

    return logs;
  } catch (error) {
    console.error('❌ AuditLogger: Error getting all logs:', error);
    return [];
  }
}

/**
 * Bulk add multiple audit log entries (for migration or batch operations)
 * @param {string} campaignId - The campaign ID
 * @param {Array} logEntries - Array of log entries to add
 */
async function bulkAddLogs(campaignId, logEntries) {
  try {
    if (!campaignId || !Array.isArray(logEntries) || logEntries.length === 0) {
      console.warn('❌ AuditLogger: Invalid parameters for bulkAddLogs');
      return [];
    }

    // ✅ MIGRATION: Only use campaigns/ collection - single source of truth
    const collectionName = 'campaigns';
    const campaignDoc = await db.collection('campaigns').doc(campaignId).get();
    if (!campaignDoc.exists) {
      console.warn(`❌ AuditLogger: Campaign ${campaignId} not found in campaigns collection for bulk logs`);
      return [];
    }

    const batch = db.batch();
    const logIds = [];

    logEntries.forEach(entry => {
      const logRef = db.collection(collectionName)
        .doc(campaignId)
        .collection('logs')
        .doc(); // Auto-generate ID

      const logEntry = {
        ...entry,
        timestamp: entry.timestamp || admin.firestore.FieldValue.serverTimestamp(),
        metadata: {
          ...entry.metadata,
          collection: collectionName
        }
      };

      batch.set(logRef, logEntry);
      logIds.push(logRef.id);
    });

    await batch.commit();
    console.log(`📝 AuditLogger: Bulk added ${logEntries.length} log entries for campaign ${campaignId}`);
    return logIds;
  } catch (error) {
    console.error('❌ AuditLogger: Error bulk adding logs:', error);
    return [];
  }
}

module.exports = {
  addAuditLog,
  getRecentLogs,
  getAllLogs,
  bulkAddLogs,
  LOG_TYPES,
  SOURCES
};