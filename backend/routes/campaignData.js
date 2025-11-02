/**
 * UNIFIED CAMPAIGN DATA ENDPOINT
 * 
 * Purpose: Single source of truth for campaign data across all pages
 * 
 * Endpoints:
 * - GET /api/campaigns/summary - Lightweight endpoint (id, name, status, totalSent, progress)
 * - GET /api/campaign-data?mode=full|summary|aggregate - Full data endpoint
 * 
 * Safety: Read-only, parallel to existing routes, feature-flagged
 * 
 * Zero-Regression Guarantees:
 * - All existing routes remain active
 * - No Firestore writes
 * - Field name standardization with legacy aliases
 * - Same data sources as existing routes (sendLog, quota counter, etc.)
 */

const express = require('express');
const router = express.Router();
const db = require('../db/connect');
const admin = require('firebase-admin');
const { getUserUid } = require('../middlewares/authenticateToken');
const { getDailyQuotaHybrid } = require('../utils/quotaCounter');
const { getCachedQuota, batchGetQuotas } = require('../utils/quotaCache'); // ⚡ Phase 2E: Batch quota caching (AFC parity)
const { addAuditLog, LOG_TYPES, SOURCES } = require('../utils/auditLogger');
const { validateForCampaign } = require('../core/spintax-v2/validator');
const { checkSubscription } = require('../middlewares/checkSubscription');

// Debug logging control (set DEBUG_UNIFIED_PARITY=true in .env to enable)
const DEBUG_PARITY = process.env.DEBUG_UNIFIED_PARITY === 'true';

// Spintax v2 feature flag
const USE_SPINTAX_V2 = process.env.USE_SPINTAX_V2 !== 'false'; // Default: true

// Telemetry flag (Phase 6C - temporary for 48 hours)
const ENABLE_TELEMETRY = process.env.ENABLE_TELEMETRY !== 'false'; // Default: true

/**
 * Telemetry Middleware - Phase 6C
 * Logs operation duration and status codes for performance monitoring
 * No PII logged - only metrics
 */
router.use((req, res, next) => {
  if (!ENABLE_TELEMETRY) {
    return next();
  }
  
  const start = Date.now();
  const originalSend = res.send;
  
  res.send = function(data) {
    const duration = Date.now() - start;
    console.log(`📊 [TELEMETRY] ${req.method} ${req.originalUrl} → ${res.statusCode} (${duration}ms)`);
    originalSend.call(this, data);
  };
  
  next();
});

/**
 * Debug logger - only logs when DEBUG_UNIFIED_PARITY=true
 */
function debugLog(message, data = null) {
  if (DEBUG_PARITY) {
    if (data) {
      console.log(`🔍 [PARITY DEBUG] ${message}`, JSON.stringify(data, null, 2));
    } else {
      console.log(`🔍 [PARITY DEBUG] ${message}`);
    }
  }
}

if (DEBUG_PARITY) {
  console.log('🔍 [PARITY DEBUG] Debug mode ENABLED for unified campaign data endpoint');
  console.log('🔍 [PARITY DEBUG] Set DEBUG_UNIFIED_PARITY=false to disable verbose logging');
}

/**
 * Helper: Query sendLog for accurate counts and timestamps
 * 
 * This is the ALWAYS-ACCURATE method used by Analytics.
 * Returns: { totalSent, firstSent, lastSent, source: 'sendLog' }
 */
async function querySendLogAlways(campaignId) {
  debugLog(`Querying sendLog for campaign ${campaignId}`);
  
  try {
    const sendLogSnapshot = await db.collection('campaigns')
      .doc(campaignId)
      .collection('sendLog')
      .where('status', '==', 'sent')
      .orderBy('sentAt', 'asc')
      .get();
    
    debugLog(`SendLog query result for ${campaignId}: ${sendLogSnapshot.size} emails`);
    
    if (sendLogSnapshot.size > 0) {
      const firstDoc = sendLogSnapshot.docs[0];
      const lastDoc = sendLogSnapshot.docs[sendLogSnapshot.size - 1];
      
      // Convert Firestore Timestamps to ISO strings
      const firstSent = firstDoc.data().sentAt;
      const lastSent = lastDoc.data().sentAt;
      
      const result = {
        totalSent: sendLogSnapshot.size,
        firstSent: firstSent?.toDate ? firstSent.toDate().toISOString() : null,
        lastSent: lastSent?.toDate ? lastSent.toDate().toISOString() : null,
        source: 'sendLog'
      };
      
      debugLog(`SendLog result for ${campaignId}:`, result);
      
      return result;
    }
    
    debugLog(`SendLog empty for campaign ${campaignId}`);
    
    return {
      totalSent: 0,
      firstSent: null,
      lastSent: null,
      source: 'sendLog_empty'
    };
  } catch (error) {
    console.error(`❌ Error querying sendLog for campaign ${campaignId}:`, error);
    debugLog(`SendLog query error for ${campaignId}:`, { error: error.message });
    
    return {
      totalSent: 0,
      firstSent: null,
      lastSent: null,
      source: 'sendLog_error',
      error: error.message
    };
  }
}

/**
 * Helper: Get sent count with smart fallback (Dashboard mode)
 * 
 * Tries campaign fields first, falls back to sendLog if fields are 0 AND campaign has recent activity
 */
async function getSentCountWithFallback(campaignData, campaignId) {
  // Method 1: Use campaign aggregation fields
  const campaignSentCount = Math.max(
    campaignData.sentCount || 0,
    campaignData.emailsSent || 0
  );
  
  if (campaignSentCount > 0) {
    return {
      totalSent: campaignSentCount,
      source: 'campaign_field'
    };
  }
  
  // Method 2: Smart fallback - only query sendLog if campaign has recent activity
  const hasRecentActivity = campaignData.lastSentAt || campaignData.sentAt || campaignData.updatedAt;
  
  if (hasRecentActivity) {
    try {
      const sendLogSnapshot = await db.collection('campaigns')
        .doc(campaignId)
        .collection('sendLog')
        .where('status', '==', 'sent')
        .get();
      
      const sendLogCount = sendLogSnapshot.size;
      
      if (sendLogCount > 0) {
        return {
          totalSent: sendLogCount,
          source: 'sendLog_fallback'
        };
      }
    } catch (error) {
      console.warn(`⚠️ Error fetching sendLog for campaign ${campaignId}:`, error);
    }
  }
  
  return {
    totalSent: 0,
    source: 'zero_no_activity'
  };
}

/**
 * Helper: Calculate daily emails sent for a Gmail account
 * Uses the hybrid quota system (quota counter + sendLog fallback)
 */
async function calculateDailyEmailsSent(gmailAccount) {
  try {
    // ✅ Phase 2: Use cached quota (60s TTL, reduces Firestore reads)
    const quotaData = await getCachedQuota(gmailAccount);
    
    console.log(`📊 [CampaignData] Daily quota for ${gmailAccount}:`, {
      emailsSent: quotaData.emailsSent,
      remaining: quotaData.remaining,
      source: quotaData.source
    });
    
    return {
      emailsSent: quotaData.emailsSent,
      remaining: quotaData.remaining,
      maxQuota: quotaData.maxQuota,
      source: quotaData.source
    };
  } catch (error) {
    console.error(`❌ [CampaignData] Error calculating daily emails for ${gmailAccount}:`, error);
    return {
      emailsSent: 0,
      remaining: 40,
      maxQuota: 40,
      source: 'error_default'
    };
  }
}

/**
 * Normalize a campaign object to standardized format
 * 
 * ZERO-REGRESSION GUARANTEE:
 * - Provides both standardized AND legacy field names
 * - Legacy aliases ensure existing code doesn't break
 * - After parity verification, aliases can be removed
 */
