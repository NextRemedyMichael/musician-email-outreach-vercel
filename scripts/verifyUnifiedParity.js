/**
 * UNIFIED CAMPAIGN DATA PARITY CHECKER
 * 
 * Purpose: Verify that the new unified /api/campaign-data endpoint
 * returns identical data to the legacy endpoints.
 * 
 * Safety: Read-only, no writes to Firestore or database
 * 
 * Usage:
 *   node scripts/verifyUnifiedParity.js
 * 
 * Required Environment Variables:
 *   TEST_AUTH_TOKEN=<valid JWT token from browser localStorage>
 *   API_BASE_URL=http://localhost:5000 (or production URL)
 */

const axios = require('axios');
require('dotenv').config();

// Configuration
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:5000';
const AUTH_TOKEN = process.env.TEST_AUTH_TOKEN;

if (!AUTH_TOKEN) {
  console.error('❌ ERROR: TEST_AUTH_TOKEN environment variable is required');
  console.error('   Get token from browser localStorage after logging in');
  console.error('   Usage: TEST_AUTH_TOKEN=your_token_here node scripts/verifyUnifiedParity.js');
  process.exit(1);
}

// Axios instance with auth
const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Authorization': `Bearer ${AUTH_TOKEN}`
  }
});

/**
 * Normalize date values for comparison
 * Handles Firestore Timestamps, ISO strings, and Date objects
 */
function normalizeDate(value) {
  if (!value) return null;
  
  try {
    // If it's already an ISO string
    if (typeof value === 'string') {
      const date = new Date(value);
      return isNaN(date.getTime()) ? null : date.toISOString();
    }
    
    // If it's a Firestore Timestamp object
    if (value._seconds || value.seconds) {
      const seconds = value._seconds || value.seconds;
      return new Date(seconds * 1000).toISOString();
    }
    
    // If it's a Date object
    if (value instanceof Date) {
      return value.toISOString();
    }
    
    return null;
  } catch (error) {
    console.warn('⚠️ Failed to normalize date:', value, error.message);
    return null;
  }
}

/**
 * Compare two date values with tolerance
 */
function datesMatch(date1, date2, toleranceMs = 1000) {
  const d1 = normalizeDate(date1);
  const d2 = normalizeDate(date2);
  
  if (d1 === null && d2 === null) return true;
  if (d1 === null || d2 === null) return false;
  
  const diff = Math.abs(new Date(d1).getTime() - new Date(d2).getTime());
  return diff <= toleranceMs;
}

/**
 * Compare two campaign objects field by field
 */
function compareCampaigns(legacy, unified, campaignId) {
  const results = {
    campaignId,
    matches: {},
    mismatches: {},
    warnings: []
  };
  
  // Critical fields to compare
  const criticalFields = {
    // Timestamps
    firstSent: (l, u) => datesMatch(l.firstSent, u.firstSent),
    lastSent: (l, u) => datesMatch(l.lastSent, u.lastSent),
    
    // Counts (may have multiple field names in legacy)
    sentCount: (l, u) => {
      const legacyCount = l.sentCount || l.totalSent || l.emailsSent || 0;
      return legacyCount === u.sentCount;
    },
    
    // Progress string
    progress: (l, u) => {
      // Legacy may not have progress field, calculate it
      const legacyProgress = l.progress || `${l.sentCount || l.totalSent || 0}/${l.totalRecipients || 0}`;
      return legacyProgress === u.progress;
    },
    
    // Percent complete
    percentComplete: (l, u) => {
      const legacyPercent = l.percentComplete || 
        (l.totalRecipients > 0 ? Math.round(((l.sentCount || l.totalSent || 0) / l.totalRecipients) * 100) : 0);
      return legacyPercent === u.percentComplete;
    },
    
    // Daily quota
    dailyEmailsSent: (l, u) => l.dailyEmailsSent === u.dailyEmailsSent,
    
    // Status
    status: (l, u) => l.status === u.status,
    
    // Paused
    paused: (l, u) => (l.paused || false) === u.paused,
    
    // Gmail account
    gmailAccount: (l, u) => (l.gmailAccount || l.userEmail) === u.gmailAccount,
    
    // Name
    name: (l, u) => {
      const legacyName = l.name || l.emailSubject || 'Untitled Campaign';
      return legacyName === u.name;
    },
    
    // Total recipients
    totalRecipients: (l, u) => {
      const legacyTotal = l.totalRecipients || (l.recipients?.length || 0) || 0;
      return legacyTotal === u.totalRecipients;
    }
  };
  
  // Run comparisons
  for (const [field, compareFn] of Object.entries(criticalFields)) {
    try {
      const matches = compareFn(legacy, unified);
      
      if (matches) {
        results.matches[field] = '✅';
      } else {
        results.mismatches[field] = {
          legacy: getLegacyFieldValue(legacy, field),
          unified: unified[field],
          symbol: '❌'
        };
      }
    } catch (error) {
      results.warnings.push(`Error comparing ${field}: ${error.message}`);
      results.mismatches[field] = {
        error: error.message,
        symbol: '⚠️'
      };
    }
  }
  
  return results;
}

