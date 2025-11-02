/**
 * REGRESSION GUARD - Phase 3: Safe Gradual Rollout
 * 
 * Purpose: Compare unified vs legacy data to detect any discrepancies
 * 
 * Features:
 * - Background comparison (doesn't block UI)
 * - Detailed field-by-field diff logging
 * - Tracks consecutive passes for confidence
 * - Fires alerts if mismatches detected
 * 
 * Safety:
 * - Read-only (no writes)
 * - Non-blocking (wrapped in try-catch)
 * - Console-only logging (no UI changes)
 */

import axiosInstance from './axios';

// Track consecutive passes per page
const parityState = {
  emailCampaigns: { passes: 0, lastCheck: null, lastMismatch: null },
  analytics: { passes: 0, lastCheck: null, lastMismatch: null },
  dashboard: { passes: 0, lastCheck: null, lastMismatch: null },
};

/**
 * Compare two values with type coercion for common cases
 */
const valuesMatch = (val1, val2, fieldName) => {
  // Exact match
  if (val1 === val2) return true;
  
  // Handle undefined/null equivalence
  if ((val1 === undefined || val1 === null) && (val2 === undefined || val2 === null)) {
    return true;
  }
  
  // Handle numeric string vs number (e.g., "10" vs 10)
  if (typeof val1 === 'string' && typeof val2 === 'number') {
    return parseFloat(val1) === val2;
  }
  if (typeof val1 === 'number' && typeof val2 === 'string') {
    return val1 === parseFloat(val2);
  }
  
  // Handle date strings vs timestamps (for firstSent/lastSent)
  if (fieldName?.includes('Sent') || fieldName?.includes('At')) {
    try {
      const date1 = new Date(val1);
      const date2 = new Date(val2);
      // Allow 1 second tolerance for timestamp differences
      return Math.abs(date1 - date2) < 1000;
    } catch (e) {
      // Not dates, fall through
    }
  }
  
  // Handle progress format differences ("10/50" vs "10 / 50")
  if (fieldName === 'progress' && typeof val1 === 'string' && typeof val2 === 'string') {
    const normalized1 = val1.replace(/\s/g, '');
    const normalized2 = val2.replace(/\s/g, '');
    return normalized1 === normalized2;
  }
  
  return false;
};

/**
 * Compare two campaign objects
 */
const compareCampaigns = (unified, legacy, campaignId) => {
  const mismatches = [];
  
  // Define field mappings (unified field name → legacy field name)
  const fieldMappings = {
    sentCount: ['totalSent', 'emailsSent', 'sentCount'],
    totalRecipients: ['totalRecipients'],
    progress: ['progress'],
    status: ['status'],
    paused: ['paused'],
    firstSent: ['firstSent', 'firstSentAt'],
    lastSent: ['lastSent', 'lastSentAt'],
    dailyEmailsSent: ['dailyEmailsSent'],
    gmailAccount: ['gmailAccount'],
  };
  
  // Compare each field
  for (const [unifiedField, legacyFields] of Object.entries(fieldMappings)) {
    const unifiedValue = unified?.[unifiedField];
    
    // Try each legacy field variant
    let legacyValue = undefined;
    for (const legacyField of legacyFields) {
      if (legacy?.[legacyField] !== undefined) {
        legacyValue = legacy[legacyField];
        break;
      }
    }
    
    // Compare values
    if (!valuesMatch(unifiedValue, legacyValue, unifiedField)) {
      mismatches.push({
        field: unifiedField,
        unified: unifiedValue,
        legacy: legacyValue,
        legacyFields: legacyFields,
      });
    }
  }
  
  return mismatches;
};

/**
 * Check Email Campaigns parity
 */
