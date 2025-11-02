/**
 * ENDPOINT PARITY VERIFICATION SCRIPT
 * 
 * Purpose: Compare legacy /api/email-campaigns with unified /api/unified-campaigns
 * Mode: Diagnostic only - no modifications
 * 
 * Tests:
 * 1. GET list endpoints - field-by-field comparison
 * 2. GET single campaign - detailed comparison
 * 3. Field presence and data type validation
 * 4. Progress and quota calculation accuracy
 */

const axios = require('axios');

// Configuration
const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:5000';
const AUTH_TOKEN = process.env.AUTH_TOKEN; // Must be provided

// ANSI color codes for output
const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m',
};

function log(message, color = 'reset') {
  console.log(`${colors[color]}${message}${colors.reset}`);
}

function printSeparator() {
  console.log('═'.repeat(80));
}

/**
 * Validate Firestore query patterns against known composite indexes
 * @param {string} queryString - The query code as a string
 * @param {string} location - File location for reporting
 * @returns {Array} Array of warnings
 */
function validateQueryPattern(queryString, location) {
  const warnings = [];
  
  // Check for sendLog queries
  if (queryString.includes('collectionGroup') && queryString.includes('sendLog')) {
    // Expected pattern: gmailAccount → sentAt (status should be filtered in-memory)
    if (queryString.includes('.where(') && queryString.includes('.where(')) {
      const hasGmailAccount = queryString.includes('gmailAccount');
      const hasSentAt = queryString.includes('sentAt');
      const hasStatus = queryString.includes('status');
      
      if (hasGmailAccount && hasSentAt && hasStatus) {
        warnings.push({
          type: 'SUBOPTIMAL_INDEX_USE',
          location,
          message: 'sendLog query has 3 filters (gmailAccount + sentAt + status). Consider filtering status in-memory for better index usage.',
          suggestion: 'Remove .where("status", "==", "sent") from query and filter in JavaScript: snapshot.docs.filter(doc => doc.data().status === "sent")'
        });
      }
    }
  }
  
  // Check for campaigns queries
  if (queryString.includes('collection') && queryString.includes('campaigns') && !queryString.includes('collectionGroup')) {
    const hasUserId = queryString.includes('userId');
    const hasUserEmail = queryString.includes('userEmail');
    const hasCreatedAt = queryString.includes('createdAt');
    const hasOrderBy = queryString.includes('orderBy');
    
    if ((hasUserId || hasUserEmail) && hasOrderBy && !hasCreatedAt) {
      warnings.push({
        type: 'MISSING_INDEX',
        location,
        message: 'campaigns query with where() + orderBy() likely needs composite index',
        suggestion: `Ensure composite index exists for: ${hasUserId ? 'userId' : 'userEmail'} + orderBy field`
      });
    }
  }
  
  return warnings;
}

/**
 * Scan backend codebase for non-indexed query patterns
 * @returns {Promise<Array>} Array of warnings
 */
async function scanForNonIndexedQueries() {
  const fs = require('fs');
  const path = require('path');
  const glob = require('glob');
  
  log('\n🔍 Scanning Backend for Query Pattern Issues...', 'cyan');
  printSeparator();
  
  const warnings = [];
  const backendFiles = glob.sync('backend/**/*.js', { ignore: 'backend/node_modules/**' });
  
  for (const file of backendFiles) {
    try {
      const content = fs.readFileSync(file, 'utf8');
      const lines = content.split('\n');
      
      let queryBuffer = '';
      let startLine = 0;
      
      lines.forEach((line, idx) => {
        if (line.includes('collectionGroup') || (line.includes('.collection(') && line.includes('campaigns'))) {
          queryBuffer = line;
          startLine = idx + 1;
        } else if (queryBuffer && (line.includes('.where(') || line.includes('.orderBy(') || line.includes('.get()'))) {
          queryBuffer += ' ' + line.trim();
          
          if (line.includes('.get()')) {
            const fileWarnings = validateQueryPattern(queryBuffer, `${file}:${startLine}`);
            warnings.push(...fileWarnings);
            queryBuffer = '';
          }
        }
      });
    } catch (error) {
      // Silently skip files that can't be read
    }
  }
  
  if (warnings.length === 0) {
    log('✅ No query pattern issues detected\n', 'green');
  } else {
    log(`⚠️  Found ${warnings.length} potential query optimization(s):\n`, 'yellow');
    warnings.forEach((warning, idx) => {
      log(`${idx + 1}. [${warning.type}] ${warning.location}`, 'yellow');
      log(`   ${warning.message}`, 'reset');
      log(`   💡 ${warning.suggestion}\n`, 'cyan');
    });
  }
  
  return warnings;
}