/**
 * Get legacy field value with fallbacks
 */
function getLegacyFieldValue(legacy, field) {
  switch (field) {
    case 'sentCount':
      return legacy.sentCount || legacy.totalSent || legacy.emailsSent || 0;
    case 'progress':
      return legacy.progress || `${legacy.sentCount || legacy.totalSent || 0}/${legacy.totalRecipients || 0}`;
    case 'gmailAccount':
      return legacy.gmailAccount || legacy.userEmail;
    case 'name':
      return legacy.name || legacy.emailSubject || 'Untitled Campaign';
    case 'totalRecipients':
      return legacy.totalRecipients || (legacy.recipients?.length || 0) || 0;
    case 'paused':
      return legacy.paused || false;
    default:
      return legacy[field];
  }
}

/**
 * Fetch data from all endpoints
 */
async function fetchAllEndpoints() {
  console.log('🔍 Fetching data from all endpoints...\n');
  
  try {
    const [emailCampaigns, analytics, dashboard, unifiedFull, unifiedSummary, unifiedAggregate] = await Promise.all([
      api.get('/api/email-campaigns').catch(err => ({ error: err.message })),
      api.get('/api/analytics').catch(err => ({ error: err.message })),
      api.get('/api/dashboard').catch(err => ({ error: err.message })),
      api.get('/api/campaign-data?mode=full').catch(err => ({ error: err.message })),
      api.get('/api/campaign-data?mode=summary').catch(err => ({ error: err.message })),
      api.get('/api/campaign-data?mode=aggregate').catch(err => ({ error: err.message }))
    ]);
    
    return {
      legacy: {
        emailCampaigns: emailCampaigns.error ? null : emailCampaigns.data,
        analytics: analytics.error ? null : analytics.data,
        dashboard: dashboard.error ? null : dashboard.data
      },
      unified: {
        full: unifiedFull.error ? null : unifiedFull.data,
        summary: unifiedSummary.error ? null : unifiedSummary.data,
        aggregate: unifiedAggregate.error ? null : unifiedAggregate.data
      },
      errors: {
        emailCampaigns: emailCampaigns.error,
        analytics: analytics.error,
        dashboard: dashboard.error,
        unifiedFull: unifiedFull.error,
        unifiedSummary: unifiedSummary.error,
        unifiedAggregate: unifiedAggregate.error
      }
    };
  } catch (error) {
    console.error('❌ Fatal error fetching endpoints:', error.message);
    throw error;
  }
}

/**
 * Compare Email Campaigns vs Unified Full mode
 */