export const checkEmailCampaignsParity = async () => {
  try {
    console.log('🛡️ [RegressionGuard] Checking Email Campaigns parity...');
    
    // Fetch both legacy and unified data in parallel
    const [legacyResponse, unifiedResponse] = await Promise.all([
      axiosInstance.get('/api/email-campaigns'),
      axiosInstance.get('/api/campaign-data', { params: { mode: 'full' } }),
    ]);
    
    const legacyCampaigns = legacyResponse.data.campaigns || [];
    const unifiedCampaigns = unifiedResponse.data.campaigns || [];
    
    console.log(`📊 [RegressionGuard] Fetched ${legacyCampaigns.length} legacy, ${unifiedCampaigns.length} unified campaigns`);
    
    // Compare counts
    if (legacyCampaigns.length !== unifiedCampaigns.length) {
      console.warn(`⚠️ [RegressionGuard] Campaign count mismatch: legacy=${legacyCampaigns.length}, unified=${unifiedCampaigns.length}`);
      parityState.emailCampaigns.passes = 0;
      parityState.emailCampaigns.lastMismatch = new Date();
      return { pass: false, reason: 'Campaign count mismatch' };
    }
    
    // Compare each campaign
    let totalMismatches = 0;
    for (let i = 0; i < legacyCampaigns.length; i++) {
      const legacy = legacyCampaigns[i];
      const unified = unifiedCampaigns.find(c => c.id === legacy.id);
      
      if (!unified) {
        console.warn(`⚠️ [RegressionGuard] Campaign ${legacy.id} not found in unified data`);
        totalMismatches++;
        continue;
      }
      
      const mismatches = compareCampaigns(unified, legacy, legacy.id);
      if (mismatches.length > 0) {
        console.warn(`⚠️ [RegressionGuard] Campaign ${legacy.id} has ${mismatches.length} mismatches:`, mismatches);
        totalMismatches++;
      }
    }
    
    if (totalMismatches > 0) {
      console.error(`❌ [RegressionGuard] Email Campaigns parity FAILED: ${totalMismatches} campaigns with mismatches`);
      parityState.emailCampaigns.passes = 0;
      parityState.emailCampaigns.lastMismatch = new Date();
      return { pass: false, reason: `${totalMismatches} campaigns with mismatches` };
    }
    
    // Success
    parityState.emailCampaigns.passes++;
    parityState.emailCampaigns.lastCheck = new Date();
    console.log(`✅ [RegressionGuard] Email Campaigns parity PASSED (${parityState.emailCampaigns.passes} consecutive)`);
    return { pass: true, consecutivePasses: parityState.emailCampaigns.passes };
    
  } catch (error) {
    console.error('❌ [RegressionGuard] Email Campaigns parity check failed:', error);
    parityState.emailCampaigns.passes = 0;
    return { pass: false, reason: error.message, error };
  }
};

/**
 * Check Analytics parity
 */
export const checkAnalyticsParity = async () => {
  try {
    console.log('🛡️ [RegressionGuard] Checking Analytics parity...');
    
    const [legacyResponse, unifiedResponse] = await Promise.all([
      axiosInstance.get('/api/analytics'),
      axiosInstance.get('/api/campaign-data', { params: { mode: 'summary' } }),
    ]);
    
    const legacyCampaigns = legacyResponse.data.campaigns || [];
    const unifiedCampaigns = unifiedResponse.data.campaigns || [];
    
    console.log(`📊 [RegressionGuard] Fetched ${legacyCampaigns.length} legacy, ${unifiedCampaigns.length} unified analytics`);
    
    // Compare counts
    if (legacyCampaigns.length !== unifiedCampaigns.length) {
      console.warn(`⚠️ [RegressionGuard] Analytics count mismatch: legacy=${legacyCampaigns.length}, unified=${unifiedCampaigns.length}`);
      parityState.analytics.passes = 0;
      parityState.analytics.lastMismatch = new Date();
      return { pass: false, reason: 'Analytics count mismatch' };
    }
    
    // Compare each campaign (same logic as Email Campaigns)
    let totalMismatches = 0;
    for (const legacy of legacyCampaigns) {
      const unified = unifiedCampaigns.find(c => c.id === legacy.id);
      
      if (!unified) {
        console.warn(`⚠️ [RegressionGuard] Campaign ${legacy.id} not found in unified analytics`);
        totalMismatches++;
        continue;
      }
      
      const mismatches = compareCampaigns(unified, legacy, legacy.id);
      if (mismatches.length > 0) {
        console.warn(`⚠️ [RegressionGuard] Analytics campaign ${legacy.id} has ${mismatches.length} mismatches:`, mismatches);
        totalMismatches++;
      }
    }
    
    if (totalMismatches > 0) {
      console.error(`❌ [RegressionGuard] Analytics parity FAILED: ${totalMismatches} campaigns with mismatches`);
      parityState.analytics.passes = 0;
      parityState.analytics.lastMismatch = new Date();
      return { pass: false, reason: `${totalMismatches} campaigns with mismatches` };
    }
    
    // Success
    parityState.analytics.passes++;
    parityState.analytics.lastCheck = new Date();
    console.log(`✅ [RegressionGuard] Analytics parity PASSED (${parityState.analytics.passes} consecutive)`);
    return { pass: true, consecutivePasses: parityState.analytics.passes };
    
  } catch (error) {
    console.error('❌ [RegressionGuard] Analytics parity check failed:', error);
    parityState.analytics.passes = 0;
    return { pass: false, reason: error.message, error };
  }
};

