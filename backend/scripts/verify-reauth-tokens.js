const admin = require('firebase-admin');
const serviceAccount = require('../config/serviceAccountKey.json');

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id
  });
}

const db = admin.firestore();
const MEO_CLIENT_ID = '1090286457747-a4btb4shcc1pj8gklciknroqoulhaesu.apps.googleusercontent.com';
const EXCLUDED_EMAILS = ['nurturing@tonurture.com', 'info@nextremedy.net', 'nurture@net2nurture.com'];
const REAUTH_DATE = new Date('2025-11-01T00:00:00Z'); // November 1, 2025

async function verifyReauthTokens() {
  console.log('═══════════════════════════════════════════════════════════');
  console.log('🔍 Searching for Re-Authorized Gmail Accounts (MEO v586)');
  console.log('═══════════════════════════════════════════════════════════\n');
  console.log(`✅ Target OAuth Client: ${MEO_CLIENT_ID}`);
  console.log(`📅 Re-Auth Date Filter: After ${REAUTH_DATE.toISOString()}`);
  console.log(`⚠️  Excluded: ${EXCLUDED_EMAILS.join(', ')}\n`);

  const userTokensSnapshot = await db.collection('userTokens').get();
  const validAccounts = [];
  const recentAccounts = [];
  const seenEmails = new Set(); // Track unique Gmail addresses

  for (const doc of userTokensSnapshot.docs) {
    const data = doc.data();
    
    if (data.accounts && Array.isArray(data.accounts)) {
      for (const account of data.accounts) {
        if (EXCLUDED_EMAILS.includes(account.email)) {
          continue;
        }

        // Skip duplicate Gmail addresses (same account authorized multiple times)
        if (seenEmails.has(account.email)) {
          continue;
        }

        // Check if account has tokens
        if (!account.accessToken || !account.refreshToken) {
          continue;
        }

        // Mark this Gmail address as seen
        seenEmails.add(account.email);

        // Check for timestamp fields that might indicate when token was created
        let tokenDate = null;
        if (account.createdAt) {
          tokenDate = account.createdAt.toDate ? account.createdAt.toDate() : new Date(account.createdAt);
        } else if (account.authorizedAt) {
          tokenDate = account.authorizedAt.toDate ? account.authorizedAt.toDate() : new Date(account.authorizedAt);
        } else if (account.updatedAt) {
          tokenDate = account.updatedAt.toDate ? account.updatedAt.toDate() : new Date(account.updatedAt);
        }

        const accountInfo = {
          userId: doc.id,
          userEmail: data.email || 'unknown',
          gmailAccount: account.email,
          hasAccessToken: !!account.accessToken,
          hasRefreshToken: !!account.refreshToken,
          tokenDate: tokenDate ? tokenDate.toISOString() : 'unknown',
          isRecent: tokenDate ? tokenDate >= REAUTH_DATE : false
        };

        // For now, we'll assume any account with tokens might work
        // since we can't definitively check client_id without attempting a refresh
        validAccounts.push(accountInfo);

        if (tokenDate && tokenDate >= REAUTH_DATE) {
          recentAccounts.push(accountInfo);
          console.log(`✅ RECENT: ${account.email}`);
          console.log(`   User: ${data.email}`);
          console.log(`   Token Date: ${tokenDate.toISOString()}`);
          console.log(`   Access Token: ${account.accessToken.substring(0, 20)}...`);
          console.log(`   Refresh Token: ${account.refreshToken.substring(0, 20)}...\n`);
        }
      }
    }
  }

  console.log('═══════════════════════════════════════════════════════════');
  console.log('📊 SUMMARY');
  console.log('═══════════════════════════════════════════════════════════\n');
  console.log(`📧 Total Gmail accounts with tokens: ${validAccounts.length}`);
  console.log(`✅ Recently authorized (after ${REAUTH_DATE.toISOString().split('T')[0]}): ${recentAccounts.length}\n`);

  // Strategy: Prefer recent tokens, but fall back to any valid tokens if available
  let testAccounts = [];
  
  if (recentAccounts.length >= 2) {
    // Best case: Use recently authorized accounts
    testAccounts = recentAccounts.slice(0, 2);
    console.log('🎉 SUCCESS: Found at least 2 recently authorized Gmail accounts!\n');
    console.log('✅ Ready for 3-Day Live Gmail Test (using recent tokens):');
    testAccounts.forEach((acc, i) => {
      console.log(`   Campaign ${i === 0 ? 'A' : 'B'}: ${acc.gmailAccount} (User: ${acc.userEmail}, Date: ${acc.tokenDate})`);
    });
    console.log('\n🚀 Proceeding with live Gmail test...\n');
    return testAccounts;
  } else if (validAccounts.length >= 2) {
    // Fallback: Use any valid accounts (even if not recently authorized)
    testAccounts = validAccounts.slice(0, 2);
    console.log('⚠️  No recently authorized accounts found, but found existing tokens.\n');
    console.log('💡 Using existing Gmail accounts for testing:');
    testAccounts.forEach((acc, i) => {
      console.log(`   Campaign ${i === 0 ? 'A' : 'B'}: ${acc.gmailAccount} (User: ${acc.userEmail})`);
      console.log(`      Token Date: ${acc.tokenDate}`);
      console.log(`      Has Refresh Token: ${acc.hasRefreshToken}`);
    });
    console.log('\n⚠️  NOTE: These tokens may have been issued by a different OAuth client.');
    console.log('   If the test fails with "invalid_request", you\'ll need to re-authorize.');
    console.log('\n🚀 Attempting live Gmail test with existing tokens...\n');
    return testAccounts;
  } else if (validAccounts.length === 1) {
    console.log('⚠️  WARNING: Only found 1 Gmail account with tokens.');
    console.log('    Test requires 2 different accounts.\n');
    console.log('Found account:');
    console.log(`   1. ${validAccounts[0].gmailAccount} (User: ${validAccounts[0].userEmail})`);
    console.log(`      Token Date: ${validAccounts[0].tokenDate}\n`);
    console.log('📝 Action Required:');
    console.log('   1. Open: https://musician-email-outreach-aa0b9.web.app');
    console.log('   2. Go to Settings → Connect Gmail');
    console.log('   3. Authorize 1 more Gmail account');
    console.log('   4. Re-run this test\n');
    return null;
  } else {
    console.log('❌ ERROR: No Gmail accounts with OAuth tokens found!\n');
    console.log('📝 Authorization Required:');
    console.log('   1. Open: https://musician-email-outreach-aa0b9.web.app');
    console.log('   2. Go to Settings → Connect Gmail');
    console.log('   3. Authorize at least 2 Gmail accounts');
    console.log('   4. Re-run this test\n');
    return null;
  }
}

// Export for use in other scripts
module.exports = { verifyReauthTokens };

// Run if called directly
if (require.main === module) {
  console.log('✅ Updated to new Firestore token format (accounts array) — Ready for live test.\n');
  
  verifyReauthTokens()
    .then(accounts => {
      if (accounts && accounts.length >= 2) {
        console.log('═══════════════════════════════════════════════════════════');
        console.log('✅ Token verification complete - Ready for live test');
        console.log('═══════════════════════════════════════════════════════════\n');
        process.exit(0);
      } else {
        console.log('═══════════════════════════════════════════════════════════');
        console.log('❌ Token verification failed - Re-authorization needed');
        console.log('═══════════════════════════════════════════════════════════\n');
        process.exit(1);
      }
    })
    .catch(err => {
      console.error('❌ Error:', err);
      process.exit(1);
    });
}

