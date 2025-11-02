/**
 * UNIFIED MODE - PHASE 6C COMPLETE
 * 
 * All feature flags removed - unified endpoints are now the single source of truth
 * Legacy endpoints have been removed from the backend
 * 
 * Phase History:
 * - Phase 3-4: Gradual rollout with feature flags
 * - Phase 5: Read operations unified
 * - Phase 6A-6B: Write operations unified
 * - Phase 6C: Legacy removed, flags eliminated
 */

/**
 * UNIFIED MODE - ALWAYS ON
 * All campaign operations use /api/campaign-data unified endpoint
 */
export const UNIFIED_MODE = true;

/**
 * TELEMETRY - TEMPORARY (48 hours)
 * Lightweight performance monitoring for unified endpoints
 * Logs: operation duration, status codes (no PII)
 */
export const ENABLE_TELEMETRY = true;

/**
 * Helper functions for backward compatibility
 * (These always return true now - unified mode is mandatory)
 */
export const isUnifiedEmailCampaigns = () => true;
export const isUnifiedAnalytics = () => true;
export const isUnifiedDashboard = () => true;
export const isUnifiedMutations = () => true;

/**
 * Feature flag status for debugging
 */
window.getFeatureFlags = () => {
  return {
    UNIFIED_MODE: true,
    ENABLE_TELEMETRY,
    mode: 'PRODUCTION',
    phase: '6C - Complete',
    legacyEndpoints: 'REMOVED',
    rollbackAvailable: 'Redeploy Phase 6B (v501)',
  };
};

/**
 * Log unified mode status on load
 */
if (typeof window !== 'undefined') {
  console.log('🚀 UNIFIED MODE ACTIVE - Phase 6C Complete');
  console.log('📊 All operations use /api/campaign-data endpoint');
  console.log('🗑️  Legacy endpoints removed');
  console.log('💡 Status: window.getFeatureFlags()');
  
  if (ENABLE_TELEMETRY) {
    console.log('📈 Telemetry enabled (temporary - 48 hours)');
  }
}

/**
 * Export configuration
 */
export default {
  UNIFIED_MODE,
  ENABLE_TELEMETRY,
};

