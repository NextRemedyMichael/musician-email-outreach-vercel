/**
 * FIREBASE CLOUD FUNCTIONS INDEX (Phase 6A.2)
 * 
 * Purpose: Export all Cloud Functions for deployment
 * 
 * Functions:
 * - updateActiveCampaigns: Scheduled (every 5 minutes)
 * - updateCompletedCampaigns: Scheduled (every hour)
 * - updateGlobalStats: Scheduled (daily at midnight)
 * - updateAnalyticsManual: HTTP callable (for testing)
 */

// Import scheduled analytics functions
const {
  updateActiveCampaigns,
  updateCompletedCampaigns,
  updateGlobalStats,
  updateAnalyticsManual
} = require('./aggregateAnalytics');

// Export all functions
exports.updateActiveCampaigns = updateActiveCampaigns;
exports.updateCompletedCampaigns = updateCompletedCampaigns;
exports.updateGlobalStats = updateGlobalStats;
exports.updateAnalyticsManual = updateAnalyticsManual;

console.log('✅ Firebase Cloud Functions loaded: updateActiveCampaigns, updateCompletedCampaigns, updateGlobalStats, updateAnalyticsManual');