/**
 * Fetch campaigns from legacy endpoint
 */
async function fetchLegacyCampaigns() {
  try {
    log('📡 Fetching from /api/email-campaigns (legacy)...', 'cyan');
    const response = await axios.get(`${API_BASE_URL}/api/email-campaigns`, {
      headers: {
        'Authorization': `Bearer ${AUTH_TOKEN}`
      }
    });
    
    return {
      success: true,
      data: response.data,
      campaigns: response.data.campaigns || response.data,
      status: response.status
    };
  } catch (error) {
    return {
      success: false,
      error: error.response?.data || error.message,
      status: error.response?.status
    };
  }
}

/**
 * Fetch campaigns from unified endpoint
 */
async function fetchUnifiedCampaigns() {
  try {
    log('📡 Fetching from /api/unified-campaigns (unified)...', 'cyan');
    const response = await axios.get(`${API_BASE_URL}/api/unified-campaigns`, {
      headers: {
        'Authorization': `Bearer ${AUTH_TOKEN}`
      }
    });
    
    return {
      success: true,
      data: response.data,
      campaigns: response.data.campaigns || response.data,
      status: response.status
    };
  } catch (error) {
    return {
      success: false,
      error: error.response?.data || error.message,
      status: error.response?.status
    };
  }
}

/**
 * Fetch single campaign from legacy endpoint
 */
async function fetchLegacyCampaign(campaignId) {
  try {
    const response = await axios.get(`${API_BASE_URL}/api/email-campaigns/${campaignId}`, {
      headers: {
        'Authorization': `Bearer ${AUTH_TOKEN}`
      }
    });
    
    return {
      success: true,
      campaign: response.data.campaign || response.data,
      status: response.status
    };
  } catch (error) {
    return {
      success: false,
      error: error.response?.data || error.message,
      status: error.response?.status
    };
  }
}

/**
 * Fetch single campaign from unified endpoint
 */
async function fetchUnifiedCampaign(campaignId) {
  try {
    const response = await axios.get(`${API_BASE_URL}/api/unified-campaigns/${campaignId}`, {
      headers: {
        'Authorization': `Bearer ${AUTH_TOKEN}`
      }
    });
    
    return {
      success: true,
      campaign: response.data.campaign || response.data,
      status: response.status
    };
  } catch (error) {
    return {
      success: false,
      error: error.response?.data || error.message,
      status: error.response?.status
    };
  }
}

/**
 * Compare two values with type and content matching
 */
function compareValues(field, legacyVal, unifiedVal) {
  // Handle null/undefined
  if (legacyVal === null && unifiedVal === null) return { match: true, note: 'Both null' };
  if (legacyVal === undefined && unifiedVal === undefined) return { match: true, note: 'Both undefined' };
  if ((legacyVal === null || legacyVal === undefined) && (unifiedVal !== null && unifiedVal !== undefined)) {
    return { match: false, note: 'Legacy null/undefined, Unified has value' };
  }
  if ((unifiedVal === null || unifiedVal === undefined) && (legacyVal !== null && legacyVal !== undefined)) {
    return { match: false, note: 'Unified null/undefined, Legacy has value' };
  }
  
  // Handle dates/timestamps
  if (field.includes('At') || field.includes('Sent') || field === 'createdAt' || field === 'updatedAt') {
    const legacyDate = new Date(legacyVal);
    const unifiedDate = new Date(unifiedVal);
    
    if (isNaN(legacyDate) && isNaN(unifiedDate)) return { match: true, note: 'Both invalid dates' };
    if (isNaN(legacyDate) || isNaN(unifiedDate)) return { match: false, note: 'One invalid date' };
    
    // Allow 1 second difference for timestamp conversion
    const diff = Math.abs(legacyDate - unifiedDate);
    if (diff <= 1000) return { match: true, note: 'Dates match (±1s)' };
    return { match: false, note: `Date diff: ${diff}ms` };
  }
  
  // Handle numbers
  if (typeof legacyVal === 'number' && typeof unifiedVal === 'number') {
    if (legacyVal === unifiedVal) return { match: true, note: 'Exact match' };
    // Allow small floating point differences
    if (Math.abs(legacyVal - unifiedVal) < 0.01) return { match: true, note: 'Match (±0.01)' };
    return { match: false, note: `Legacy: ${legacyVal}, Unified: ${unifiedVal}` };
  }
  
  // Handle strings
  if (typeof legacyVal === 'string' && typeof unifiedVal === 'string') {
    if (legacyVal === unifiedVal) return { match: true, note: 'Exact match' };
    if (legacyVal.trim() === unifiedVal.trim()) return { match: true, note: 'Match (trimmed)' };
    return { match: false, note: `"${legacyVal}" vs "${unifiedVal}"` };
  }
  
  // Handle objects (shallow comparison)
  if (typeof legacyVal === 'object' && typeof unifiedVal === 'object') {
    if (JSON.stringify(legacyVal) === JSON.stringify(unifiedVal)) {
      return { match: true, note: 'Object match' };
    }
    return { match: false, note: 'Object mismatch' };
  }
  
  // Type mismatch
  if (typeof legacyVal !== typeof unifiedVal) {
    return { match: false, note: `Type mismatch: ${typeof legacyVal} vs ${typeof unifiedVal}` };
  }
  
  // Default comparison
  if (legacyVal === unifiedVal) return { match: true, note: 'Match' };
  return { match: false, note: `"${legacyVal}" vs "${unifiedVal}"` };
}

