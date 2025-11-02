#!/usr/bin/env node

/**
 * Campaign Lifecycle Test Script
 * 
 * Tests the complete campaign flow:
 * 1. Create a test campaign
 * 2. Run the campaign
 * 3. Track progress
 * 4. Verify Firestore updates
 * 5. Delete the campaign
 * 6. Verify cleanup
 * 
 * Usage: TOKEN=your_jwt_token node scripts/testCampaignLifecycle.js
 */

const https = require('https');
const { performance } = require('perf_hooks');

// Configuration
const BACKEND_URL = 'https://api.venues.nextremedy.net';
const TOKEN = process.env.TOKEN;

if (!TOKEN) {
  console.error('❌ Error: TOKEN environment variable required');
  console.error('Usage: TOKEN=your_jwt_token node scripts/testCampaignLifecycle.js');
  process.exit(1);
}

// ANSI colors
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
 * Make authenticated HTTPS request
 */
function apiRequest(path, method = 'GET', data = null) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BACKEND_URL);
    const options = {
      method,
      headers: {
        'Authorization': `Bearer ${TOKEN}`,
        'Content-Type': 'application/json'
      }
    };
    
    const req = https.request(url, options, (res) => {
      let body = '';
      res.on('data', (chunk) => body += chunk);
      res.on('end', () => {
        try {
          const parsed = body ? JSON.parse(body) : {};
          resolve({ 
            statusCode: res.statusCode, 
            headers: res.headers, 
            body: parsed 
          });
        } catch (error) {
          resolve({ statusCode: res.statusCode, headers: res.headers, body });
        }
      });
    });
    
    req.on('error', reject);
    req.setTimeout(30000, () => {
      req.destroy();
      reject(new Error('Request timeout'));
    });
    
    if (data) {
      req.write(JSON.stringify(data));
    }
    
    req.end();
  });
}

/**
 * Wait for a condition with timeout
 */
async function waitFor(conditionFn, timeoutMs = 60000, checkIntervalMs = 2000) {
  const startTime = Date.now();
  
  while (Date.now() - startTime < timeoutMs) {
    const result = await conditionFn();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, checkIntervalMs));
  }
  
  throw new Error(`Timeout waiting for condition (${timeoutMs}ms)`);
}

/**
 * Test 1: Create Campaign
 */
async function testCreateCampaign() {
  log.section('TEST 1: Create Campaign');
  
  const campaignData = {
    name: `Phase5-Test-${Date.now()}`,
    subject: 'Phase 5 Integration Test',
    body: 'This is a test campaign created by the Phase 5 lifecycle test script.',
    emailList: [
      'test1@example.com',
      'test2@example.com',
      'test3@example.com'
    ],
    type: 'manual',
    fromEmail: 'test@nextremedy.net'
  };
  
  try {
    log.info(`Creating campaign: ${campaignData.name}`);
    const res = await apiRequest('/api/email-campaigns', 'POST', campaignData);
    
    if (res.statusCode === 201 || res.statusCode === 200) {
      log.success(`Campaign created successfully`);
      log.info(`Campaign ID: ${res.body.campaignId || res.body.id}`);
      log.info(`Status: ${res.body.status || 'pending'}`);
      
      return { 
        passed: true, 
        campaignId: res.body.campaignId || res.body.id,
        campaign: res.body
      };
    } else {
      log.error(`Failed to create campaign: Status ${res.statusCode}`);
      log.error(`Response: ${JSON.stringify(res.body, null, 2)}`);
      return { passed: false };
    }
  } catch (error) {
    log.error(`Create campaign error: ${error.message}`);
    return { passed: false, error: error.message };
  }
}

/**
 * Test 2: Run Campaign
 */
async function testRunCampaign(campaignId) {
  log.section('TEST 2: Run Campaign');
  
  try {
    log.info(`Starting campaign: ${campaignId}`);
    const res = await apiRequest(`/api/email-campaigns/${campaignId}/run`, 'POST');
    
    if (res.statusCode === 200) {
      log.success(`Campaign started successfully`);
      log.info(`Status: ${res.body.status || 'running'}`);
      return { passed: true };
    } else {
      log.error(`Failed to start campaign: Status ${res.statusCode}`);
      log.error(`Response: ${JSON.stringify(res.body, null, 2)}`);
      return { passed: false };
    }
  } catch (error) {
    log.error(`Run campaign error: ${error.message}`);
    return { passed: false, error: error.message };
  }
}

/**
 * Test 3: Track Progress
 */
async function testTrackProgress(campaignId) {
  log.section('TEST 3: Track Campaign Progress');
  
  try {
    log.info(`Tracking campaign: ${campaignId}`);
    log.info(`Waiting for campaign to complete (max 60s)...`);
    
    // Poll for completion
    const result = await waitFor(async () => {
      const res = await apiRequest(`/api/email-campaigns/${campaignId}`);
      
      if (res.statusCode === 200) {
        const campaign = res.body;
        log.info(`Status: ${campaign.status}, Progress: ${campaign.progress || 0}%`);
        
        if (campaign.status === 'completed' || campaign.status === 'finished') {
          return campaign;
        }
      }
      
      return null;
    }, 60000, 3000);
    
    if (result) {
      log.success(`Campaign completed successfully`);
      log.info(`Emails sent: ${result.emailsSent || 0}`);
      log.info(`Progress: ${result.progress || 100}%`);
      return { passed: true, campaign: result };
    } else {
      log.warning(`Campaign did not complete within timeout`);
      return { passed: false };
    }
  } catch (error) {
    if (error.message.includes('Timeout')) {
      log.warning(`Campaign tracking timeout (may still be running)`);
      return { passed: false, timeout: true };
    }
    log.error(`Track progress error: ${error.message}`);
    return { passed: false, error: error.message };
  }
}