/**
 * Check Dashboard parity
 */
export const checkDashboardParity = async () => {
  try {
    console.log('🛡️ [RegressionGuard] Checking Dashboard parity...');
    
    const [legacyResponse, unifiedResponse] = await Promise.all([
      axiosInstance.get('/api/dashboard'),
      axiosInstance.get('/api/campaign-data', { params: { mode: 'aggregate' } }),
    ]);
    
    const legacy = legacyResponse.data;
    const unified = unifiedResponse.data;
    
    console.log('📊 [RegressionGuard] Dashboard data:', { legacy, unified });
    
    // Compare aggregate fields
    const fieldsToCompare = ['totalCampaigns', 'totalEmailsSent', 'activeCampaigns'];
    const mismatches = [];
    
    for (const field of fieldsToCompare) {
      if (!valuesMatch(unified[field], legacy[field], field)) {
        mismatches.push({
          field,
          unified: unified[field],
          legacy: legacy[field],
        });
      }
    }
    
    if (mismatches.length > 0) {
      console.error(`❌ [RegressionGuard] Dashboard parity FAILED:`, mismatches);
      parityState.dashboard.passes = 0;
      parityState.dashboard.lastMismatch = new Date();
      return { pass: false, reason: 'Dashboard metrics mismatch', mismatches };
    }
    
    // Success
    parityState.dashboard.passes++;
    parityState.dashboard.lastCheck = new Date();
    console.log(`✅ [RegressionGuard] Dashboard parity PASSED (${parityState.dashboard.passes} consecutive)`);
    return { pass: true, consecutivePasses: parityState.dashboard.passes };
    
  } catch (error) {
    console.error('❌ [RegressionGuard] Dashboard parity check failed:', error);
    parityState.dashboard.passes = 0;
    return { pass: false, reason: error.message, error };
  }
};

/**
 * Run all parity checks
 */
export const runAllParityChecks = async () => {
  console.log('🛡️ [RegressionGuard] Running all parity checks...');
  
  const results = {
    emailCampaigns: await checkEmailCampaignsParity(),
    analytics: await checkAnalyticsParity(),
    dashboard: await checkDashboardParity(),
  };
  
  const allPassed = Object.values(results).every(r => r.pass);
  
  if (allPassed) {
    console.log('✅ [RegressionGuard] ALL CHECKS PASSED!');
  } else {
    console.error('❌ [RegressionGuard] SOME CHECKS FAILED:', results);
  }
  
  return results;
};

/**
 * Get current parity state
 */
export const getParityState = () => parityState;

/**
 * Reset parity state (for testing)
 */
export const resetParityState = (page) => {
  if (page) {
    parityState[page] = { passes: 0, lastCheck: null, lastMismatch: null };
  } else {
    Object.keys(parityState).forEach(key => {
      parityState[key] = { passes: 0, lastCheck: null, lastMismatch: null };
    });
  }
};

/**
 * Expose to window for manual testing
 */
if (typeof window !== 'undefined') {
  window.checkParity = {
    emailCampaigns: checkEmailCampaignsParity,
    analytics: checkAnalyticsParity,
    dashboard: checkDashboardParity,
    all: runAllParityChecks,
    getState: getParityState,
    reset: resetParityState,
  };
  
  console.log('💡 Manual parity checks available:');
  console.log('  - window.checkParity.emailCampaigns()');
  console.log('  - window.checkParity.analytics()');
  console.log('  - window.checkParity.dashboard()');
  console.log('  - window.checkParity.all()');
  console.log('  - window.checkParity.getState()');
}

export default {
  checkEmailCampaignsParity,
  checkAnalyticsParity,
  checkDashboardParity,
  runAllParityChecks,
  getParityState,
  resetParityState,
};

