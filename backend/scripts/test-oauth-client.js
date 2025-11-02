/**
 * Test OAuth Client Configuration
 * Verifies that the OAuth client can be initialized and make API calls
 */

const { google } = require('googleapis');
require('dotenv').config();

async function testOAuthClient() {
  console.log('═══════════════════════════════════════════════════════════');
  console.log('🔍 OAuth Client Configuration Test');
  console.log('═══════════════════════════════════════════════════════════\n');
  
  const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
  const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
  const REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI;
  
  console.log('📋 Environment Variables:');
  console.log(`   CLIENT_ID: ${CLIENT_ID ? CLIENT_ID.substring(0, 20) + '...' : '❌ NOT SET'}`);
  console.log(`   CLIENT_SECRET: ${CLIENT_SECRET ? CLIENT_SECRET.substring(0, 15) + '...' : '❌ NOT SET'}`);
  console.log(`   REDIRECT_URI: ${REDIRECT_URI || '❌ NOT SET'}`);
  
  if (!CLIENT_ID || !CLIENT_SECRET || !REDIRECT_URI) {
    console.log('\n❌ Missing required environment variables!');
    process.exit(1);
  }
  
  try {
    console.log('\n🔧 Initializing OAuth2 Client...');
    const oauth2Client = new google.auth.OAuth2(
      CLIENT_ID,
      CLIENT_SECRET,
      REDIRECT_URI
    );
    console.log('✅ OAuth2 Client initialized successfully');
    
    // Generate auth URL to verify client works
    console.log('\n🔗 Generating OAuth consent URL...');
    const authUrl = oauth2Client.generateAuthUrl({
      access_type: 'offline',
      scope: [
        'https://www.googleapis.com/auth/gmail.send',
        'https://www.googleapis.com/auth/gmail.compose',
        'https://www.googleapis.com/auth/gmail.modify',
        'https://www.googleapis.com/auth/userinfo.email',
        'https://www.googleapis.com/auth/userinfo.profile',
        'https://mail.google.com/'
      ],
      prompt: 'consent'
    });
    
    console.log('✅ Auth URL generated successfully');
    console.log('\n📎 OAuth Consent URL (first 150 chars):');
    console.log(`   ${authUrl.substring(0, 150)}...`);
    
    // Verify client_id is in the URL
    if (authUrl.includes(CLIENT_ID)) {
      console.log('\n✅ Client ID properly embedded in auth URL');
    } else {
      console.log('\n❌ Client ID NOT found in auth URL - configuration error!');
    }
    
    // Now test with a real refresh token
    console.log('\n🔄 Testing token refresh with real Firestore token...');
    const admin = require('firebase-admin');
    const serviceAccount = require('../config/serviceAccountKey.json');
    
    if (!admin.apps.length) {
      admin.initializeApp({
        credential: admin.credential.cert(serviceAccount),
        projectId: serviceAccount.project_id
      });
    }
    
    const db = admin.firestore();
    const userTokensSnapshot = await db.collection('userTokens').get();
    
    let testToken = null;
    for (const doc of userTokensSnapshot.docs) {
      const data = doc.data();
      if (data.accounts && Array.isArray(data.accounts) && data.accounts.length > 0) {
        const account = data.accounts.find(acc => acc.email === 'ferrerdaniel68945@gmail.com');
        if (account && account.refreshToken) {
          testToken = account;
          break;
        }
      }
    }
    
    if (!testToken) {
      console.log('⚠️  No test token found, skipping refresh test');
      console.log('\n═══════════════════════════════════════════════════════════');
      console.log('✅ OAuth Client Configuration: VALID');
      console.log('📊 Summary: Client can be initialized and generate auth URLs');
      console.log('═══════════════════════════════════════════════════════════\n');
      process.exit(0);
    }
    
    console.log(`   Found token for: ${testToken.email}`);
    console.log(`   Refresh token prefix: ${testToken.refreshToken.substring(0, 20)}...`);
    
    // Set credentials with existing token
    oauth2Client.setCredentials({
      refresh_token: testToken.refreshToken
    });
    
    console.log('\n   Attempting to refresh access token...');
    try {
      const { credentials } = await oauth2Client.refreshAccessToken();
      console.log('   ✅ Token refresh SUCCESSFUL!');
      console.log(`   📅 New access token expiry: ${new Date(credentials.expiry_date).toISOString()}`);
      console.log(`   🔑 New access token prefix: ${credentials.access_token.substring(0, 30)}...`);
      
      // Test Gmail API call
      console.log('\n📧 Testing Gmail API connection...');
      const gmail = google.gmail({ version: 'v1', auth: oauth2Client });
      const profile = await gmail.users.getProfile({ userId: 'me' });
      console.log(`   ✅ Gmail API connection SUCCESSFUL`);
      console.log(`   📬 Email: ${profile.data.emailAddress}`);
      console.log(`   📊 Messages: ${profile.data.messagesTotal}`);
      
    } catch (refreshError) {
      console.log('   ❌ Token refresh FAILED:');
      console.log(`      Error: ${refreshError.message}`);
      if (refreshError.response?.data) {
        console.log(`      Details:`, JSON.stringify(refreshError.response.data, null, 2));
      }
      
      // Check if it's a client ID mismatch
      if (refreshError.message.includes('client ID') || refreshError.message.includes('invalid_request')) {
        console.log('\n🔍 Analysis:');
        console.log('   This refresh token was likely created with a DIFFERENT OAuth client.');
        console.log('   Refresh tokens are permanently tied to the client_id that created them.');
        console.log('\n💡 Solutions:');
        console.log('   1. Use the same OAuth client that originally created these tokens');
        console.log('   2. OR: Have users re-authorize via MEO\'s OAuth flow to get new tokens');
        console.log('   3. OR: Create a new OAuth client and update these test accounts');
      }
    }
    
    console.log('\n═══════════════════════════════════════════════════════════');
    console.log('✅ OAuth Client Configuration: VALID');
    console.log('📊 Summary: Client can be initialized, but refresh token may be');
    console.log('   from a different OAuth client or has been revoked.');
    console.log('═══════════════════════════════════════════════════════════\n');
    
  } catch (error) {
    console.log('\n❌ OAuth Client Test FAILED:');
    console.log(`   Error: ${error.message}`);
    if (error.stack) {
      console.log(`\n   Stack trace:`);
      console.log(error.stack);
    }
    process.exit(1);
  }
  
  process.exit(0);
}

testOAuthClient();

