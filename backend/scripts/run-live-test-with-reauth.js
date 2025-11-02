const { verifyReauthTokens } = require('./verify-reauth-tokens');
const { exec } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);

async function runLiveTestWithReauth() {
  console.log('═══════════════════════════════════════════════════════════');
  console.log('🧪 MEO v586 - 3-Day Live Gmail Quota Test');
  console.log('═══════════════════════════════════════════════════════════\n');

  // Step 1: Verify tokens
  console.log('📋 STEP 1: Verifying OAuth Tokens...\n');
  const validAccounts = await verifyReauthTokens();

  if (!validAccounts || validAccounts.length < 2) {
    console.log('');
    console.log('═══════════════════════════════════════════════════════════');
    console.log('⚠️  PAUSED: Waiting for Gmail Re-Authorization');
    console.log('═══════════════════════════════════════════════════════════\n');
    console.log('🔧 IMMEDIATE ACTION REQUIRED:\n');
    console.log('1️⃣  Open MEO Frontend:');
    console.log('    https://musician-email-outreach-aa0b9.web.app\n');
    console.log('2️⃣  Log in with any user account\n');
    console.log('3️⃣  Navigate to: Settings → Connect Gmail\n');
    console.log('4️⃣  Click "Connect Gmail Account" and authorize 2 accounts');
    console.log('    ✅ Use any Gmail addresses EXCEPT:');
    console.log('       - nurture@net2nurture.com');
    console.log('       - info@nextremedy.net\n');
    console.log('5️⃣  After authorization completes, re-run this script:\n');
    console.log('    cd backend && node scripts/run-live-test-with-reauth.js\n');
    console.log('═══════════════════════════════════════════════════════════\n');
    console.log('💡 TIP: You can re-authorize existing Gmail accounts');
    console.log('   (e.g., ferrerdaniel68945@gmail.com) to generate new');
    console.log('   compatible tokens. The system will automatically detect');
    console.log('   them and proceed with the test.\n');
    process.exit(1);
  }

  // Step 2: Run live test
  console.log('');
  console.log('═══════════════════════════════════════════════════════════');
  console.log('📋 STEP 2: Running 3-Day Live Gmail Test');
  console.log('═══════════════════════════════════════════════════════════\n');
  console.log('⚙️  Test Configuration:');
  console.log(`   • Campaign A (Quota Full): ${validAccounts[0].gmailAccount}`);
  console.log(`   • Campaign B (Normal Flow): ${validAccounts[1].gmailAccount}`);
  console.log('   • Mode: testMode=true, useLiveGmail=true');
  console.log('   • Quota: 2 emails/day per sender');
  console.log('   • Interval: 5 seconds (accelerated)');
  console.log('   • Duration: 3 simulated days (~6 minutes)\n');
  console.log('🚀 Starting test...\n');

  try {
    // Update test script to use the verified accounts
    const testScript = `
      // Auto-generated config for verified accounts
      const VERIFIED_ACCOUNTS = ${JSON.stringify(validAccounts, null, 2)};
      
      // Run the actual test
      require('./test-complete-quota-flow-NEW.js');
    `;

    // Execute the test
    const { stdout, stderr } = await execPromise(
      'node scripts/test-complete-quota-flow-NEW.js',
      { 
        cwd: '/Users/home/Documents/vs-code/musician-email-outreach/updated-musicain-email-outeach-googlebase-main/backend',
        maxBuffer: 10 * 1024 * 1024 // 10MB buffer for long output
      }
    );

    console.log(stdout);
    if (stderr) console.error('Warnings:', stderr);

    console.log('');
    console.log('═══════════════════════════════════════════════════════════');
    console.log('✅ 3-Day Live Gmail Test Complete');
    console.log('═══════════════════════════════════════════════════════════\n');
    process.exit(0);
  } catch (error) {
    console.error('');
    console.error('═══════════════════════════════════════════════════════════');
    console.error('❌ Test Failed');
    console.error('═══════════════════════════════════════════════════════════\n');
    console.error('Error:', error.message);
    if (error.stdout) console.log('\nOutput:', error.stdout);
    if (error.stderr) console.error('\nErrors:', error.stderr);
    process.exit(1);
  }
}

runLiveTestWithReauth();