/**
 * Compare two campaigns field-by-field
 */
function compareCampaigns(legacyCampaign, unifiedCampaign) {
  const results = [];
  const criticalFields = [
    'id',
    'name',
    'status',
    'progress',
    'totalSent',
    'sentCount',
    'totalRecipients',
    'percentComplete',
    'dailyEmailsSent',
    'gmailAccount',
    'paused',
    'firstSent',
    'lastSent',
    'createdAt'
  ];
  
  const allFields = new Set([
    ...Object.keys(legacyCampaign || {}),
    ...Object.keys(unifiedCampaign || {}),
    ...criticalFields
  ]);
  
  for (const field of allFields) {
    const legacyVal = legacyCampaign?.[field];
    const unifiedVal = unifiedCampaign?.[field];
    const comparison = compareValues(field, legacyVal, unifiedVal);
    
    results.push({
      field,
      legacyValue: legacyVal,
      unifiedValue: unifiedVal,
      match: comparison.match,
      note: comparison.note,
      critical: criticalFields.includes(field)
    });
  }
  
  return results;
}

/**
 * Print comparison table
 */
function printComparisonTable(results, title) {
  printSeparator();
  log(title, 'blue');
  printSeparator();
  
  console.log(
    `${'Field'.padEnd(25)} | ${'Legacy'.padEnd(20)} | ${'Unified'.padEnd(20)} | ${'Match'.padEnd(6)} | Notes`
  );
  console.log('-'.repeat(120));
  
  for (const result of results) {
    const icon = result.match ? '✅' : '❌';
    const fieldName = result.critical ? `${result.field} *` : result.field;
    const legacyStr = String(result.legacyValue).substring(0, 20);
    const unifiedStr = String(result.unifiedValue).substring(0, 20);
    
    const color = result.match ? 'green' : (result.critical ? 'red' : 'yellow');
    log(
      `${fieldName.padEnd(25)} | ${legacyStr.padEnd(20)} | ${unifiedStr.padEnd(20)} | ${icon.padEnd(6)} | ${result.note}`,
      color
    );
  }
  
  console.log();
  log('* = Critical field', 'cyan');
  console.log();
}

/**
 * Generate summary statistics
 */
function generateSummary(results) {
  const total = results.length;
  const matches = results.filter(r => r.match).length;
  const mismatches = results.filter(r => !r.match);
  const criticalMismatches = mismatches.filter(r => r.critical);
  
  printSeparator();
  log('📊 SUMMARY', 'blue');
  printSeparator();
  
  console.log(`Total fields compared: ${total}`);
  console.log(`Matches: ${matches} (${((matches / total) * 100).toFixed(1)}%)`);
  console.log(`Mismatches: ${mismatches.length} (${((mismatches.length / total) * 100).toFixed(1)}%)`);
  console.log(`Critical mismatches: ${criticalMismatches.length}`);
  console.log();
  
  if (criticalMismatches.length > 0) {
    log('❌ CRITICAL MISMATCHES:', 'red');
    for (const mismatch of criticalMismatches) {
      console.log(`  - ${mismatch.field}: ${mismatch.note}`);
    }
    console.log();
  }
  
  if (mismatches.length === 0) {
    log('✅ ALL FIELDS MATCH - PARITY CONFIRMED', 'green');
  } else if (criticalMismatches.length === 0) {
    log('⚠️  Some non-critical fields differ, but all critical fields match', 'yellow');
  } else {
    log('❌ CRITICAL FIELDS DIFFER - PARITY NOT CONFIRMED', 'red');
  }
  
  console.log();
  
  return {
    total,
    matches,
    mismatches: mismatches.length,
    criticalMismatches: criticalMismatches.length,
    passed: criticalMismatches.length === 0
  };
}