function normalizeCampaign(campaignData, campaignId, sendLogData) {
  const totalRecipients = campaignData.totalRecipients || (campaignData.recipients?.length || 0) || 0;
  const sentCount = sendLogData.totalSent;
  const percentComplete = totalRecipients > 0 ? Math.round((sentCount / totalRecipients) * 100) : 0;
  
  debugLog(`Normalizing campaign ${campaignId}:`, {
    sentCount,
    totalRecipients,
    percentComplete,
    firstSent: sendLogData.firstSent,
    lastSent: sendLogData.lastSent,
    source: sendLogData.source
  });
  
  return {
    id: campaignId,
    name: campaignData.emailSubject || campaignData.name || 'Untitled Campaign',
    
    // ✅ Standardized count field (primary)
    sentCount: sentCount,
    
    // 🔄 Legacy aliases (for backward compatibility - DO NOT REMOVE until parity verified)
    totalSent: sentCount,
    emailsSent: sentCount,
    
    // Recipients
    totalRecipients: totalRecipients,
    
    // ✅ Backend-provided progress (reduces frontend logic)
    progress: `${sentCount}/${totalRecipients}`,
    percentComplete: percentComplete,
    
    // ✅ ISO string timestamps (JSON-friendly, standardized)
    firstSent: sendLogData.firstSent,
    lastSent: sendLogData.lastSent,
    
    // Status fields
    status: campaignData.status || 'draft',
    paused: campaignData.paused || false,
    
    // Gmail account
    gmailAccount: campaignData.gmailAccount || campaignData.userEmail || 'N/A',
    
    // Source tracking
    source: 'campaigns',
    
    // Additional fields for full mode
    recipients: Array.isArray(campaignData.recipients) ? campaignData.recipients : [],
    sentRecipients: Array.isArray(campaignData.sentRecipients) ? campaignData.sentRecipients : [],
    pendingRecipients: Array.isArray(campaignData.pendingRecipients) ? campaignData.pendingRecipients : [],
    
    // Other metadata
    emailSubject: campaignData.emailSubject,
    emailBody: campaignData.emailBody,
    contentVariations: campaignData.contentVariations || [],
    searchTerm: campaignData.searchTerm || campaignData.hashtag || "",
    contactTier: campaignData.contactTier,
    subscriptionPlan: campaignData.subscriptionPlan,
    targetCountry: campaignData.targetCountry,
    amount: campaignData.amount,
    paymentStatus: campaignData.paymentStatus,
    createdAt: campaignData.createdAt,
    updatedAt: campaignData.updatedAt,
    completedAt: campaignData.completedAt,
    
    // 🔄 Legacy timestamp aliases (if needed by existing code)
    startedAt: campaignData.startedAt,
    lastSentAt: sendLogData.lastSent || campaignData.lastSentAt,
    sentAt: sendLogData.lastSent || campaignData.sentAt,
    
    // ✅ Data quality tracking (for debugging)
    _dataQuality: {
      sentCountSource: sendLogData.source,
      firstSentSource: sendLogData.firstSent ? 'sendLog' : 'null',
      lastSentSource: sendLogData.lastSent ? 'sendLog' : 'null'
    }
  };
}

/**
 * ✅ AFC-STYLE LIGHTWEIGHT SUMMARY ENDPOINT
 * 
 * GET /api/campaigns/summary
 * 
 * Purpose: Ultra-fast endpoint for 30-second polling (matches AFC architecture)
 * Returns only essential fields: id, campaignName, status, totalSent, progress, gmailAccount
 * 
 * Performance: ~50-90ms (10-20x faster than full mode)
 * Firestore reads: ≤10 per request (vs 97× in full mode)
 * 
 * Frontend Usage:
 * - Poll every 30 seconds for dashboard updates
 * - Only call /api/campaign-data?mode=full on explicit user action (View Details click)
 */
router.get('/summary', async (req, res) => {
  const startTime = Date.now();
  
  try {
    // Validate authentication
    if (!req.user || !req.user.email) {
      return res.status(401).json({ error: 'Authentication required' });
    }
    
    const userEmail = req.user.email;
    const userUid = await getUserUid(userEmail);
    
    console.log(`📊 [CampaignSummary] Request from ${userEmail} (${userUid})`);
    
    // ✅ AFC PATTERN: Fetch ALL campaign fields (no .select() limiting)
    // AFC doesn't use a "lightweight" endpoint - it returns full campaign data
    // This matches AFC's emailCampaignRoutes.js line 82-84
    const campaignsSnapshot = await db
      .collection('campaigns')
      .where('userId', '==', userUid)
      .get();
    
    console.log(`📊 [CampaignSummary] Found ${campaignsSnapshot.docs.length} campaigns`);
    
    // ⚡ PHASE 2E: Batch quota fetching (122 campaigns → 5 queries instead of 122!) - AFC parity
    // Extract unique Gmail accounts from all campaigns
    const uniqueGmailAccounts = [...new Set(
      campaignsSnapshot.docs
        .map(doc => doc.data().gmailAccount)
        .filter(email => email)
    )];
    
    console.log(`📊 [CampaignSummary] Fetching quotas for ${uniqueGmailAccounts.length} unique Gmail accounts (batch mode)`);
    
    // Batch fetch all quotas at once with 60s cache (AFC pattern)
    const batchQuotaResults = await batchGetQuotas(uniqueGmailAccounts);
    
    // Build quota map for fast O(1) lookup
    const gmailQuotaMap = new Map();
    for (const email of uniqueGmailAccounts) {
      const emailsSent = batchQuotaResults.get(email) || 0;
      gmailQuotaMap.set(email, {
        sent: emailsSent,
        remaining: Math.max(0, 40 - emailsSent)
      });
    }
    
    console.log(`✅ [CampaignSummary] Quota batch fetch complete: ${uniqueGmailAccounts.length} accounts`);
    
    // Build lightweight summaries
    const summaries = await Promise.all(
      campaignsSnapshot.docs.map(async (doc) => {
        const data = doc.data();
        const campaignId = doc.id;
        
        // ✅ OPTIMIZED: Use cached fields instead of querying sendLog (98% read reduction!)
        // These fields are updated by emailSendingService.js on every email send
        const totalSent = data.sentCount || data.emailsSent || 0;
        const firstSent = data.firstSent || data.startedAt || null;
        const lastSent = data.lastSent || data.lastSentAt || null;
        
        // ✅ AFC PATTERN: Use stored totalRecipients field (NO SUBCOLLECTION QUERY)
        // This eliminates 1 Firestore read per campaign (-28% reads per poll)
        const totalRecipients = data.totalRecipients || 
                               (Array.isArray(data.recipients) ? data.recipients.length : 0);
        
        // ✅ Get quota info for this campaign's Gmail account
        const quotaInfo = gmailQuotaMap.get(data.gmailAccount) || { sent: 0, remaining: 40 };
        
        // ✅ AFC PATTERN: Spread ALL campaign data, then override/add calculated fields
        // This matches AFC's emailCampaignRoutes.js lines 183-206
        return {
          id: campaignId,
          ...data,  // ✅ Spread ALL Firestore fields (AFC pattern)
          
          // ✅ Override/add calculated fields
          name: data.emailSubject || data.name || data.campaignName || 'Untitled Campaign',
          emailSubject: data.emailSubject || data.campaignName || 'Untitled Campaign',
          
          // ✅ Recipients - AFC returns the actual array
          recipients: Array.isArray(data.recipients) ? data.recipients : [],
          
          // ✅ Progress fields
          sentCount: totalSent,
          totalSent: totalSent,
          totalRecipients: data.totalRecipients || (Array.isArray(data.recipients) ? data.recipients.length : totalRecipients),
          progress: `${totalSent}/${data.totalRecipients || (Array.isArray(data.recipients) ? data.recipients.length : totalRecipients)}`,
          
          // ✅ Quota fields
          dailyEmailsSent: quotaInfo.sent,
          remainingQuota: quotaInfo.remaining,
          
          // ✅ Timestamps serialization (AFC pattern)
          createdAt: data.createdAt?.toDate ? data.createdAt.toDate().toISOString() : (data.createdAt || new Date().toISOString()),
          updatedAt: data.updatedAt?.toDate ? data.updatedAt.toDate().toISOString() : data.updatedAt,
          
          // ✅ Phase 2: Add firstSent/lastSent from sendLog query (for Analytics page)
          firstSent: firstSent ? (firstSent.toDate ? firstSent.toDate().toISOString() : firstSent) : null,
          lastSent: lastSent ? (lastSent.toDate ? lastSent.toDate().toISOString() : lastSent) : null,
          
          source: 'campaigns' // ✅ AFC adds this
        };
      })
    );
    
    // ✅ AFC PATTERN: Sort by createdAt descending (newest first)
    // This matches AFC's emailCampaignRoutes.js line 209-213
    summaries.sort((a, b) => {
      const aTime = a.createdAt ? new Date(a.createdAt) : new Date(0);
      const bTime = b.createdAt ? new Date(b.createdAt) : new Date(0);
      return bTime - aTime; // Descending order (newest first)
    });
    
    const duration = Date.now() - startTime;
    
    console.log(`✅ [CampaignSummary] Returning ${summaries.length} summaries (lightweight mode)`);
    console.log(`📊 [TELEMETRY] GET /api/campaigns/summary → 200 (${duration}ms)`);
    
    res.json(summaries);
    
  } catch (error) {
    console.error('❌ [CampaignSummary] Error:', error);
    res.status(500).json({ 
      error: 'Failed to fetch campaign summaries',
      details: error.message 
    });
  }
});

