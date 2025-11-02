#!/usr/bin/env node

/**
 * Gmail Dropdown Stress Test
 * 
 * Tests the Gmail dropdown endpoint for 2 minutes continuously
 * to ensure no lag develops over time.
 * 
 * Usage:
 *   node test/gmailSwitchStressTest.js
 * 
 * Environment Variables:
 *   MEO_TEST_TOKEN - JWT token for authentication
 *   API_BASE_URL - API base URL (default: https://api.venues.nextremedy.net)
 */

const https = require('https');
const http = require('http');

// Configuration
const TOKEN = process.env.MEO_TEST_TOKEN || '';
const API_BASE_URL = process.env.API_BASE_URL || 'https://api.venues.nextremedy.net';
const API_PATH = '/api/auth/accounts/gmail?includeQuota=false';
const TEST_DURATION_MS = 120000; // 2 minutes
const SWITCH_INTERVAL_MS = 1000; // 1 second between switches

// Results tracking
const results = {
  totalSwitches: 0,
  successfulSwitches: 0,
  failedSwitches: 0,
  responseTimes: [],
  errors: [],
  startTime: null,
  endTime: null
};

/**
 * Make HTTP(S) request to Gmail accounts endpoint
 */
function makeRequest() {
  return new Promise((resolve, reject) => {
    const url = new URL(API_BASE_URL + API_PATH);
    const isHttps = url.protocol === 'https:';
    const lib = isHttps ? https : http;
    
    const requestStart = Date.now();
    
    const options = {
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname + url.search,
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${TOKEN}`,
        'Content-Type': 'application/json'
      }
    };
    
    const req = lib.request(options, (res) => {
      let data = '';
      
      res.on('data', (chunk) => {
        data += chunk;
      });
      
      res.on('end', () => {
        const responseTime = Date.now() - requestStart;
        
        if (res.statusCode === 200) {
          try {
            const parsed = JSON.parse(data);
            resolve({
              success: true,
              responseTime,
              accountCount: parsed.accounts?.length || 0,
              mode: parsed.debug?.mode || 'unknown'
            });
          } catch (err) {
            reject({
              success: false,
              responseTime,
              error: 'Invalid JSON response',
              statusCode: res.statusCode
            });
          }
        } else {
          reject({
            success: false,
            responseTime,
            error: `HTTP ${res.statusCode}`,
            statusCode: res.statusCode,
            body: data
          });
        }
      });
    });
    
    req.on('error', (err) => {
      const responseTime = Date.now() - requestStart;
      reject({
        success: false,
        responseTime,
        error: err.message
      });
    });
    
    // Timeout after 10 seconds
    req.setTimeout(10000, () => {
      req.destroy();
      reject({
        success: false,
        responseTime: 10000,
        error: 'Request timeout (>10s)'
      });
    });
    
    req.end();
  });
}

/**
 * Sleep for specified milliseconds
 */
function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

/**
 * Calculate statistics from response times
 */
function calculateStats(times) {
  if (times.length === 0) return { avg: 0, min: 0, max: 0, median: 0, p95: 0, p99: 0 };
  
  const sorted = times.slice().sort((a, b) => a - b);
  const sum = times.reduce((a, b) => a + b, 0);
  
  return {
    avg: Math.round(sum / times.length),
    min: sorted[0],
    max: sorted[sorted.length - 1],
    median: sorted[Math.floor(sorted.length / 2)],
    p95: sorted[Math.floor(sorted.length * 0.95)],
    p99: sorted[Math.floor(sorted.length * 0.99)]
  };
}

/**
 * Main test runner
 */
async function runStressTest() {
  console.log('╔═══════════════════════════════════════════════════════════════════╗');
  console.log('║                                                                   ║');
  console.log('║   Gmail Dropdown Stress Test - 2 Minute Continuous Test          ║');
  console.log('║                                                                   ║');
  console.log('╚═══════════════════════════════════════════════════════════════════╝');
  console.log('');
  console.log(`⏱️  Test Duration: ${TEST_DURATION_MS / 1000} seconds`);
  console.log(`🔄 Switch Interval: ${SWITCH_INTERVAL_MS}ms`);
  console.log(`🌐 API Endpoint: ${API_BASE_URL}${API_PATH}`);
  console.log(`🔑 Token Present: ${TOKEN ? '✅ Yes' : '❌ No (will fail)'}`);
  console.log('');
  console.log('═══════════════════════════════════════════════════════════════════');
  console.log('Starting test...');
  console.log('═══════════════════════════════════════════════════════════════════');
  console.log('');
  
  if (!TOKEN) {
    console.error('❌ ERROR: MEO_TEST_TOKEN environment variable not set!');
    console.error('');
    console.error('Please set your JWT token:');
    console.error('  export MEO_TEST_TOKEN="your-jwt-token-here"');
    console.error('');
    process.exit(1);
  }
  
  results.startTime = Date.now();
  let lagDetected = false;
  
  while (Date.now() - results.startTime < TEST_DURATION_MS) {
    results.totalSwitches++;
    const switchNumber = results.totalSwitches;
    const elapsed = Math.round((Date.now() - results.startTime) / 1000);
    
    try {
      const result = await makeRequest();
      results.successfulSwitches++;
      results.responseTimes.push(result.responseTime);
      
      const rtStatus = result.responseTime < 200 ? '🟢' : 
                       result.responseTime < 500 ? '🟡' : '🔴';
      
      console.log(
        `[${elapsed}s] Switch #${switchNumber} ${rtStatus} ` +
        `${result.responseTime}ms | ` +
        `${result.accountCount} accounts | ` +
        `mode: ${result.mode}`
      );
      
      // Detect lag: response time > 500ms indicates potential issue
      if (result.responseTime > 500) {
        lagDetected = true;
        console.warn(`⚠️  LAG DETECTED: ${result.responseTime}ms (threshold: 500ms)`);
      }
      
    } catch (error) {
      results.failedSwitches++;
      results.errors.push({
        switchNumber,
        elapsed,
        error: error.error || error.message,
        responseTime: error.responseTime
      });
      
      console.error(
        `[${elapsed}s] Switch #${switchNumber} ❌ FAILED | ` +
        `${error.error || 'Unknown error'} | ` +
        `${error.responseTime || '?'}ms`
      );
    }
    
    // Wait before next switch
    await sleep(SWITCH_INTERVAL_MS);
  }
  
  results.endTime = Date.now();
  
  // Calculate statistics
  const stats = calculateStats(results.responseTimes);
  const totalDuration = results.endTime - results.startTime;
  const successRate = (results.successfulSwitches / results.totalSwitches * 100).toFixed(2);
  
  // Print results
  console.log('');
  console.log('═══════════════════════════════════════════════════════════════════');
  console.log('Test Complete!');
  console.log('═══════════════════════════════════════════════════════════════════');
  console.log('');
  console.log('📊 Test Results:');
  console.log('─────────────────────────────────────────────────────────────────');
  console.log(`Total Switches:       ${results.totalSwitches}`);
  console.log(`Successful:           ${results.successfulSwitches} (${successRate}%)`);
  console.log(`Failed:               ${results.failedSwitches}`);
  console.log(`Total Duration:       ${Math.round(totalDuration / 1000)}s`);
  console.log('');
  console.log('⏱️  Response Time Statistics:');
  console.log('─────────────────────────────────────────────────────────────────');
  console.log(`Average:              ${stats.avg}ms`);
  console.log(`Median:               ${stats.median}ms`);
  console.log(`Min:                  ${stats.min}ms`);
  console.log(`Max:                  ${stats.max}ms`);
  console.log(`95th Percentile:      ${stats.p95}ms`);
  console.log(`99th Percentile:      ${stats.p99}ms`);
  console.log('');
  
  if (results.errors.length > 0) {
    console.log('❌ Errors Detected:');
    console.log('─────────────────────────────────────────────────────────────────');
    results.errors.forEach((err, idx) => {
      console.log(`${idx + 1}. Switch #${err.switchNumber} (${err.elapsed}s): ${err.error}`);
    });
    console.log('');
  }
  
  // Final verdict
  console.log('═══════════════════════════════════════════════════════════════════');
  if (results.failedSwitches === 0 && stats.avg < 200 && stats.p95 < 300 && !lagDetected) {
    console.log('✅ VERDICT: PASS');
    console.log('');
    console.log('Gmail dropdown maintains excellent performance throughout');
    console.log('2-minute continuous switching test. No lag detected.');
    console.log('═══════════════════════════════════════════════════════════════════');
    process.exit(0);
  } else if (results.failedSwitches > 0 || stats.max > 1000) {
    console.log('❌ VERDICT: FAIL');
    console.log('');
    console.log('Significant lag or errors detected during stress test.');
    console.log(`Failed switches: ${results.failedSwitches}`);
    console.log(`Max response time: ${stats.max}ms`);
    if (lagDetected) {
      console.log('⚠️  Multiple responses exceeded 500ms threshold');
    }
    console.log('═══════════════════════════════════════════════════════════════════');
    process.exit(1);
  } else if (stats.avg < 300 && stats.p95 < 500) {
    console.log('⚠️  VERDICT: PASS WITH WARNINGS');
    console.log('');
    console.log('Gmail dropdown generally performs well but shows occasional slowness.');
    console.log(`Average: ${stats.avg}ms, P95: ${stats.p95}ms`);
    console.log('Consider further optimization if consistent performance is critical.');
    console.log('═══════════════════════════════════════════════════════════════════');
    process.exit(0);
  } else {
    console.log('❌ VERDICT: MARGINAL FAIL');
    console.log('');
    console.log('Gmail dropdown shows degraded performance over time.');
    console.log(`Average: ${stats.avg}ms, P95: ${stats.p95}ms, Max: ${stats.max}ms`);
    console.log('Further optimization required.');
    console.log('═══════════════════════════════════════════════════════════════════');
    process.exit(1);
  }
}

// Run the test
runStressTest().catch(err => {
  console.error('');
  console.error('═══════════════════════════════════════════════════════════════════');
  console.error('❌ FATAL ERROR');
  console.error('═══════════════════════════════════════════════════════════════════');
  console.error(err);
  console.error('');
  process.exit(1);
});