/**
 * Main verification function
 */
async function runParityCheck() {
  log('\n🔍 ENDPOINT PARITY VERIFICATION', 'cyan');
  log('Comparing /api/email-campaigns vs /api/unified-campaigns\n', 'cyan');
  
  if (!AUTH_TOKEN) {
    log('❌ ERROR: AUTH_TOKEN environment variable not set', 'red');
    log('Usage: AUTH_TOKEN=your_token node scripts/verifyEndpointParity.js', 'yellow');
    process.exit(1);
  }
  
  printSeparator();
  log('STEP 1: Fetch campaign lists from both endpoints', 'blue');
  printSeparator();
  
  const [legacyResult, unifiedResult] = await Promise.all([
    fetchLegacyCampaigns(),
    fetchUnifiedCampaigns()
  ]);
  
  // Check if both endpoints responded
  if (!legacyResult.success) {
    log(`❌ Legacy endpoint failed: ${JSON.stringify(legacyResult.error)}`, 'red');
    return;
  }
  
  if (!unifiedResult.success) {
    log(`❌ Unified endpoint failed: ${JSON.stringify(unifiedResult.error)}`, 'red');
    return;
  }
  
  log(`✅ Legacy endpoint returned ${legacyResult.campaigns.length} campaigns`, 'green');
  log(`✅ Unified endpoint returned ${unifiedResult.campaigns.length} campaigns`, 'green');
  console.log();
  
  // Check campaign count matches
  if (legacyResult.campaigns.length !== unifiedResult.campaigns.length) {
    log(`⚠️  Campaign count mismatch: ${legacyResult.campaigns.length} vs ${unifiedResult.campaigns.length}`, 'yellow');
  }
  
  // Compare first campaign in detail
  if (legacyResult.campaigns.length > 0 && unifiedResult.campaigns.length > 0) {
    const legacyCampaign = legacyResult.campaigns[0];
    const unifiedCampaign = unifiedResult.campaigns.find(c => c.id === legacyCampaign.id);
    
    if (!unifiedCampaign) {
      log(`❌ Campaign ${legacyCampaign.id} not found in unified response`, 'red');
    } else {
      const comparisonResults = compareCampaigns(legacyCampaign, unifiedCampaign);
      printComparisonTable(comparisonResults, `DETAILED COMPARISON: Campaign ${legacyCampaign.id}`);
      const summary = generateSummary(comparisonResults);
      
      // Test single campaign endpoint
      if (summary.passed) {
        printSeparator();
        log('STEP 2: Test single campaign endpoint', 'blue');
        printSeparator();
        
        const campaignId = legacyCampaign.id;
        const [legacySingle, unifiedSingle] = await Promise.all([
          fetchLegacyCampaign(campaignId),
          fetchUnifiedCampaign(campaignId)
        ]);
        
        if (legacySingle.success && unifiedSingle.success) {
          log(`✅ Both endpoints returned campaign ${campaignId}`, 'green');
          const singleComparison = compareCampaigns(legacySingle.campaign, unifiedSingle.campaign);
          printComparisonTable(singleComparison, `SINGLE CAMPAIGN COMPARISON: ${campaignId}`);
          generateSummary(singleComparison);
        } else {
          log(`❌ Single campaign fetch failed`, 'red');
          if (!legacySingle.success) log(`  Legacy: ${JSON.stringify(legacySingle.error)}`, 'red');
          if (!unifiedSingle.success) log(`  Unified: ${JSON.stringify(unifiedSingle.error)}`, 'red');
        }
      }
    }
  }
  
  // ✅ NEW: Scan for non-indexed query patterns
  await scanForNonIndexedQueries();
  
  printSeparator();
  log('VERIFICATION COMPLETE', 'cyan');
  printSeparator();
}

// Run the verification
runParityCheck().catch(error => {
  log(`❌ FATAL ERROR: ${error.message}`, 'red');
  console.error(error);
  process.exit(1);
});

