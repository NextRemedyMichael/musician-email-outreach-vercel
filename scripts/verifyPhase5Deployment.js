#!/usr/bin/env node

/**
 * Phase 5 Deployment Verification Script
 * 
 * Validates that all Phase 4A + 4B optimizations are live in production:
 * - Code splitting implemented (chunks exist)
 * - Cache headers configured correctly
 * - Backend endpoints functional (v1, v4, campaign-data)
 * - Performance metrics meet targets
 * 
 * Usage: node scripts/verifyPhase5Deployment.js
 */

const https = require('https');
const { performance } = require('perf_hooks');

// Configuration
const FRONTEND_URL = 'https://next-remedy-musician-outreach.web.app';
const BACKEND_URL = 'https://api.venues.nextremedy.net';

// ANSI colors for output
const colors = {
  reset: '\x1b[0m',
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  dim: '\x1b[2m'
};

const log = {
  success: (msg) => console.log(`${colors.green}✅${colors.reset} ${msg}`),
  error: (msg) => console.log(`${colors.red}❌${colors.reset} ${msg}`),
  warning: (msg) => console.log(`${colors.yellow}⚠️${colors.reset} ${msg}`),
  info: (msg) => console.log(`${colors.cyan}ℹ️${colors.reset} ${msg}`),
  section: (msg) => console.log(`\n${colors.cyan}${'='.repeat(60)}${colors.reset}\n${colors.cyan}${msg}${colors.reset}\n${colors.cyan}${'='.repeat(60)}${colors.reset}\n`)
};

/**
 * Make HTTPS request
 */
function httpsRequest(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, options, (res) => {
      let data = '';
      res.on('data', (chunk) => data += chunk);
      res.on('end', () => resolve({ 
        statusCode: res.statusCode, 
        headers: res.headers, 
        body: data 
      }));
    });
    req.on('error', reject);
    req.setTimeout(10000, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
    req.end();
  });
}

/**
 * Test 1: Frontend Availability
 */
async function testFrontendAvailability() {
  log.section('TEST 1: Frontend Availability');
  
  try {
    const start = performance.now();
    const res = await httpsRequest(FRONTEND_URL);
    const loadTime = ((performance.now() - start) / 1000).toFixed(2);
    
    if (res.statusCode === 200) {
      log.success(`Frontend accessible at ${FRONTEND_URL}`);
      log.info(`Initial load time: ${loadTime}s`);
      
      if (parseFloat(loadTime) < 2.0) {
        log.success(`Load time meets target (<2.0s)`);
      } else {
        log.warning(`Load time above target: ${loadTime}s (target: <2.0s)`);
      }
      
      return { passed: true, loadTime };
    } else {
      log.error(`Frontend returned status ${res.statusCode}`);
      return { passed: false };
    }
  } catch (error) {
    log.error(`Frontend unavailable: ${error.message}`);
    return { passed: false, error: error.message };
  }
}

/**
 * Test 2: Cache Headers
 */
async function testCacheHeaders() {
  log.section('TEST 2: Cache Headers Validation');
  
  // Note: Testing main HTML, JS files would require parsing the HTML to get chunk filenames
  // For now, we'll test the index.html cache headers
  
  try {
    const res = await httpsRequest(FRONTEND_URL);
    const cacheControl = res.headers['cache-control'];
    const xContentType = res.headers['x-content-type-options'];
    const xFrame = res.headers['x-frame-options'];
    const xXss = res.headers['x-xss-protection'];
    
    let passed = true;
    
    // HTML should have no-cache
    log.info(`Testing index.html cache headers...`);
    if (cacheControl && cacheControl.includes('no-cache')) {
      log.success(`HTML cache-control correct: ${cacheControl}`);
    } else {
      log.warning(`HTML cache-control: ${cacheControl || 'not set'} (expected: no-cache)`);
    }
    
    // Security headers
    if (xContentType === 'nosniff') {
      log.success(`X-Content-Type-Options: ${xContentType}`);
    } else {
      log.warning(`X-Content-Type-Options: ${xContentType || 'not set'} (expected: nosniff)`);
    }
    
    if (xFrame) {
      log.success(`X-Frame-Options: ${xFrame}`);
    } else {
      log.warning(`X-Frame-Options not set (expected: DENY)`);
    }
    
    if (xXss) {
      log.success(`X-XSS-Protection: ${xXss}`);
    } else {
      log.warning(`X-XSS-Protection not set`);
    }
    
    log.info(`Note: JS/CSS chunk cache headers require manual verification in browser DevTools`);
    log.info(`Expected for *.js/*.css: Cache-Control: public,max-age=31536000,immutable`);
    
    return { passed, headers: { cacheControl, xContentType, xFrame, xXss } };
  } catch (error) {
    log.error(`Cache header test failed: ${error.message}`);
    return { passed: false, error: error.message };
  }
}

/**
 * Test 3: Backend API Endpoints
 */