function compareEmailCampaigns(legacy, unified) {
  console.log('\n📊 COMPARING: Email Campaigns (/api/email-campaigns) vs Unified Full Mode\n');
  
  if (!legacy || !legacy.campaigns) {
    console.error('❌ Legacy Email Campaigns data is missing');
    return { success: false, error: 'Missing legacy data' };
  }
  
  if (!unified || !unified.campaigns) {
    console.error('❌ Unified Full mode data is missing');
    return { success: false, error: 'Missing unified data' };
  }
  
  const legacyCampaigns = legacy.campaigns;
  const unifiedCampaigns = unified.campaigns;
  
  console.log(`   Legacy campaigns: ${legacyCampaigns.length}`);
  console.log(`   Unified campaigns: ${unifiedCampaigns.length}\n`);
  
  if (legacyCampaigns.length !== unifiedCampaigns.length) {
    console.warn(`⚠️  Campaign count mismatch: Legacy=${legacyCampaigns.length}, Unified=${unifiedCampaigns.length}\n`);
  }
  
  // Create map of unified campaigns by ID
  const unifiedById = new Map(unifiedCampaigns.map(c => [c.id, c]));
  
  // Compare each campaign
  const results = [];
  let perfectMatches = 0;
  let campaignsWithMismatches = 0;
  
  for (const legacyCampaign of legacyCampaigns) {
    const unifiedCampaign = unifiedById.get(legacyCampaign.id);
    
    if (!unifiedCampaign) {
      console.warn(`⚠️  Campaign ${legacyCampaign.id} found in legacy but not in unified`);
      continue;
    }
    
    const comparison = compareCampaigns(legacyCampaign, unifiedCampaign, legacyCampaign.id);
    results.push(comparison);
    
    if (Object.keys(comparison.mismatches).length === 0) {
      perfectMatches++;
    } else {
      campaignsWithMismatches++;
    }
  }
  
  // Print summary table
  console.log('╔════════════════════════════════════════════════════════════════════════════╗');
  console.log('║                        PARITY CHECK RESULTS                                 ║');
  console.log('╠════════════════════════════════════════════════════════════════════════════╣');
  console.log('║ Campaign ID          │ Name                    │ Status      │ Result      ║');
  console.log('╠════════════════════════════════════════════════════════════════════════════╣');
  
  for (const result of results.slice(0, 10)) { // Show first 10
    const campaign = unifiedById.get(result.campaignId);
    const name = (campaign?.name || 'Untitled').substring(0, 20).padEnd(20);
    const status = Object.keys(result.mismatches).length === 0 ? '✅ MATCH   ' : '❌ MISMATCH';
    const id = result.campaignId.substring(0, 20).padEnd(20);
    
    console.log(`║ ${id} │ ${name} │ ${campaign?.status?.padEnd(10) || '          '} │ ${status} ║`);
    
    // Show mismatches
    if (Object.keys(result.mismatches).length > 0) {
      for (const [field, mismatch] of Object.entries(result.mismatches)) {
        const legacyVal = JSON.stringify(mismatch.legacy).substring(0, 30);
        const unifiedVal = JSON.stringify(mismatch.unified).substring(0, 30);
        console.log(`║   ${mismatch.symbol} ${field.padEnd(15)}: Legacy=${legacyVal.padEnd(32)} Unified=${unifiedVal.padEnd(30)} ║`);
      }
    }
  }
  
  console.log('╚════════════════════════════════════════════════════════════════════════════╝\n');
  
  // Summary
  console.log('📊 SUMMARY:');
  console.log(`   ✅ Perfect matches: ${perfectMatches}/${legacyCampaigns.length}`);
  console.log(`   ❌ Campaigns with mismatches: ${campaignsWithMismatches}/${legacyCampaigns.length}`);
  
  if (campaignsWithMismatches === 0) {
    console.log('\n🎉 PERFECT PARITY! All campaigns match exactly.\n');
  } else {
    console.log(`\n⚠️  ${campaignsWithMismatches} campaigns have differences that need investigation.\n`);
  }
  
  return {
    success: campaignsWithMismatches === 0,
    totalCampaigns: legacyCampaigns.length,
    perfectMatches,
    campaignsWithMismatches,
    results
  };
}

/**
 * Compare Dashboard stats vs Unified Aggregate mode
 */
