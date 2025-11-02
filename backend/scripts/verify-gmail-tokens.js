/**
 * Gmail Token Scope Verification Script
 * Checks if test Gmail accounts have correct OAuth scopes
 */

const admin = require('firebase-admin');
const { google } = require('googleapis');
const path = require('path');

// Initialize Firebase Admin
const serviceAccount = require('../config/serviceAccountKey.json');

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id
  });
}

const db = admin.firestore();

const TEST_EMAILS = [
  'ferrerdaniel68945@gmail.com',
  'fehmitogayuv3497@gmail.com'
];

const REQUIRED_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/gmail.modify',
  'https://www.googleapis.com/auth/gmail.readonly'
];

async function verifyGmailTokens() {
  console.log('═══════════════════════════════════════════════════════════');
  console.log('🔍 Gmail Token & Scope Verification');
  console.log('═══════════════════════════════════════════════════════════\n');
  
  for (const email of TEST_EMAILS) {
    console.log(`\n📧 Checking: ${email}`);
    console.log('─'.repeat(60));
    
    try {
      // Find user with this Gmail account
      const userTokensSnapshot = await db.collection('userTokens').get();
      let userDoc = null;
      let gmailAccountObj = null;
      
      for (const doc of userTokensSnapshot.docs) {
        const data = doc.data();
        if (data.accounts && Array.isArray(data.accounts)) {
          const account = data.accounts.find(acc => acc.email === email);
          if (account) {
            userDoc = { id: doc.id, ...data };
            gmailAccountObj = account;
            break;
          }
        }
      }
      
      if (!userDoc || !gmailAccountObj) {
        console.log(`❌ NOT FOUND in Firestore userTokens collection`);
        continue;
      }
      
      console.log(`✅ Found in userTokens (userId: ${userDoc.id})`);
      console.log(`   Email: ${gmailAccountObj.email}`);
      console.log(`   Has accessToken: ${!!gmailAccountObj.accessToken}`);
      console.log(`   Has refreshToken: ${!!gmailAccountObj.refreshToken}`);
      
      // Handle tokenExpiry safely
      let expiryDate = 'NOT SET';
      let isExpired = false;
      if (gmailAccountObj.tokenExpiry) {
        try {
          if (typeof gmailAccountObj.tokenExpiry === 'number') {
            expiryDate = new Date(gmailAccountObj.tokenExpiry).toISOString();
            isExpired = Date.now() > gmailAccountObj.tokenExpiry;
          } else if (gmailAccountObj.tokenExpiry._seconds) {
            // Firestore Timestamp
            expiryDate = new Date(gmailAccountObj.tokenExpiry._seconds * 1000).toISOString();
            isExpired = Date.now() > (gmailAccountObj.tokenExpiry._seconds * 1000);
          } else {
            expiryDate = 'INVALID FORMAT';
          }
        } catch (e) {
          expiryDate = 'ERROR PARSING';
        }
      }
      console.log(`   Token Expiry: ${expiryDate}`);
      console.log(`   Token Expired: ${isExpired ? '❌ YES' : '✅ NO'}`);
      
      // Check scopes if available
      if (gmailAccountObj.scope) {
        const scopes = gmailAccountObj.scope.split(' ');
        console.log(`\n   📋 Token Scopes (${scopes.length}):`);
        scopes.forEach(scope => {
          const isRequired = REQUIRED_SCOPES.includes(scope);
          console.log(`      ${isRequired ? '✅' : '  '} ${scope}`);
        });
        
        console.log(`\n   🔍 Required Scope Check:`);
        const missingScopes = [];
        for (const reqScope of REQUIRED_SCOPES) {
          const hasScope = scopes.includes(reqScope);
          console.log(`      ${hasScope ? '✅' : '❌'} ${reqScope}`);
          if (!hasScope) missingScopes.push(reqScope);
        }
        
        if (missingScopes.length > 0) {
          console.log(`\n   ⚠️  MISSING ${missingScopes.length} REQUIRED SCOPE(S):`);
          missingScopes.forEach(scope => console.log(`      ❌ ${scope}`));
          console.log(`\n   🔧 ACTION NEEDED: Re-authorize this Gmail account with correct scopes`);
        } else {
          console.log(`\n   ✅ All required scopes present!`);
        }
      } else {
        console.log(`\n   ⚠️  No "scope" field found in token data`);
        console.log(`   🔧 ACTION NEEDED: Token may be from old OAuth flow, re-authorize recommended`);
      }
      
      // Test token validity by trying to refresh it
      console.log(`\n   🔄 Testing token refresh...`);
      try {
        const oauth2Client = new google.auth.OAuth2(
          process.env.GOOGLE_CLIENT_ID,
          process.env.GOOGLE_CLIENT_SECRET,
          process.env.GOOGLE_REDIRECT_URI
        );
        
        // Convert tokenExpiry to number if needed
        let tokenExpiryNum = null;
        if (gmailAccountObj.tokenExpiry) {
          if (typeof gmailAccountObj.tokenExpiry === 'number') {
            tokenExpiryNum = gmailAccountObj.tokenExpiry;
          } else if (gmailAccountObj.tokenExpiry._seconds) {
            tokenExpiryNum = gmailAccountObj.tokenExpiry._seconds * 1000;
          }
        }
        
        oauth2Client.setCredentials({
          access_token: gmailAccountObj.accessToken,
          refresh_token: gmailAccountObj.refreshToken,
          expiry_date: tokenExpiryNum
        });
        
        if (!tokenExpiryNum || Date.now() > tokenExpiryNum) {
          console.log(`   ⚡ Token expired, attempting refresh...`);
          const { credentials } = await oauth2Client.refreshAccessToken();
          console.log(`   ✅ Token refresh SUCCESSFUL`);
          console.log(`   📅 New expiry: ${new Date(credentials.expiry_date).toISOString()}`);
          
          // Update Firestore with new token
          const userTokenRef = db.collection('userTokens').doc(userDoc.id);
          const accounts = userDoc.accounts.map(acc => 
            acc.email === email 
              ? { ...acc, accessToken: credentials.access_token, tokenExpiry: credentials.expiry_date }
              : acc
          );
          await userTokenRef.update({ accounts });
          console.log(`   💾 Updated token in Firestore`);
        } else {
          console.log(`   ✅ Token still valid (no refresh needed)`);
        }
        
        // Try to initialize Gmail API
        const gmail = google.gmail({ version: 'v1', auth: oauth2Client });
        const profile = await gmail.users.getProfile({ userId: 'me' });
        console.log(`   ✅ Gmail API connection SUCCESSFUL`);
        console.log(`   📬 Email: ${profile.data.emailAddress}`);
        console.log(`   📊 Total messages: ${profile.data.messagesTotal}`);
        
      } catch (tokenError) {
        console.log(`   ❌ Token refresh/validation FAILED:`);
        console.log(`      Error: ${tokenError.message}`);
        if (tokenError.response?.data) {
          console.log(`      Details:`, JSON.stringify(tokenError.response.data, null, 2));
        }
        console.log(`   🔧 ACTION NEEDED: Token may be revoked, re-authorize this Gmail account`);
      }
      
    } catch (error) {
      console.log(`❌ Error checking ${email}:`, error.message);
    }
  }
  
  console.log('\n═══════════════════════════════════════════════════════════');
  console.log('📊 Verification Complete');
  console.log('═══════════════════════════════════════════════════════════\n');
  
  process.exit(0);
}

verifyGmailTokens().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});