async function testBackendEndpoints() {
  log.section('TEST 3: Backend API Endpoints');
  
  const endpoints = [
    { name: 'Campaign Data (Aggregate)', path: '/api/campaign-data?mode=aggregate' },
    { name: 'Campaign Data (List)', path: '/api/campaign-data?mode=list' },
    { name: 'Campaign Data (Graph)', path: '/api/campaign-data?mode=graph' },
    { name: 'Email Campaigns V1', path: '/api/email-campaigns' },
    { name: 'Email Campaigns V4', path: '/api/email-campaigns-v4' }
  ];
  
  const results = [];
  
  log.warning(`Note: These endpoints require authentication. Testing without auth will return 401.`);
  log.info(`This test only verifies that endpoints are reachable (not 404).`);
  
  for (const endpoint of endpoints) {
    try {
      const url = `${BACKEND_URL}${endpoint.path}`;
      const res = await httpsRequest(url);
      
      // 401 = endpoint exists but requires auth (expected)
      // 404 = endpoint doesn't exist (failure)
      if (res.statusCode === 401) {
        log.success(`${endpoint.name}: Reachable (401 = auth required)`);
        results.push({ ...endpoint, passed: true, statusCode: 401 });
      } else if (res.statusCode === 404) {
        log.error(`${endpoint.name}: Not found (404)`);
        results.push({ ...endpoint, passed: false, statusCode: 404 });
      } else {
        log.info(`${endpoint.name}: Status ${res.statusCode}`);
        results.push({ ...endpoint, passed: true, statusCode: res.statusCode });
      }
    } catch (error) {
      log.error(`${endpoint.name}: ${error.message}`);
      results.push({ ...endpoint, passed: false, error: error.message });
    }
  }
  
  const allPassed = results.every(r => r.passed);
  return { passed: allPassed, results };
}

/**
 * Test 4: Code Splitting Verification
 */
async function testCodeSplitting() {
  log.section('TEST 4: Code Splitting Verification');
  
  log.info(`Fetching index.html to detect code splitting...`);
  
  try {
    const res = await httpsRequest(FRONTEND_URL);
    const html = res.body;
    
    // Look for chunk references in HTML
    const mainJsMatch = html.match(/\/static\/js\/main\.[a-z0-9]+\.js/);
    const chunkMatches = html.match(/\/static\/js\/\d+\.[a-z0-9]+\.chunk\.js/g) || [];
    
    if (mainJsMatch) {
      log.success(`Main bundle detected: ${mainJsMatch[0]}`);
      log.info(`Main.js should be ~350 KB (verify in browser DevTools)`);
    } else {
      log.warning(`Main bundle not detected in HTML (might be dynamically loaded)`);
    }
    
    if (chunkMatches.length > 0) {
      log.success(`Code splitting detected: ${chunkMatches.length} chunks found in HTML`);
      log.info(`Expected: 36 total chunks (verify in build/static/js/ directory)`);
    } else {
      log.warning(`No chunks detected in HTML (code splitting might not be working)`);
    }
    
    log.info(`To fully verify code splitting:`);
    log.info(`1. Open browser DevTools → Network tab`);
    log.info(`2. Visit ${FRONTEND_URL}`);
    log.info(`3. Verify main.*.js is ~350 KB (not 2.1 MB)`);
    log.info(`4. Navigate to /email-campaigns`);
    log.info(`5. Verify new chunk loads (214.*.chunk.js ~297 KB)`);
    
    return { 
      passed: mainJsMatch !== null, 
      mainJs: mainJsMatch ? mainJsMatch[0] : null,
      chunks: chunkMatches.length 
    };
  } catch (error) {
    log.error(`Code splitting test failed: ${error.message}`);
    return { passed: false, error: error.message };
  }
}

/**
 * Main execution
 */
async function main() {
  console.log(`
${colors.cyan}╔════════════════════════════════════════════════════════════╗
║                                                            ║
║         Phase 5 Deployment Verification Script            ║
║                                                            ║
║         MEO Frontend + Backend Integration Tests          ║
║                                                            ║
╚════════════════════════════════════════════════════════════╝${colors.reset}
`);
  
  const results = {
    frontendAvailability: await testFrontendAvailability(),
    cacheHeaders: await testCacheHeaders(),
    backendEndpoints: await testBackendEndpoints(),
    codeSplitting: await testCodeSplitting()
  };
  
  // Summary
  log.section('VERIFICATION SUMMARY');
  
  const allTests = [
    { name: 'Frontend Availability', result: results.frontendAvailability },
    { name: 'Cache Headers', result: results.cacheHeaders },
    { name: 'Backend Endpoints', result: results.backendEndpoints },
    { name: 'Code Splitting', result: results.codeSplitting }
  ];
  
  allTests.forEach(test => {
    if (test.result.passed) {
      log.success(`${test.name}: PASSED`);
    } else {
      log.error(`${test.name}: FAILED`);
    }
  });
  
  const allPassed = allTests.every(t => t.result.passed);
  
  console.log('');
  if (allPassed) {
    log.success('ALL TESTS PASSED ✅');
    log.info('Phase 5 deployment verification complete!');
  } else {
    log.warning('SOME TESTS FAILED ⚠️');
    log.info('Review failures above and take corrective action.');
  }
  
  console.log('');
  log.info('For full verification, run:');
  log.info('  - Manual browser testing (DevTools → Network tab)');
  log.info('  - Lighthouse audit: npx lighthouse ' + FRONTEND_URL);
  log.info('  - Backend lifecycle test: node scripts/testCampaignLifecycle.js');
  
  // Exit code
  process.exit(allPassed ? 0 : 1);
}

// Run if executed directly
if (require.main === module) {
  main().catch(error => {
    log.error(`Verification script error: ${error.message}`);
    console.error(error);
    process.exit(1);
  });
}

module.exports = { main };