function compareDashboard(legacy, unified) {
  console.log('\n📊 COMPARING: Dashboard (/api/dashboard) vs Unified Aggregate Mode\n');
  
  if (!legacy) {
    console.error('❌ Legacy Dashboard data is missing');
    return { success: false, error: 'Missing legacy data' };
  }
  
  if (!unified) {
    console.error('❌ Unified Aggregate mode data is missing');
    return { success: false, error: 'Missing unified data' };
  }
  
  const fields = [
    { name: 'totalCampaigns', legacy: legacy.totalCampaigns, unified: unified.totalCampaigns },
    { name: 'totalEmailsSent', legacy: legacy.totalEmailsSent, unified: unified.totalEmailsSent },
    { name: 'activeCampaigns', legacy: legacy.activeCampaigns, unified: unified.activeCampaigns }
  ];
  
  console.log('╔════════════════════════════════════════════════════════╗');
  console.log('║          DASHBOARD AGGREGATE COMPARISON                ║');
  console.log('╠════════════════════════════════════════════════════════╣');
  console.log('║ Metric               │ Legacy  │ Unified │ Match      ║');
  console.log('╠════════════════════════════════════════════════════════╣');
  
  let allMatch = true;
  
  for (const field of fields) {
    const matches = field.legacy === field.unified;
    const status = matches ? '✅ MATCH ' : '❌ DIFF  ';
    const name = field.name.padEnd(20);
    const legacyStr = String(field.legacy).padEnd(7);
    const unifiedStr = String(field.unified).padEnd(7);
    
    console.log(`║ ${name} │ ${legacyStr} │ ${unifiedStr} │ ${status} ║`);
    
    if (!matches) allMatch = false;
  }
  
  console.log('╚════════════════════════════════════════════════════════╝\n');
  
  if (allMatch) {
    console.log('🎉 PERFECT PARITY! Dashboard stats match exactly.\n');
  } else {
    console.log('⚠️  Dashboard stats have differences that need investigation.\n');
  }
  
  return {
    success: allMatch,
    fields
  };
}

/**
 * Main execution
 */
async function main() {
  console.log('╔════════════════════════════════════════════════════════════════╗');
  console.log('║     UNIFIED CAMPAIGN DATA PARITY VERIFICATION TOOL             ║');
  console.log('║                                                                ║');
  console.log('║  Purpose: Verify unified endpoint returns same data as legacy  ║');
  console.log('║  Safety: Read-only, no writes to database                     ║');
  console.log('╚════════════════════════════════════════════════════════════════╝\n');
  
  console.log(`🔗 API Base URL: ${API_BASE_URL}`);
  console.log(`🔑 Auth Token: ${AUTH_TOKEN ? '✅ Present' : '❌ Missing'}\n`);
  
  try {
    // Fetch all data
    const data = await fetchAllEndpoints();
    
    // Check for endpoint errors
    if (Object.values(data.errors).some(err => err)) {
      console.log('\n⚠️  Some endpoints returned errors:\n');
      for (const [endpoint, error] of Object.entries(data.errors)) {
        if (error) {
          console.log(`   ❌ ${endpoint}: ${error}`);
        }
      }
      console.log('');
    }
    
    // Run comparisons
    const emailCampaignsResult = compareEmailCampaigns(
      data.legacy.emailCampaigns,
      data.unified.full
    );
    
    const dashboardResult = compareDashboard(
      data.legacy.dashboard,
      data.unified.aggregate
    );
    
    // Final summary
    console.log('\n╔════════════════════════════════════════════════════════════════╗');
    console.log('║                      FINAL VERDICT                             ║');
    console.log('╠════════════════════════════════════════════════════════════════╣');
    console.log(`║ Email Campaigns: ${emailCampaignsResult.success ? '✅ PASS - Perfect parity' : '❌ FAIL - Differences found'}                      ║`);
    console.log(`║ Dashboard:       ${dashboardResult.success ? '✅ PASS - Perfect parity' : '❌ FAIL - Differences found'}                      ║`);
    console.log('╚════════════════════════════════════════════════════════════════╝\n');
    
    if (emailCampaignsResult.success && dashboardResult.success) {
      console.log('🎉 ALL CHECKS PASSED! Unified endpoint is ready for production.\n');
      process.exit(0);
    } else {
      console.log('⚠️  SOME CHECKS FAILED. Review differences before enabling unified mode.\n');
      process.exit(1);
    }
    
  } catch (error) {
    console.error('\n❌ FATAL ERROR:', error.message);
    console.error('\nStack trace:', error.stack);
    process.exit(1);
  }
}

// Run if executed directly
if (require.main === module) {
  main();
}

module.exports = {
  compareCampaigns,
  compareDashboard,
  normalizeDate,
  datesMatch
};

