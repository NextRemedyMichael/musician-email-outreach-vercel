/**
 * Test Gmail Send with Refreshed Tokens
 * Tests if we can actually send emails with MEO's OAuth credentials
 */

const { google } = require('googleapis');
const admin = require('firebase-admin');
require('dotenv').config();

// Initialize Firebase Admin
const serviceAccount = require('../config/serviceAccountKey.json');
if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id
  });
}

const db = admin.firestore();

const createRawEmail = ({ to, from, subject, body }) => {
  const str = [
    `To: ${to}`,
    `From: ${from}`,
    `Subject: ${subject}`,
    '',
    body,
  ].join('\n');
  
  return Buffer.from(str)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
};

async function testGmailSend() {
  console.log('═══════════════════════════════════════════════════════════');
  console.log('🧪 Gmail Send Test with MEO OAuth Credentials');
  console.log('═══════════════════════════════════════════════════════════\n');
  
  const CLIENT_ID = process.env.GOOGLE_CLIENT_ID;
  const CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET;
  const REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI;
  
  console.log('📋 Using MEO OAuth Client:');
  console.log(`   CLIENT_ID: ${CLIENT_ID.substring(0, 20)}...`);
  console.log(`   REDIRECT_URI: ${REDIRECT_URI}\n`);
  
  try {
    // Get test token from Firestore
    console.log('🔍 Fetching test Gmail account from Firestore...');
    const userTokensSnapshot = await db.collection('userTokens').get();
    
    let testAccount = null;
    for (const doc of userTokensSnapshot.docs) {
      const data = doc.data();
      if (data.accounts && Array.isArray(data.accounts)) {
        const account = data.accounts.find(acc => acc.email === 'ferrerdaniel68945@gmail.com');
        if (account && account.refreshToken) {
          testAccount = account;
          break;
        }
      }
    }
    
    if (!testAccount) {
      console.log('❌ Test account not found');
      process.exit(1);
    }
    
    console.log(`✅ Found account: ${testAccount.email}`);
    console.log(`   Scopes: ${testAccount.scopes ? testAccount.scopes.length : 0} scopes available`);
    
    // Initialize OAuth client
    const oauth2Client = new google.auth.OAuth2(CLIENT_ID, CLIENT_SECRET, REDIRECT_URI);
    
    // Set credentials
    oauth2Client.setCredentials({
      refresh_token: testAccount.refreshToken
    });
    
    console.log('\n🔄 Refreshing access token...');
    const { credentials } = await oauth2Client.refreshAccessToken();
    console.log('✅ Token refreshed successfully');
    console.log(`   Expiry: ${new Date(credentials.expiry_date).toISOString()}`);
    
    // Initialize Gmail API
    const gmail = google.gmail({ version: 'v1', auth: oauth2Client });
    
    // Test send email
    const testEmail = {
      to: 'fehmitogayuv3497@gmail.com',
      from: testAccount.email,
      subject: `✅ MEO OAuth Test ${Date.now()}`,
      body: `This is a test email from MEO backend using restored OAuth credentials.\n\nTimestamp: ${new Date().toISOString()}\nClient ID: ${CLIENT_ID.substring(0, 30)}...`
    };
    
    console.log('\n📧 Preparing test email...');
    console.log(`   From: ${testEmail.from}`);
    console.log(`   To: ${testEmail.to}`);
    console.log(`   Subject: ${testEmail.subject}`);
    
    const rawMessage = createRawEmail(testEmail);
    console.log(`   Raw message length: ${rawMessage.length} chars`);
    
    console.log('\n🚀 Sending email via Gmail API...');
    const sendResult = await gmail.users.messages.send({
      userId: 'me',
      requestBody: {
        raw: rawMessage,
      },
    });
    
    console.log('✅ EMAIL SENT SUCCESSFULLY!');
    console.log(`   Message ID: ${sendResult.data.id}`);
    console.log(`   Thread ID: ${sendResult.data.threadId}`);
    console.log(`   Label IDs: ${sendResult.data.labelIds?.join(', ') || 'none'}`);
    
    console.log('\n═══════════════════════════════════════════════════════════');
    console.log('🎉 SUCCESS: MEO OAuth Configuration Works!');
    console.log('═══════════════════════════════════════════════════════════');
    console.log('\n✅ Verified:');
    console.log('   - OAuth client can be initialized');
    console.log('   - Refresh tokens work with MEO credentials');
    console.log('   - Gmail API accepts access tokens');
    console.log('   - Emails can be sent successfully');
    console.log('\n📊 Status: PRODUCTION READY');
    console.log('═══════════════════════════════════════════════════════════\n');
    
  } catch (error) {
    console.log('\n❌ Gmail send test FAILED:');
    console.log(`   Error: ${error.message}`);
    if (error.response?.data) {
      console.log(`   Details:`, JSON.stringify(error.response.data, null, 2));
    }
    if (error.stack) {
      console.log(`\n   Stack trace:`);
      console.log(error.stack);
    }
    process.exit(1);
  }
  
  process.exit(0);
}

testGmailSend();