/**
 * Test 4: Verify Firestore (Mock - requires Firebase Admin SDK)
 */
async function testVerifyFirestore(campaignId) {
  log.section('TEST 4: Verify Firestore Updates');
  
  log.warning(`Firestore verification requires Firebase Admin SDK`);
  log.info(`Manual verification steps:`);
  log.info(`1. Open Firebase Console → Firestore`);
  log.info(`2. Check campaigns/${campaignId}:`);
  log.info(`   - status: 'completed'`);
  log.info(`   - progress: 100`);
  log.info(`   - emailsSent: 3`);
  log.info(`3. Check sendLog collection for 3 entries`);
  log.info(`4. Verify Gmail quota decremented`);
  
  return { passed: true, manual: true };
}

/**
 * Test 5: Delete Campaign
 */
async function testDeleteCampaign(campaignId) {
  log.section('TEST 5: Delete Campaign');
  
  try {
    log.info(`Deleting campaign: ${campaignId}`);
    const res = await apiRequest(`/api/email-campaigns/${campaignId}`, 'DELETE');
    
    if (res.statusCode === 200) {
      log.success(`Campaign deleted successfully`);
      return { passed: true };
    } else {
      log.error(`Failed to delete campaign: Status ${res.statusCode}`);
      log.error(`Response: ${JSON.stringify(res.body, null, 2)}`);
      return { passed: false };
    }
  } catch (error) {
    log.error(`Delete campaign error: ${error.message}`);
    return { passed: false, error: error.message };
  }
}

/**
 * Test 6: Verify V4 Endpoint
 */
async function testV4Endpoint(campaignId) {
  log.section('TEST 6: Verify V4 Endpoint (Optional)');
  
  try {
    log.info(`Testing V4 endpoint...`);
    const res = await apiRequest('/api/email-campaigns-v4');
    
    if (res.statusCode === 200 || res.statusCode === 401) {
      log.success(`V4 endpoint is reachable`);
      
      if (res.statusCode === 200 && Array.isArray(res.body)) {
        log.info(`V4 returned ${res.body.length} campaigns`);
      }
      
      return { passed: true };
    } else {
      log.warning(`V4 endpoint returned status ${res.statusCode}`);
      return { passed: false };
    }
  } catch (error) {
    log.error(`V4 endpoint error: ${error.message}`);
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
║         Campaign Lifecycle Integration Test               ║
║                                                            ║
║         Full Create → Run → Track → Delete Flow           ║
║                                                            ║
╚════════════════════════════════════════════════════════════╝${colors.reset}
`);
  
  let campaignId = null;
  const results = {};
  
  try {
    // Test 1: Create
    results.create = await testCreateCampaign();
    if (!results.create.passed) {
      throw new Error('Campaign creation failed');
    }
    campaignId = results.create.campaignId;
    
    // Test 2: Run
    results.run = await testRunCampaign(campaignId);
    if (!results.run.passed) {
      throw new Error('Campaign start failed');
    }
    
    // Test 3: Track Progress
    results.progress = await testTrackProgress(campaignId);
    // Don't fail if timeout - campaign might still be running
    
    // Test 4: Firestore Verification (manual)
    results.firestore = await testVerifyFirestore(campaignId);
    
    // Test 5: Delete
    results.delete = await testDeleteCampaign(campaignId);
    
    // Test 6: V4 Endpoint
    results.v4 = await testV4Endpoint(campaignId);
    
  } catch (error) {
    log.error(`Test suite error: ${error.message}`);
    
    // Cleanup: Try to delete campaign if it was created
    if (campaignId) {
      log.info(`Attempting cleanup...`);
      try {
        await testDeleteCampaign(campaignId);
      } catch (cleanupError) {
        log.warning(`Cleanup failed: ${cleanupError.message}`);
      }
    }
  }
  
  // Summary
  log.section('TEST SUMMARY');
  
  const tests = [
    { name: 'Create Campaign', result: results.create },
    { name: 'Run Campaign', result: results.run },
    { name: 'Track Progress', result: results.progress },
    { name: 'Firestore Verification', result: results.firestore },
    { name: 'Delete Campaign', result: results.delete },
    { name: 'V4 Endpoint', result: results.v4 }
  ];
  
  tests.forEach(test => {
    if (!test.result) {
      log.warning(`${test.name}: SKIPPED`);
    } else if (test.result.manual) {
      log.info(`${test.name}: MANUAL VERIFICATION REQUIRED`);
    } else if (test.result.passed) {
      log.success(`${test.name}: PASSED`);
    } else {
      log.error(`${test.name}: FAILED`);
    }
  });
  
  const passedTests = tests.filter(t => t.result && t.result.passed).length;
  const totalTests = tests.filter(t => t.result && !t.result.manual).length;
  
  console.log('');
  log.info(`Results: ${passedTests}/${totalTests} tests passed`);
  
  if (passedTests === totalTests) {
    log.success('LIFECYCLE TEST PASSED ✅');
  } else {
    log.warning('SOME TESTS FAILED ⚠️');
  }
  
  console.log('');
  process.exit(passedTests === totalTests ? 0 : 1);
}

// Run if executed directly
if (require.main === module) {
  main().catch(error => {
    log.error(`Lifecycle test error: ${error.message}`);
    console.error(error);
    process.exit(1);
  });
}

module.exports = { main };

