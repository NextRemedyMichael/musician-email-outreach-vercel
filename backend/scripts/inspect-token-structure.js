/**
 * Inspect Gmail Token Structure in Firestore
 * Shows raw token data to understand which OAuth client created them
 */

const admin = require('firebase-admin');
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

async function inspectTokens() {
  console.log('═══════════════════════════════════════════════════════════');
  console.log('🔍 Gmail Token Structure Inspection');
  console.log('═══════════════════════════════════════════════════════════\n');
  
  for (const email of TEST_EMAILS) {
    console.log(`\n📧 ${email}`);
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
        console.log(`❌ NOT FOUND in Firestore\n`);
        continue;
      }
      
      console.log(`✅ Found in userTokens (userId: ${userDoc.id})\n`);
      
      // Show all fields in the account object
      console.log('📋 Complete Token Structure:');
      console.log(JSON.stringify(gmailAccountObj, null, 2));
      
      // Check for refresh token format
      if (gmailAccountObj.refreshToken) {
        const refreshPrefix = gmailAccountObj.refreshToken.substring(0, 30);
        console.log(`\n🔑 Refresh Token Prefix: ${refreshPrefix}...`);
        console.log(`   Length: ${gmailAccountObj.refreshToken.length} characters`);
      }
      
    } catch (error) {
      console.log(`❌ Error inspecting ${email}:`, error.message);
    }
  }
  
  console.log('\n═══════════════════════════════════════════════════════════');
  console.log('📊 Inspection Complete');
  console.log('═══════════════════════════════════════════════════════════\n');
  
  process.exit(0);
}

inspectTokens().catch(error => {
  console.error('Fatal error:', error);
  process.exit(1);
});