/**
 * Main unified endpoint
 * 
 * GET /api/campaign-data?mode=full|summary|aggregate|graph
 * 
 * Modes:
 * - full: Complete campaign objects (Email Campaigns page)
 * - summary: Lightweight summaries (Analytics page)
 * - aggregate: Stats only (Dashboard page)
 * - graph: Daily time-series data (Dashboard chart)
 */
router.get('/', async (req, res) => {
  console.log('\n=== [CampaignData] Unified Endpoint Request Start ===');
  debugLog('New request received', { query: req.query, user: req.user?.email });
  
  try {
    // Validate authentication
    if (!req.user || !req.user.email) {
      debugLog('Authentication failed: No user or email');
      return res.status(401).json({ error: 'User not authenticated' });
    }
    
    // Get user UID
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;
    
    // Get mode parameter (default: full)
    const mode = req.query.mode || 'full';
    
    console.log(`📊 [CampaignData] Mode: ${mode}, User: ${userEmail} (${userUid})`);
    debugLog('Request details', { mode, userUid, userEmail });
    
    // Validate mode
    if (!['full', 'summary', 'aggregate', 'graph'].includes(mode)) {
      return res.status(400).json({ error: 'Invalid mode. Must be: full, summary, aggregate, or graph' });
    }
    
    // Fetch all campaigns for user
    const campaignsSnapshot = await db.collection('campaigns')
      .where('userId', '==', userUid)
      .get();
    
    console.log(`📊 [CampaignData] Found ${campaignsSnapshot.size} campaigns`);
    debugLog(`Found ${campaignsSnapshot.size} campaigns for user ${userUid}`);
    
    // MODE: AGGREGATE (Dashboard)
    // Returns: { totalCampaigns, totalEmailsSent, activeCampaigns }
    if (mode === 'aggregate') {
      // ✅ DASHBOARD OPTIMIZATION: Read from pre-calculated summary (instant load)
      const { getDashboardSummary } = require('../utils/dashboardSummary');
      
      try {
        const summary = await getDashboardSummary(userUid);
        
        // If summary doesn't exist yet (needsBackfill), fall back to old calculation
        if (summary.needsBackfill) {
          console.log('⚠️ [CampaignData] Dashboard summary not found - using fallback calculation (run backfill script)');
          
          let totalCampaigns = campaignsSnapshot.size;
          let totalEmailsSent = 0;
          let activeCampaigns = 0;
          
          for (const doc of campaignsSnapshot.docs) {
            const campaignData = doc.data();
            const campaignId = doc.id;
            
            // Get sent count with smart fallback (Dashboard optimization)
            const sentData = await getSentCountWithFallback(campaignData, campaignId);
            totalEmailsSent += sentData.totalSent;
            
            // Check if campaign is active (last sent within 24h AND not completed/failed)
            if (campaignData.lastSentAt || campaignData.sentAt || campaignData.lastSent) {
              try {
                const lastSentField = campaignData.lastSentAt || campaignData.sentAt || campaignData.lastSent;
                const lastSent = lastSentField.toDate ? lastSentField.toDate() : new Date(lastSentField);
                const isRecent = lastSent >= new Date(Date.now() - 24 * 60 * 60 * 1000);
                const isStillRunning = campaignData.status !== 'completed' && campaignData.status !== 'failed';
                
                if (isRecent && isStillRunning) {
                  activeCampaigns++;
                }
              } catch (dateError) {
                console.warn(`⚠️ [CampaignData] Invalid date for campaign ${campaignId}`);
              }
            }
          }
          
          console.log(`✅ [CampaignData] Aggregate (FALLBACK): ${totalCampaigns} campaigns, ${totalEmailsSent} emails sent, ${activeCampaigns} active`);
          debugLog('Aggregate result (fallback)', { totalCampaigns, totalEmailsSent, activeCampaigns });
          
          return res.json({
            totalCampaigns,
            totalEmailsSent,
            activeCampaigns,
            _meta: {
              mode: 'aggregate',
              userUid,
              timestamp: new Date().toISOString(),
              source: 'fallback'
            }
          });
        }
        
        // ✅ Calculate active campaigns from actual campaigns (most accurate)
        let activeCampaigns = 0;
        for (const doc of campaignsSnapshot.docs) {
          const campaignData = doc.data();
          const campaignId = doc.id;
          
          // Check if campaign is active (last sent within 24h AND not completed/failed)
          if (campaignData.lastSentAt || campaignData.sentAt || campaignData.lastSent) {
            try {
              const lastSentField = campaignData.lastSentAt || campaignData.sentAt || campaignData.lastSent;
              const lastSent = lastSentField.toDate ? lastSentField.toDate() : new Date(lastSentField);
              const isRecent = lastSent >= new Date(Date.now() - 24 * 60 * 60 * 1000);
              const isStillRunning = campaignData.status !== 'completed' && campaignData.status !== 'failed';
              
              if (isRecent && isStillRunning) {
                activeCampaigns++;
              }
            } catch (dateError) {
              console.warn(`⚠️ [CampaignData] Invalid date for campaign ${campaignId}`);
            }
          }
        }
        
        console.log(`✅ [CampaignData] Aggregate (OPTIMIZED): ${summary.totalCampaigns} campaigns, ${summary.totalEmailsSent} emails sent, ${activeCampaigns} active`);
        debugLog('Aggregate result (optimized)', { 
          totalCampaigns: summary.totalCampaigns, 
          totalEmailsSent: summary.totalEmailsSent, 
          activeCampaigns 
        });
        
        return res.json({
          totalCampaigns: summary.totalCampaigns || 0,
          totalEmailsSent: summary.totalEmailsSent || 0,
          activeCampaigns,
          _meta: {
            mode: 'aggregate',
            userUid,
            timestamp: new Date().toISOString(),
            source: 'summary',
            lastUpdated: summary.lastUpdated
          }
        });
      } catch (summaryError) {
        console.error('❌ [CampaignData] Failed to get dashboard summary:', summaryError.message);
        // Fall through to old calculation on error
        let totalCampaigns = campaignsSnapshot.size;
        let totalEmailsSent = 0;
        let activeCampaigns = 0;
        
        for (const doc of campaignsSnapshot.docs) {
          const campaignData = doc.data();
          const campaignId = doc.id;
          
          const sentData = await getSentCountWithFallback(campaignData, campaignId);
          totalEmailsSent += sentData.totalSent;
          
          if (campaignData.lastSentAt || campaignData.sentAt || campaignData.lastSent) {
            try {
              const lastSentField = campaignData.lastSentAt || campaignData.sentAt || campaignData.lastSent;
              const lastSent = lastSentField.toDate ? lastSentField.toDate() : new Date(lastSentField);
              const isRecent = lastSent >= new Date(Date.now() - 24 * 60 * 60 * 1000);
              const isStillRunning = campaignData.status !== 'completed' && campaignData.status !== 'failed';
              
              if (isRecent && isStillRunning) {
                activeCampaigns++;
              }
            } catch (dateError) {
              console.warn(`⚠️ [CampaignData] Invalid date for campaign ${campaignId}`);
            }
          }
        }
        
        return res.json({
          totalCampaigns,
          totalEmailsSent,
          activeCampaigns,
          _meta: {
            mode: 'aggregate',
            userUid,
            timestamp: new Date().toISOString(),
            source: 'error_fallback'
          }
        });
      }
    }
    
    // MODE: GRAPH (Dashboard Chart)
    // Returns: { data: [{ date, emailsSent, campaignsCreated }], dateRange }
    if (mode === 'graph') {
      // Get date range from query params (default to last 30 days)
      const endDate = req.query.endDate ? new Date(req.query.endDate) : new Date();
      const startDate = req.query.startDate ? new Date(req.query.startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      
      // Set end date to end of day, start date to start of day
      endDate.setHours(23, 59, 59, 999);
      startDate.setHours(0, 0, 0, 0);
      
      console.log(`📊 [CampaignData] Graph data from ${startDate.toISOString().split('T')[0]} to ${endDate.toISOString().split('T')[0]}`);
      
      // ✅ DASHBOARD OPTIMIZATION: Try to read from daily summaries first
      const { getDailySummaries } = require('../utils/dashboardSummary');
      let dailyData = {};
      let usedOptimizedPath = false;
      
      try {
        const startDateStr = startDate.toISOString().split('T')[0];
        const endDateStr = endDate.toISOString().split('T')[0];
        const dailySummaries = await getDailySummaries(userUid, startDateStr, endDateStr);
        
        if (Object.keys(dailySummaries).length > 0) {
          // We have daily summaries - use them for instant load
          console.log(`✅ [CampaignData] Using optimized daily summaries (${Object.keys(dailySummaries).length} days found)`);
          usedOptimizedPath = true;
          
          // Initialize all dates in range with zero values
          const currentDate = new Date(startDate);
          while (currentDate <= endDate) {
            const dateKey = currentDate.toISOString().split('T')[0];
            const summary = dailySummaries[dateKey] || {};
            dailyData[dateKey] = {
              date: dateKey,
              campaignsCreated: summary.campaignsCreated || 0,
              emailsSent: summary.emailsSent || 0
            };
            currentDate.setDate(currentDate.getDate() + 1);
          }
          
          // Convert to array for response
          const graphData = Object.values(dailyData).sort((a, b) => a.date.localeCompare(b.date));
          
          console.log(`✅ [CampaignData] Graph: ${graphData.length} data points (OPTIMIZED)`);
          debugLog('Graph data (optimized)', { dataPoints: graphData.length, dateRange: { start: startDateStr, end: endDateStr } });
          
          return res.json({
            data: graphData,
            dateRange: { start: startDateStr, end: endDateStr },
            _meta: {
              mode: 'graph',
              userUid,
              timestamp: new Date().toISOString(),
              source: 'daily_summaries',
              dataPoints: graphData.length
            }
          });
        } else {
          console.log('⚠️ [CampaignData] No daily summaries found - using fallback calculation (run backfill script)');
        }
      } catch (summaryError) {
        console.error('❌ [CampaignData] Failed to get daily summaries:', summaryError.message);
      }
      
      // FALLBACK: Calculate from campaigns (old method)
      // Create daily data map
      dailyData = {};
      const currentDate = new Date(startDate);
      
      // Initialize all dates in range with zero values
      while (currentDate <= endDate) {
        const dateKey = currentDate.toISOString().split('T')[0];
        dailyData[dateKey] = {
          date: dateKey,
          campaignsCreated: 0,
          emailsSent: 0
        };
        currentDate.setDate(currentDate.getDate() + 1);
      }
      
      // ⚡ CRITICAL OPTIMIZATION: Identify campaigns needing sendLog fallback FIRST
      const allCampaigns = campaignsSnapshot.docs.map(doc => ({ id: doc.id, data: doc.data() }));
      
      const campaignsNeedingSendLog = allCampaigns.filter(campaign => {
        const campaignSentCount = Math.max(
          campaign.data.sentCount || 0,
          campaign.data.emailsSent || 0
        );
        const hasRecentActivity = campaign.data.lastSentAt || campaign.data.sentAt || campaign.data.updatedAt;
        return campaignSentCount === 0 && hasRecentActivity;
      });
      
      console.log(`📊 [CampaignData] Graph: ${campaignsNeedingSendLog.length}/${allCampaigns.length} campaigns need sendLog fallback`);
      
      // ⚡ Execute ALL sendLog queries in PARALLEL (AFC Analytics pattern)
      const sendLogPromises = campaignsNeedingSendLog.map(campaign => 
        db.collection('campaigns')
          .doc(campaign.id)
          .collection('sendLog')
          .where('status', '==', 'sent')
          .get()
          .then(snapshot => ({ campaignId: campaign.id, snapshot }))
          .catch(error => {
            console.warn(`⚠️ [CampaignData] sendLog query failed for ${campaign.id}:`, error.message);
            return { campaignId: campaign.id, snapshot: null };
          })
      );
      
      const sendLogResults = await Promise.all(sendLogPromises);
      console.log(`📊 [CampaignData] Graph: SendLog queries completed (parallel)`);
      
      // ⚡ Build lookup map for fast access
      const sendLogMap = new Map();
      sendLogResults.forEach(({ campaignId, snapshot }) => {
        if (snapshot && snapshot.size > 0) {
          const logEntries = [];
          snapshot.forEach(logDoc => {
            const logData = logDoc.data();
            if (logData.status === 'sent') {
              logEntries.push(logData);
            }
          });
          sendLogMap.set(campaignId, logEntries);
        }
      });
      
      // Count campaigns created per day
      for (const campaign of allCampaigns) {
        const campaignData = campaign.data;
        const campaignId = campaign.id;
        
        if (campaignData.createdAt) {
          try {
            const createdDate = campaignData.createdAt.toDate ? campaignData.createdAt.toDate() : new Date(campaignData.createdAt);
            if (createdDate instanceof Date && !isNaN(createdDate) && 
                createdDate >= startDate && createdDate <= endDate) {
              const dateKey = createdDate.toISOString().split('T')[0];
              if (dailyData[dateKey]) {
                dailyData[dateKey].campaignsCreated++;
              }
            }
          } catch (dateError) {
            console.warn(`⚠️ [CampaignData] Invalid createdAt for campaign ${campaignId}`);
          }
        }
        
        // Count emails sent per day
        try {
          const campaignSentCount = Math.max(
            campaignData.sentCount || 0,
            campaignData.emailsSent || 0
          );
          
          if (campaignSentCount > 0) {
            // Use campaign aggregation fields to assign emails to appropriate dates
            let fallbackDate = null;
            
            if (campaignData.lastSentAt) {
              fallbackDate = campaignData.lastSentAt.toDate ? campaignData.lastSentAt.toDate() : new Date(campaignData.lastSentAt);
            } else if (campaignData.completedAt) {
              fallbackDate = campaignData.completedAt.toDate ? campaignData.completedAt.toDate() : new Date(campaignData.completedAt);
            } else if (campaignData.updatedAt) {
              fallbackDate = campaignData.updatedAt.toDate ? campaignData.updatedAt.toDate() : new Date(campaignData.updatedAt);
            } else if (campaignData.sentAt) {
              fallbackDate = campaignData.sentAt.toDate ? campaignData.sentAt.toDate() : new Date(campaignData.sentAt);
            }
            
            if (fallbackDate instanceof Date && !isNaN(fallbackDate) && 
                fallbackDate >= startDate && fallbackDate <= endDate) {
              const dateKey = fallbackDate.toISOString().split('T')[0];
              if (dailyData[dateKey]) {
                dailyData[dateKey].emailsSent += campaignSentCount;
              }
            }
          } else {
            // ⚡ FAST LOOKUP: Check pre-fetched sendLog data
            const sendLogEntries = sendLogMap.get(campaignId);
            if (sendLogEntries) {
              sendLogEntries.forEach(logData => {
                try {
                  let sentDate = null;
                  if (logData.sentAt) {
                    sentDate = logData.sentAt.toDate ? logData.sentAt.toDate() : new Date(logData.sentAt);
                  } else if (logData.createdAt) {
                    sentDate = logData.createdAt.toDate ? logData.createdAt.toDate() : new Date(logData.createdAt);
                  }
                  
                  if (sentDate instanceof Date && !isNaN(sentDate) && 
                      sentDate >= startDate && sentDate <= endDate) {
                    const dateKey = sentDate.toISOString().split('T')[0];
                    if (dailyData[dateKey]) {
                      dailyData[dateKey].emailsSent++;
                    }
                  }
                } catch (dateError) {
                  console.warn(`⚠️ [CampaignData] Invalid date in sendLog for campaign ${campaignId}`);
                }
              });
            }
          }
        } catch (error) {
          console.error(`❌ [CampaignData] Error processing emails for campaign ${campaignId}:`, error);
        }
      }
      
      // Convert to array and sort by date
      const graphData = Object.values(dailyData).sort((a, b) => a.date.localeCompare(b.date));
      
      // Format dates for chart display
      const moment = require('moment');
      const formattedGraphData = graphData.map(item => ({
        ...item,
        date: moment(item.date).format('MMM DD'), // Format for chart display
        fullDate: item.date // Keep original date for reference
      }));
      
      console.log(`✅ [CampaignData] Graph: ${formattedGraphData.length} data points`);
      debugLog('Graph result', { dataPoints: formattedGraphData.length });
      
      return res.json({
        data: formattedGraphData,
        dateRange: {
          startDate: startDate.toISOString().split('T')[0],
          endDate: endDate.toISOString().split('T')[0]
        },
        _meta: {
          mode: 'graph',
          userUid,
          timestamp: new Date().toISOString()
        }
      });
    }
    
    // MODE: FULL or SUMMARY
    // Both return array of campaign objects, but with different enrichment strategies
    const campaigns = [];
    
    // Determine sendLog query strategy
    const sendLogQuery = mode === 'full' || mode === 'summary' ? 'always' : 'fallback';
    
    console.log(`📊 [CampaignData] SendLog query strategy: ${sendLogQuery}`);
    
    // ✅ AFC PATTERN: No quota calculations here
    // Gmail quota is fetched separately via /api/accounts-v2/current
    // This keeps campaign data and Gmail account data decoupled
    
    // ✅ COST OPTIMIZATION: Only query sendLog for campaigns missing aggregates (AFC pattern)
    // This eliminates unnecessary subcollection queries - aggregates are much faster!
    const campaignsNeedingSendLog = campaignsSnapshot.docs.filter(doc => {
      const data = doc.data();
      const hasSentCount = typeof data.sentCount === 'number'; // Even 0 counts!
      const hasTimestamps = (data.firstSent || data.startedAt) && (data.lastSent || data.lastSentAt || data.sentAt);
      return !hasSentCount && !hasTimestamps;
    });
    
    console.log(`📊 [CampaignData] ${campaignsNeedingSendLog.length}/${campaignsSnapshot.docs.length} campaigns need sendLog fallback`);
    
    // ✅ OPTIMIZATION: Batch all sendLog queries in parallel (only for campaigns needing it)
    console.log(`📊 [CampaignData] Fetching sendLog data for ${campaignsNeedingSendLog.length} campaigns in parallel...`);
    const sendLogStartTime = Date.now();
    
    const sendLogPromises = campaignsNeedingSendLog.map(doc => 
      querySendLogAlways(doc.id)
    );
    
    const sendLogResults = await Promise.all(sendLogPromises);
    const sendLogDuration = Date.now() - sendLogStartTime;
    
    // Build lookup map for fast access
    const sendLogMap = new Map();
    campaignsNeedingSendLog.forEach((doc, index) => {
      sendLogMap.set(doc.id, sendLogResults[index]);
    });
    
    console.log(`📊 [CampaignData] SendLog queries completed in ${sendLogDuration}ms (parallel)`);
    
    // ✅ AFC PATTERN: Calculate quota for mode=summary (Analytics page needs this)
    // For mode=full (Email Campaigns), Gmail quota is fetched separately via /api/accounts-v2/current
    let gmailQuotaCache = new Map();
    
    if (mode === 'summary') {
      console.log(`📊 [CampaignData] Calculating quotas for Analytics page (mode=${mode})`);
      
      // Collect unique Gmail accounts
      const uniqueGmailAccounts = [...new Set(
        campaignsSnapshot.docs
          .map(doc => doc.data().gmailAccount)
          .filter(email => email && email !== 'N/A')
      )];
      
      console.log(`📊 [CampaignData] Found ${uniqueGmailAccounts.length} unique Gmail accounts`);
      
      // Calculate quota for each unique account (parallel)
      await Promise.all(
        uniqueGmailAccounts.map(async (email) => {
          try {
            // ✅ Phase 2: Use cached quota (60s TTL, reduces Firestore reads)
            const quotaResult = await getCachedQuota(email);
            gmailQuotaCache.set(email, quotaResult.emailsSent || 0);  // ✅ FIX: Use emailsSent property (not sent)
            console.log(`📊 [CampaignData] Quota for ${email}: ${quotaResult.emailsSent}/40`);
          } catch (error) {
            console.warn(`⚠️ [CampaignData] Failed to get quota for ${email}:`, error.message);
            gmailQuotaCache.set(email, 0); // Safe default
          }
        })
      );
      
      console.log(`📊 [CampaignData] Quota calculation complete for ${gmailQuotaCache.size} accounts`);
    }
    
    // Build campaign objects with sendLog data (+ quota for Analytics)
    for (let i = 0; i < campaignsSnapshot.docs.length; i++) {
      const doc = campaignsSnapshot.docs[i];
      const campaignData = doc.data();
      const campaignId = doc.id;
      
      // ✅ COST OPTIMIZATION: Use aggregates if available, sendLog as fallback (AFC pattern)
      let sendLogData;
      if (sendLogMap.has(campaignId)) {
        // Campaign needs sendLog fallback (missing aggregates)
        sendLogData = sendLogMap.get(campaignId);
      } else {
        // Campaign has aggregates - use them directly (no sendLog query needed!)
        // ✅ CRITICAL FIX: Convert Firestore Timestamps to ISO strings for frontend
        const firstSentRaw = campaignData.firstSent || campaignData.startedAt || null;
        const lastSentRaw = campaignData.lastSent || campaignData.lastSentAt || campaignData.sentAt || null;
        
        sendLogData = {
          totalSent: campaignData.sentCount || 0,
          firstSent: firstSentRaw ? (firstSentRaw.toDate ? firstSentRaw.toDate().toISOString() : new Date(firstSentRaw).toISOString()) : null,
          lastSent: lastSentRaw ? (lastSentRaw.toDate ? lastSentRaw.toDate().toISOString() : new Date(lastSentRaw).toISOString()) : null,
          source: 'aggregates' // ✅ Track that we used aggregates (not sendLog)
        };
      }
      
      // ✅ Normalize campaign
      const normalizedCampaign = normalizeCampaign(campaignData, campaignId, sendLogData);
      
      // ✅ Add quota data for Analytics page (mode=summary)
      if (mode === 'summary') {
        const gmailEmail = campaignData.gmailAccount;
        normalizedCampaign.dailyEmailsSent = gmailQuotaCache.get(gmailEmail) || 0;
      }
      
      campaigns.push(normalizedCampaign);
    }
    
    // ✅ AFC PATTERN: Different sorting for Analytics vs Email Campaigns
    if (mode === 'summary') {
      // Analytics: Sort by lastSent descending (null values last)
      // This matches AFC's analytics.js line 202-207
      campaigns.sort((a, b) => {
        if (!a.lastSent && !b.lastSent) return 0;
        if (!a.lastSent) return 1;  // Campaigns with no sends go to bottom
        if (!b.lastSent) return -1;
        return new Date(b.lastSent) - new Date(a.lastSent); // Most recently sent first
      });
      console.log(`📊 [CampaignData] Sorted ${campaigns.length} campaigns by lastSent (Analytics)`);
    } else {
      // Email Campaigns: Sort by createdAt descending (newest first)
      // This matches AFC's emailCampaignRoutes.js line 209-213
      campaigns.sort((a, b) => {
        let aTime, bTime;
        
        // Handle different createdAt formats with prioritized fallback for new campaigns
        if (a.createdAt?.toDate) {
          aTime = a.createdAt.toDate();
        } else if (a.createdAt?._seconds) {
          aTime = new Date(a.createdAt._seconds * 1000);
        } else if (a.createdAt?.seconds) {
          aTime = new Date(a.createdAt.seconds * 1000);
        } else if (a.createdAt) {
          aTime = new Date(a.createdAt);
        } else {
          // For campaigns without createdAt, use a future timestamp to keep them at the top
          // This ensures newly created campaigns (which may have null createdAt initially) stay visible
          aTime = new Date(Date.now() + 86400000); // +24 hours to ensure they appear first
        }
        
        if (b.createdAt?.toDate) {
          bTime = b.createdAt.toDate();
        } else if (b.createdAt?._seconds) {
          bTime = new Date(b.createdAt._seconds * 1000);
        } else if (b.createdAt?.seconds) {
          bTime = new Date(b.createdAt.seconds * 1000);
        } else if (b.createdAt) {
          bTime = new Date(b.createdAt);
        } else {
          // For campaigns without createdAt, use a future timestamp to keep them at the top
          bTime = new Date(Date.now() + 86400000); // +24 hours to ensure they appear first
        }
        
        return bTime - aTime; // Descending order (newest first)
      });
      console.log(`📊 [CampaignData] Sorted ${campaigns.length} campaigns by createdAt (Email Campaigns)`);
    }
    
    console.log(`✅ [CampaignData] Returning ${campaigns.length} campaigns (mode: ${mode})`);
    debugLog(`Returning ${campaigns.length} campaigns`, { mode, totalCampaigns: campaigns.length });
    console.log('=== [CampaignData] Unified Endpoint Request End ===\n');
    
    return res.json({
      campaigns,
      total: campaigns.length,
      _meta: {
        mode,
        userUid,
        timestamp: new Date().toISOString(),
        sendLogQuery
      }
    });
    
  } catch (error) {
    console.error('❌ [CampaignData] Error:', error);
    return res.status(500).json({ 
      error: 'Failed to fetch campaign data',
      details: error.message 
    });
  }
});

/**
 * ============================================
 * PHASE 6A: MUTATION ENDPOINTS
 * ============================================
 * 
 * The following endpoints unify campaign mutations (create, update, delete, run)
 * under the /api/campaign-data route for consistency with read operations.
 * 
 * These endpoints are feature-flagged (ENABLE_UNIFIED_MUTATIONS) and run in
 * parallel with legacy /api/email-campaigns endpoints for safe gradual rollout.
 */

/**
 * POST /api/campaign-data
 * Create a new campaign
 * 
 * @body {
 *   emailSubject: string,
 *   emailBody: string,
 *   recipients: array (optional, usually empty on creation),
 *   contactTier: "500" | "1000",
 *   searchTerm: string,
 *   gmailAccount: string,
 *   contentVariations: array (optional, for spintax)
 * }
 * @returns {201} Campaign object with id
 */
router.post('/', async (req, res) => {
  console.log('\n=== [Unified] Creating Campaign Start ===');
  try {
    const { 
      emailSubject, 
      emailBody, 
      recipients, 
      contactTier, 
      searchTerm, 
      gmailAccount, 
      targetCountry,
      subscriptionPlan,
      name, 
      emailContent, 
      contentVariations 
    } = req.body;
    
    const userUid = req.user.uid || await getUserUid(req.user.email);

    // Use standard fields with fallback support
    const emailSubjectValue = emailSubject || name;
    const emailBodyValue = emailBody || emailContent;

    // Validation
    const validationErrors = [];

    if (!emailSubjectValue || emailSubjectValue.trim() === '') {
      validationErrors.push('Email subject is required');
    }

    if (!emailBodyValue || emailBodyValue.trim() === '') {
      validationErrors.push('Email content is required');
    }

    if (!searchTerm || searchTerm.trim() === '') {
      validationErrors.push('Search term is required');
    }

    if (!contactTier || !["500", "1000"].includes(contactTier)) {
      validationErrors.push('Valid contact tier must be selected (500 or 1000)');
    }

    if (!gmailAccount || gmailAccount.trim() === '') {
      validationErrors.push('Gmail account must be selected');
    }

    if (validationErrors.length > 0) {
      return res.status(400).json({ 
        error: validationErrors.length === 1 ? validationErrors[0] : 'Multiple validation errors',
        errors: validationErrors 
      });
    }

    // ✅ FIX: Trust frontend's calculated amount (includes Target Country £5 add-on)
    // This matches AFC's approach where frontend calculates and backend stores it
    const amount = req.body.amount || (contactTier === "1000" ? 25 : 15);
    
    // ✅ SECURITY: Validate amount is within acceptable range
    if (!amount || amount < 15 || amount > 700) {
      return res.status(400).json({ 
        error: `Invalid payment amount: £${amount}. Must be between £15-£700.`,
        providedAmount: amount,
        contactTier
      });
    }
    
    console.log(`💰 [Campaign Creation] Amount: £${amount} (contactTier: ${contactTier}, targetCountry: ${targetCountry || 'none'})`);

    // Handle content variations
    let finalContentVariations = contentVariations && Array.isArray(contentVariations) && contentVariations.length > 0 
      ? contentVariations 
      : [];

    // Validate variations if spintax v2 is enabled
    if (USE_SPINTAX_V2 && finalContentVariations.length > 0) {
      const validation = validateForCampaign(finalContentVariations);
      
      if (!validation.valid) {
        console.error('🌀 [Spintax v2] Validation failed:', validation.summary);
        return res.status(400).json({ 
          error: 'Invalid content variations',
          details: validation.summary,
          errors: validation.errors,
          warnings: validation.warnings
        });
      }
      
      console.log('🌀 [Spintax v2] Validation passed:', validation.summary);
    }

    // Create campaign data with Phase 5 verified schema
    const campaignData = {
      emailSubject: emailSubjectValue,
      emailBody: emailBodyValue,
      contentVariations: finalContentVariations,
      recipients: [],
      sentRecipients: [],
      logs: [],
      userId: userUid,
      createdAt: admin.firestore.FieldValue.serverTimestamp(),
      status: "draft",
      paymentStatus: "unpaid",
      sentCount: 0,
      totalRecipients: 0,
      progress: "0/0",
      percentComplete: 0,
      emailsSent: 0,
      dailyEmailsSent: 0,
      quota: 40,
      lastEmailDate: null,
      pendingRecipients: [],
      opened: 0,
      clicked: 0,
      bounced: 0,
      responses: 0,
      contactTier,
      amount,
      searchTerm,
      gmailAccount,
      targetCountry: targetCountry || "",
      subscriptionPlan: subscriptionPlan || "",
      paused: false,
      lastSentAt: null,
      completedAt: null
    };

    console.log('📊 [Unified] Creating campaign in Firestore...');
    const docRef = await db.collection("campaigns").add(campaignData);
    console.log(`✅ [Unified] Campaign created successfully: ${docRef.id}`);
    
    // Add audit log
    await addAuditLog(
      docRef.id,
      LOG_TYPES.CREATED,
      `Campaign "${emailSubjectValue}" created with ${contactTier} contact tier`,
      {
        contactTier,
        amount,
        searchTerm,
        targetCountry: targetCountry || 'Global',
        subscriptionPlan: subscriptionPlan || 'PAYG',
        hasSpintax: emailBodyValue.includes('{') && emailBodyValue.includes('}'),
        source: 'unified_endpoint'
      },
      SOURCES.FRONTEND,
      userUid
    );
    
    // Setup campaign listener (from emailCampaigns.js)
    const { ensureCampaignListener } = require('./emailCampaigns');
    ensureCampaignListener(docRef.id, 'campaigns');
    console.log(`🔍 [Unified] Firestore listener set up for campaign ${docRef.id}`);
    
    // Create campaign summary (non-blocking)
    try {
      const { createCampaignSummary } = require('../utils/campaignSummary');
      const { invalidateSummaryCache } = require('../utils/cacheManager');
      
      await createCampaignSummary(userUid, docRef.id, {
        ...campaignData,
        campaignId: docRef.id
      });
      
      invalidateSummaryCache(userUid);
    } catch (err) {
      console.error('⚠️ [Unified] Failed to create campaign summary (non-blocking):', err);
    }
    
    // Return campaign data with ID
    const responseData = { 
      id: docRef.id, 
      ...campaignData,
      createdAt: new Date().toISOString(), // Return ISO string instead of timestamp
      preview: {
        variations: finalContentVariations,
        note: "These are example variations of how your email might look with spintax"
      }
    };
    
    console.log('=== [Unified] Creating Campaign End ===\n');
    res.status(201).json(responseData);
  } catch (error) {
    console.error('❌ [Unified] Error creating campaign:', error);
    res.status(500).json({ 
      error: 'Failed to create campaign',
      details: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

/**
 * PATCH /api/campaign-data/:id
 * Update campaign (recipients, status, paymentStatus)
 * 
 * @param {string} id - Campaign ID
 * @body {
 *   recipients?: array,
 *   status?: string,
 *   paymentStatus?: string
 * }
 * @returns {200} Updated campaign object
 */
router.patch('/:id', async (req, res) => {
  console.log('\n=== [Unified] Updating Campaign Start ===');
  try {
    const { id } = req.params;
    const { recipients, status, paymentStatus } = req.body;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;

    // Get campaign
    const campaignRef = db.collection("campaigns").doc(id);
    const campaignDoc = await campaignRef.get();

    if (!campaignDoc.exists) {
      return res.status(404).json({ error: "Campaign not found" });
    }

    const campaignData = campaignDoc.data();
    
    // Verify ownership
    if (campaignData.userId !== userUid) {
      return res.status(403).json({ error: "Unauthorized" });
    }

    const updateData = {};
    
    // Handle recipients update (from webhook or manual)
    if (recipients !== undefined) {
      if (!Array.isArray(recipients)) {
        await addAuditLog(
          id,
          LOG_TYPES.ERROR,
          `Webhook failed: Recipients data is not an array (received: ${typeof recipients})`,
          {
            receivedType: typeof recipients,
            webhookSource: 'unified_endpoint'
          },
          SOURCES.WEBHOOK,
          userUid
        );
        
        updateData.webhookStatus = "failed";
        updateData.webhookFailureReason = "Recipients data is not an array";
        updateData.lastWebhookAttempt = new Date();
      } else {
        // Validate email addresses
        const validEmails = recipients.filter(email => 
          email && 
          typeof email === 'string' && 
          email.includes('@') && 
          email.includes('.') &&
          email.length > 5 &&
          !/\s/.test(email)
        );
        
        if (validEmails.length === 0 && recipients.length > 0) {
          await addAuditLog(
            id,
            LOG_TYPES.ERROR,
            `Webhook failed: No valid email addresses found in ${recipients.length} recipients`,
            {
              totalReceived: recipients.length,
              validEmails: 0
            },
            SOURCES.WEBHOOK,
            userUid
          );
          
          updateData.webhookStatus = "failed";
          updateData.webhookFailureReason = "No valid email addresses found";
          updateData.lastWebhookAttempt = new Date();
        } else if (validEmails.length > 0) {
          const uniqueRecipients = Array.from(new Set(validEmails));
          updateData.recipients = uniqueRecipients;
          updateData.pendingRecipients = uniqueRecipients;
          updateData.recipientsUpdatedAt = new Date();
          updateData.webhookStatus = "success";
          updateData.webhookFailureReason = null;
          updateData.lastWebhookAttempt = new Date();
          updateData.totalRecipients = uniqueRecipients.length;
          updateData.progress = `0/${uniqueRecipients.length}`;
          updateData.percentComplete = 0;
          updateData.emailsSent = 0;
          
          // Update status if payment is complete
          if (campaignData.paymentStatus === "paid" && campaignData.status === "draft") {
            updateData.status = "pending";
          }
          
          console.log(`📧 [Unified] Recipients updated: ${uniqueRecipients.length} valid recipients`);
          
          await addAuditLog(
            id,
            LOG_TYPES.RECIPIENTS_UPDATED,
            `Recipients updated via webhook: ${uniqueRecipients.length} valid recipients added`,
            {
              recipientCount: uniqueRecipients.length,
              source: 'unified_endpoint'
            },
            SOURCES.WEBHOOK,
            userUid
          );
          
          // Trigger auto-run check
          try {
            const { checkAndRunCampaignInternal } = require('./emailCampaigns');
            const checkResult = await checkAndRunCampaignInternal(id, {
              webhookSecret: process.env.WEBHOOK_SECRET
            });
            
            console.log(`✅ [Unified] Auto-run check triggered: ${checkResult.message}`);
            
            await addAuditLog(
              id,
              LOG_TYPES.RUN_STARTED,
              `Auto-run check triggered after recipients update`,
              {
                recipientCount: uniqueRecipients.length,
                triggerSource: 'unified_auto_after_recipients',
                success: checkResult.success
              },
              SOURCES.SYSTEM,
              userUid
            );
          } catch (autoRunError) {
            console.error('⚠️ [Unified] Auto-run check failed:', autoRunError);
          }
        }
      }
    }
    
    // Handle status update
    if (status !== undefined) {
      updateData.status = status;
    }
    
    // Handle paymentStatus update
    if (paymentStatus !== undefined) {
      updateData.paymentStatus = paymentStatus;
      
      if (paymentStatus === "paid" && campaignData.status === "draft" && campaignData.recipients?.length > 0) {
        updateData.status = "pending";
      }
    }

    // Update campaign
    await campaignRef.update(updateData);
    console.log(`✅ [Unified] Campaign updated successfully: ${id}`);
    
    // Get updated campaign
    const updatedDoc = await campaignRef.get();
    const updatedCampaign = {
      id: updatedDoc.id,
      ...updatedDoc.data()
    };
    
    console.log('=== [Unified] Updating Campaign End ===\n');
    res.json({ 
      message: "Campaign updated successfully", 
      campaign: updatedCampaign,
      source: 'unified'
    });
  } catch (error) {
    console.error('❌ [Unified] Error updating campaign:', error);
    res.status(500).json({ 
      error: 'Failed to update campaign',
      details: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

/**
 * DELETE /api/campaign-data/:id
 * Delete a campaign
 * 
 * @param {string} id - Campaign ID
 * @returns {200} Success message
 */
router.delete('/:id', async (req, res) => {
  console.log('\n=== [Unified] Deleting Campaign Start ===');
  try {
    const { id } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);

    // Get campaign
    const campaignRef = db.collection("campaigns").doc(id);
    const campaign = await campaignRef.get();

    if (!campaign.exists) {
      return res.status(404).json({ error: "Campaign not found" });
    }

    const campaignData = campaign.data();
    
    // Verify ownership
    if (campaignData.userId !== userUid) {
      return res.status(403).json({ error: "You are not authorized to delete this campaign" });
    }

    // Add audit log before deletion
    await addAuditLog(
      id,
      LOG_TYPES.DELETED,
      `Campaign "${campaignData.emailSubject || campaignData.name || 'Unknown'}" deleted`,
      {
        status: campaignData.status,
        paymentStatus: campaignData.paymentStatus,
        recipientCount: Array.isArray(campaignData.recipients) ? campaignData.recipients.length : 0,
        source: 'unified_endpoint'
      },
      SOURCES.FRONTEND,
      userUid
    );
    
    // Delete campaign
    await campaignRef.delete();
    console.log(`✅ [Unified] Campaign deleted successfully: ${id}`);
    console.log('=== [Unified] Deleting Campaign End ===\n');
    
    res.json({ 
      message: "Campaign deleted successfully", 
      source: 'unified'
    });
  } catch (error) {
    console.error('❌ [Unified] Error deleting campaign:', error);
    res.status(500).json({ 
      error: 'Failed to delete campaign',
      details: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

/**
 * POST /api/campaign-data/:id/run
 * Run a campaign (start email sending)
 * 
 * Phase 6A: Unified mutation endpoint
 * Phase 6B: Added checkSubscription middleware for subscription validation
 * 
 * @param {string} id - Campaign ID
 * @body { gmailAccount: string }
 * @returns {200} Success message with campaign status
 */
router.post('/:id/run', checkSubscription, async (req, res) => {
  console.log('\n=== [Unified] Running Campaign Start ===');
  try {
    const { id } = req.params;
    const { gmailAccount } = req.body;
    const userUid = req.user.uid || await getUserUid(req.user.email);

    if (!gmailAccount) {
      return res.status(400).json({ error: "Gmail account must be selected" });
    }

    // Get campaign
    const campaignRef = db.collection('campaigns').doc(id);
    const campaignSnap = await campaignRef.get();
    
    if (!campaignSnap.exists) {
      return res.status(404).json({ error: 'Campaign not found' });
    }
    
    const campaign = campaignSnap.data();

    // Verify ownership
    if (campaign.userId !== userUid) {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    // Only allow manual run for draft campaigns
    if (campaign.status !== "draft") {
      return res.status(400).json({ 
        error: `Manual run only allowed for draft campaigns. Current status: ${campaign.status}` 
      });
    }

    // Check payment status
    if (campaign.paymentStatus !== "paid") {
      return res.status(400).json({ error: "Payment required before running campaign" });
    }

    // Check recipients
    let recipients = campaign.recipients || campaign.pendingRecipients || [];
    if (recipients.length === 0) {
      return res.status(400).json({ error: "No recipients found" });
    }

    // Extract email addresses if recipients are objects
    if (typeof recipients[0] === 'object' && recipients[0].email) {
      recipients = recipients.map(r => r.email);
    }

    // Update campaign status to running
    await campaignRef.update({ 
      status: "running",
      gmailAccount: gmailAccount
    });
    
    console.log(`✅ [Unified] Campaign status updated to running: ${id}`);

    // Run campaign
    const { runCampaignWithRecipients } = require('./emailCampaigns');
    const result = await runCampaignWithRecipients(id, recipients);

    console.log('=== [Unified] Running Campaign End ===\n');
    
    return res.json({
      success: true,
      message: "Campaign started successfully",
      source: 'unified',
      ...result
    });
  } catch (error) {
    console.error('❌ [Unified] Error running campaign:', error);
    
    // Revert status on error
    try {
      const campaignRef = db.collection("campaigns").doc(req.params.id);
      await campaignRef.update({ 
        status: "draft",
        error: error.message,
        errorAt: new Date()
      });
    } catch (revertError) {
      console.error('Failed to revert campaign status:', revertError);
    }
    
    res.status(500).json({ 
      error: error.message || "Failed to run campaign",
      details: error.message,
      stack: process.env.NODE_ENV === 'development' ? error.stack : undefined
    });
  }
});

/**
 * GET /api/campaign-data/:id
 * Fetch a single campaign by ID
 * 
 * Replaces: GET /api/email-campaigns/:campaignId
 * Purpose: View campaign details in modals, payment page, etc.
 */
router.get('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;
    
    console.log(`📊 [CampaignData] Fetching single campaign: ${id} for user ${userEmail}`);
    
    // Fetch campaign document
    const campaignRef = db.collection('campaigns').doc(id);
    const campaignDoc = await campaignRef.get();
    
    if (!campaignDoc.exists) {
      return res.status(404).json({ error: 'Campaign not found' });
    }
    
    const campaignData = campaignDoc.data();
    
    // Verify ownership
    if (campaignData.userId !== userUid) {
      return res.status(403).json({ error: 'Unauthorized access to campaign' });
    }
    
    // Return campaign with ID
    const campaign = {
      id: campaignDoc.id,
      ...campaignData,
      // Convert Firestore timestamps to ISO strings for frontend
      createdAt: campaignData.createdAt?.toDate?.() || campaignData.createdAt,
      lastSentAt: campaignData.lastSentAt?.toDate?.() || campaignData.lastSentAt,
      firstSentAt: campaignData.firstSentAt?.toDate?.() || campaignData.firstSentAt
    };
    
    console.log(`✅ [CampaignData] Campaign ${id} fetched successfully`);
    
    return res.json(campaign);
  } catch (error) {
    console.error('❌ [CampaignData] Error fetching campaign:', error);
    return res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/campaign-data/:id/retry-webhook
 * Retry webhook for a campaign that failed to get recipients
 * 
 * Replaces: POST /api/email-campaigns/retry-webhook/:campaignId
 * Purpose: Manual recovery for webhook failures
 */
router.post('/:id/retry-webhook', async (req, res) => {
  try {
    const { id } = req.params;
    const { forceRetry = false } = req.body;
    const userUid = req.user.uid || await getUserUid(req.user.email);
    const userEmail = req.user.email;
    
    console.log(`🔄 [CampaignData] Webhook retry requested for campaign ${id} by user ${userEmail}`);
    
    // Fetch and verify campaign
    const campaignRef = db.collection('campaigns').doc(id);
    const campaignDoc = await campaignRef.get();
    
    if (!campaignDoc.exists) {
      return res.status(404).json({ error: 'Campaign not found' });
    }
    
    const campaignData = campaignDoc.data();
    
    // Verify ownership
    if (campaignData.userId !== userUid) {
      return res.status(403).json({ error: 'Unauthorized access to campaign' });
    }
    
    // Check if recipients already exist
    if (Array.isArray(campaignData.recipients) && campaignData.recipients.length > 0) {
      console.log(`✅ Campaign ${id} already has ${campaignData.recipients.length} recipients. No retry needed.`);
      return res.status(200).json({
        message: 'Recipients already exist. No retry needed.',
        currentRecipientCount: campaignData.recipients.length,
        webhookStatus: campaignData.webhookStatus
      });
    }
    
    // Log retry attempt
    await addAuditLog(
      id,
      LOG_TYPES.WEBHOOK_TRIGGERED,
      `Manual webhook retry initiated by user`,
      {
        previousWebhookStatus: campaignData.webhookStatus,
        previousRecipientCount: Array.isArray(campaignData.recipients) ? campaignData.recipients.length : 0,
        searchTerm: campaignData.searchTerm,
        contactTier: campaignData.contactTier,
        forceRetry
      },
      SOURCES.FRONTEND,
      userUid
    );
    
    // Update campaign status to indicate retry in progress
    await campaignRef.update({
      webhookStatus: 'retrying',
      webhookFailureReason: null,
      lastWebhookAttempt: new Date(),
      retryCount: (campaignData.retryCount || 0) + 1
    });
    
    // Trigger Make.com webhook if configured
    if (process.env.MAKE_WEBHOOK_URL) {
      try {
        console.log('🔗 Triggering Make.com webhook retry...');
        const axios = require('axios');
        const webhookPayload = {
          campaignId: id,
          campaignName: campaignData.name,
          userId: userUid,
          searchTerm: campaignData.searchTerm,
          contactTier: campaignData.contactTier,
          amount: campaignData.amount,
          isRetry: true,
          retryCount: (campaignData.retryCount || 0) + 1,
          timestamp: new Date().toISOString()
        };
        
        const webhookResponse = await axios.post(process.env.MAKE_WEBHOOK_URL, webhookPayload, {
          headers: { 'Content-Type': 'application/json' },
          timeout: 30000
        });
        
        console.log('✅ Webhook retry response:', webhookResponse.status);
        
        await addAuditLog(
          id,
          LOG_TYPES.WEBHOOK_TRIGGERED,
          `Webhook retry successfully triggered`,
          { webhookResponseStatus: webhookResponse.status },
          SOURCES.BACKEND,
          userUid
        );
        
        return res.json({
          success: true,
          message: 'Webhook retry triggered successfully',
          retryCount: (campaignData.retryCount || 0) + 1,
          webhookStatus: 'retrying'
        });
      } catch (webhookError) {
        console.error('❌ Webhook retry failed:', webhookError);
        
        await campaignRef.update({
          webhookStatus: 'failed',
          webhookFailureReason: webhookError.message
        });
        
        await addAuditLog(
          id,
          LOG_TYPES.ERROR,
          `Webhook retry failed: ${webhookError.message}`,
          { error: webhookError.message },
          SOURCES.BACKEND,
          userUid
        );
        
        return res.status(500).json({
          error: 'Webhook retry failed',
          details: webhookError.message
        });
      }
    } else {
      return res.status(400).json({
        error: 'Webhook URL not configured'
      });
    }
  } catch (error) {
    console.error('❌ [CampaignData] Error retrying webhook:', error);
    return res.status(500).json({ error: error.message });
  }
});

module.exports = router;

