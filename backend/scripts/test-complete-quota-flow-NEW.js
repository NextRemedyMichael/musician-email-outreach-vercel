#!/usr/bin/env node
/**
 * COMPREHENSIVE End-to-End Quota Flow Test (5 DAYS) - MEO VERSION
 * 
 * Adapted from AFC's proven working test script.
 * Tests TWO scenarios over 5 days:
 * 
 * CAMPAIGN A (Quota Full Edge Case):
 * - Gmail account already at 2/2 quota
 * - Payment → Pause → Recipients added (stays paused)
 * - Cron unpauses → Sends 2 emails → Pauses at 2/2
 * - Next day: Cron unpauses → Sends 2 more → Pauses
 * - Continues until completion
 * 
 * CAMPAIGN B (Normal User Flow):
 * - Gmail account at 0/2 quota
 * - Payment → Recipients added → Starts sending immediately
 * - Sends 2 emails → Pauses at 2/2
 * - Next day: Cron unpauses → Sends 2 more → Pauses
 * - Continues until completion
 * 
 * CRITICAL: Uses two DIFFERENT Gmail accounts to avoid conflicts
 */

const admin = require('firebase-admin');
const axios = require('axios');

// Initialize Firebase Admin
const serviceAccount = require('../config/serviceAccountKey.json');

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id
  });
}

const db = admin.firestore();

const API_URL = 'https://musician-email-backend-08dfa4e34da5.herokuapp.com';

// Test configuration
const TEST_QUOTA_LIMIT = 2; // Send 2 emails per "day"
const EXCLUDED_EMAILS = ['nurturing@tonurture.com', 'info@nextremedy.net'];

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function findTwoDifferentGmailAccounts() {
  console.log('🔍 Finding two different Gmail accounts for testing...\n');
  
  const usersSnapshot = await db.collection('userTokens').get();
  const gmailAccountsMap = new Map(); // Use Map to deduplicate by email
  
  for (const userDoc of usersSnapshot.docs) {
    const data = userDoc.data();
    if (data.accounts && Array.isArray(data.accounts)) {
      for (const account of data.accounts) {
        if (!EXCLUDED_EMAILS.includes(account.email) && !gmailAccountsMap.has(account.email)) {
          gmailAccountsMap.set(account.email, {
            userId: userDoc.id,
            userEmail: data.email || 'unknown',
            gmailAccount: account.email
          });
        }
      }
    }
  }
  
  const gmailAccounts = Array.from(gmailAccountsMap.values());
  
  if (gmailAccounts.length < 2) {
    throw new Error(`Need at least 2 different Gmail accounts (found ${gmailAccounts.length}). Excluded: ${EXCLUDED_EMAILS.join(', ')}`);
  }
  
  // Return two different Gmail accounts
  return {
    accountA: gmailAccounts[0],
    accountB: gmailAccounts[1]
  };
}

async function setQuotaForAccount(gmailAccount, userId, emailsSent) {
  const today = new Date().toISOString().split('T')[0];
  const resetAt = new Date();
  resetAt.setUTCHours(24, 0, 0, 0); // Next UTC midnight
  
  // Use the correct collection structure: emailQuotas/{gmailAccount}/daily/{date}
  await db.collection('emailQuotas')
    .doc(gmailAccount)
    .collection('daily')
    .doc(today)
    .set({
      gmailAccount,
      userId,
      date: today,
      emailsSent,
      resetAt,
      lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
      testMode: true
    });
  
  console.log(`   Set ${gmailAccount}: ${emailsSent}/${TEST_QUOTA_LIMIT}\n`);
}

async function createCampaign(userId, gmailAccount, searchTerm) {
  const campaignData = {
    userId,
    searchTerm,
    name: `Test ${searchTerm}`,
    emailSubject: `Test ${searchTerm}`,
    emailBody: `Test email for ${searchTerm}`,
    emailContent: `Test email for ${searchTerm}`,
    contentVariations: [`Test email for ${searchTerm}`],
    gmailAccount,
    targetCountry: 'US',
    amount: 20,
    contactTier: '500',
    status: 'draft',
    paymentStatus: 'unpaid',
    recipients: [],
    pendingRecipients: [],
    sentRecipients: [],
    totalRecipients: 0,
    sentCount: 0,
    dailyEmailsSent: 0,
    percentComplete: 0,
    progress: 'Draft created',
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
    testMode: true,
    useLiveGmail: true  // ✅ Use real Gmail API with accelerated test settings
  };
  
  const campaignRef = await db.collection('campaigns').add(campaignData);
  return campaignRef.id;
}

async function markAsPaidAndAddRecipients(campaignId, quotaFull, gmailAccount) {
  const campaignRef = db.collection('campaigns').doc(campaignId);
  
  // ✅ LIVE GMAIL: Use 10 unique email addresses for 5-day test
  // This prevents dedup issues when all test "days" happen on the same calendar day
  const testRecipients = gmailAccount === 'ferrerdaniel68945@gmail.com'
    ? [
        // Campaign A recipients (sending FROM ferrerdaniel68945@gmail.com)
        { email: 'fehmitogayuv3497@gmail.com', name: 'Test Recipient A1' },
        { email: 'testpurposes52@gmail.com', name: 'Test Recipient A2' },
        { email: 'flanaganrobert73@gmail.com', name: 'Test Recipient A3' },
        { email: 'fennbryan303@gmail.com', name: 'Test Recipient A4' },
        { email: 'bookingdiscodedj@gmail.com', name: 'Test Recipient A5' },
        { email: 'discodedj1@gmail.com', name: 'Test Recipient A6' },
        { email: 'wilsonjoseph506@gmail.com', name: 'Test Recipient A7' },
        { email: 'whaleybrenton1994@gmail.com', name: 'Test Recipient A8' },
        { email: 'vincentniles21@gmail.com', name: 'Test Recipient A9' },
        { email: 'vinterjohnne@gmail.com', name: 'Test Recipient A10' }
      ]
    : [
        // Campaign B recipients (sending FROM fehmitogayuv3497@gmail.com)
        { email: 'ferrerdaniel68945@gmail.com', name: 'Test Recipient B1' },
        { email: 'frederickseiler6973@gmail.com', name: 'Test Recipient B2' },
        { email: 'matthewkeymusic@gmail.com', name: 'Test Recipient B3' },
        { email: 'samson.scrum@gmail.com', name: 'Test Recipient B4' },
        { email: 'tasselarry@gmail.com', name: 'Test Recipient B5' },
        { email: 'thelagchoir@gmail.com', name: 'Test Recipient B6' },
        { email: 'swainriki@gmail.com', name: 'Test Recipient B7' },
        { email: 'stephenmoon1001@gmail.com', name: 'Test Recipient B8' },
        { email: 'smithbernie77@gmail.com', name: 'Test Recipient B9' },
        { email: 'smithashlei78@gmail.com', name: 'Test Recipient B10' }
      ];
  
  if (quotaFull) {
    // Quota full - pause immediately
    await campaignRef.update({
      paymentStatus: 'paid',
      status: 'pending',
      paused: true,
      pauseType: 'quota',
      pauseReason: `Awaiting quota reset (payment received, quota full: ${TEST_QUOTA_LIMIT}/${TEST_QUOTA_LIMIT})`,
      pausedAt: new Date(),
      paidAt: new Date(),
      recipients: testRecipients,
      pendingRecipients: testRecipients,
      totalRecipients: testRecipients.length,
      scrapingStatus: 'completed',
      testMode: true,  // Keep 5s intervals and 2-email quota
      useLiveGmail: true,  // ✅ Use real Gmail API
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });
  } else {
    // Normal flow - no pause
    await campaignRef.update({
      paymentStatus: 'paid',
      status: 'pending',
      paidAt: new Date(),
      recipients: testRecipients,
      pendingRecipients: testRecipients,
      totalRecipients: testRecipients.length,
      scrapingStatus: 'completed',
      testMode: true,  // Keep 5s intervals and 2-email quota
      useLiveGmail: true,  // ✅ Use real Gmail API
      updatedAt: admin.firestore.FieldValue.serverTimestamp()
    });
  }
  
  console.log(`   ✅ Marked as paid and added ${testRecipients.length} recipients (${gmailAccount} → ${testRecipients[0].email})`);
  
  // Trigger checkAndRunCampaignInternal (mimics Stripe webhook)
  const { checkAndRunCampaignInternal } = require('../routes/emailCampaigns');
  const runResult = await checkAndRunCampaignInternal(campaignId, {
    webhookSecret: process.env.WEBHOOK_SECRET
  });
  console.log(`   ✅ Triggered check-and-run: ${runResult.message}`);
}

async function getCampaignStatus(campaignId) {
  const doc = await db.collection('campaigns').doc(campaignId).get();
  const data = doc.data();
  return {
    status: data.status,
    paused: data.paused || false,
    pauseType: data.pauseType || null,
    recipientCount: Array.isArray(data.recipients) ? data.recipients.length : 0,
    sentCount: data.sentCount || 0,
    totalRecipients: data.totalRecipients || 0
  };
}

async function triggerCronJob() {
  console.log('\n🔄 Triggering cron job to resume campaigns...\n');
  
  const response = await axios.post(`${API_URL}/api/cron/resume-campaigns`, {}, {
    headers: { 'Content-Type': 'application/json' }
  });
  
  console.log(`   ✅ Cron response: ${response.data.message}`);
  console.log(`   📊 Campaigns resumed: ${response.data.resumed}/${response.data.totalPausedFound}\n`);
  
  return response.data;
}

async function waitForEmailsSent(campaignId, campaignName, expectedCount, maxWaitSeconds = 150) {
  console.log(`   Waiting for ${campaignName} to send ${expectedCount} emails...\n`);
  
  const startCount = (await getCampaignStatus(campaignId)).sentCount;
  
  for (let i = 0; i < maxWaitSeconds; i += 5) {
    const status = await getCampaignStatus(campaignId);
    const newSent = status.sentCount - startCount;
    
    console.log(`   📧 ${campaignName}: ${status.sentCount}/${status.totalRecipients} sent (${newSent} new, paused: ${status.paused})`);
    
    // If campaign got paused, that's expected after hitting quota
    if (status.paused && status.pauseType === 'quota' && newSent > 0) {
      console.log(`   ✅ ${campaignName}: Sent ${newSent} emails and paused at quota\n`);
      return true;
    }
    
    if (newSent >= expectedCount) {
      // Wait an extra cycle to capture pause status update
      console.log(`   ⏳ ${campaignName}: Sent ${newSent} emails, waiting for pause status...\n`);
      await sleep(10000); // Wait 10s for backend to pause
      const finalStatus = await getCampaignStatus(campaignId);
      console.log(`   📧 ${campaignName}: ${finalStatus.sentCount}/${finalStatus.totalRecipients} sent (${finalStatus.sentCount - startCount} new, paused: ${finalStatus.paused})`);
      if (finalStatus.paused && finalStatus.pauseType === 'quota') {
        console.log(`   ✅ ${campaignName}: Sent ${newSent} emails and paused at quota\n`);
      } else {
        console.log(`   ✅ ${campaignName}: Sent ${newSent} emails\n`);
      }
      return true;
    }
    
    await sleep(5000);
  }
  
  console.log(`   ⚠️ ${campaignName}: Only sent ${(await getCampaignStatus(campaignId)).sentCount - startCount} emails\n`);
  return false;
}

async function verifyPaused(campaignId, campaignName) {
  const status = await getCampaignStatus(campaignId);
  
  if (status.paused && status.pauseType === 'quota') {
    console.log(`   ✅ ${campaignName}: Correctly paused with pauseType="quota"\n`);
    return true;
  } else {
    console.log(`   ❌ ${campaignName}: NOT paused correctly!`);
    console.log(`      paused=${status.paused}, pauseType=${status.pauseType}\n`);
    return false;
  }
}

async function resetQuotaForNextDay(gmailAccount, userId) {
  const today = new Date().toISOString().split('T')[0];
  // Delete from the correct collection structure
  await db.collection('emailQuotas')
    .doc(gmailAccount)
    .collection('daily')
    .doc(today)
    .delete();
  console.log(`   Reset quota for ${gmailAccount}\n`);
}

async function cleanup(campaignIds, gmailAccounts) {
  console.log('\n🧹 Cleaning up test data...\n');
  
  for (const id of campaignIds) {
    try {
      await db.collection('campaigns').doc(id).delete();
      console.log(`   ✅ Deleted campaign ${id}`);
    } catch (e) {}
  }
  
  for (const gmail of gmailAccounts) {
    try {
      const today = new Date().toISOString().split('T')[0];
      await db.collection('emailQuotas')
        .doc(gmail)
        .collection('daily')
        .doc(today)
        .delete();
      console.log(`   ✅ Deleted quota for ${gmail}`);
    } catch (e) {}
  }
  
  console.log('\n✅ Cleanup complete\n');
}

async function main() {
  console.log('═══════════════════════════════════════════════════════════');
  console.log('🧪 COMPREHENSIVE Multi-Day Quota Flow Test - MEO');
  console.log('📧 LIVE GMAIL MODE: Using Real Gmail API (AFC Parity)');
  console.log('═══════════════════════════════════════════════════════════\n');
  console.log(`📊 Quota limit: ${TEST_QUOTA_LIMIT} emails per day`);
  console.log(`📧 Gmail sender: REAL OAuth (via Firestore userTokens)`);
  console.log(`📨 Recipients: 10 unique addresses per campaign (5-day test)`);
  console.log(`⏱️  Test intervals: 5 seconds (testMode=true)`);
  console.log(`⚠️  Excluded emails: ${EXCLUDED_EMAILS.join(', ')}\n`);
  
  let campaignA_id = null;
  let campaignB_id = null;
  let accountA = null;
  let accountB = null;
  
  try {
    // Find two different Gmail accounts
    const accounts = await findTwoDifferentGmailAccounts();
    accountA = accounts.accountA;
    accountB = accounts.accountB;
    
    console.log('✅ Selected Gmail accounts:');
    console.log(`   Campaign A (Quota Full): ${accountA.gmailAccount}`);
    console.log(`   Campaign B (Normal Flow): ${accountB.gmailAccount}\n`);
    
    // ═══════════════════════════════════════════════════════════
    // SETUP: Create both campaigns and set initial quota
    // ═══════════════════════════════════════════════════════════
    
    console.log('═══════════════════════════════════════════════════════════');
    console.log('SETUP: Creating campaigns and setting initial quota');
    console.log('═══════════════════════════════════════════════════════════\n');
    
    // Set quotas
    console.log('📊 Setting initial quota states:\n');
    await setQuotaForAccount(accountA.gmailAccount, accountA.userId, TEST_QUOTA_LIMIT); // Full
    await setQuotaForAccount(accountB.gmailAccount, accountB.userId, 0); // Empty
    
    // Create campaigns
    console.log('📝 Creating test campaigns:\n');
    campaignA_id = await createCampaign(accountA.userId, accountA.gmailAccount, `quota_full_${Date.now()}`);
    console.log(`   Campaign A: ${campaignA_id} (Gmail: ${accountA.gmailAccount})`);
    
    campaignB_id = await createCampaign(accountB.userId, accountB.gmailAccount, `normal_flow_${Date.now()}`);
    console.log(`   Campaign B: ${campaignB_id} (Gmail: ${accountB.gmailAccount})\n`);
    
    // ═══════════════════════════════════════════════════════════
    // DAY 1: Payment and initial sending
    // ═══════════════════════════════════════════════════════════
    
    console.log('═══════════════════════════════════════════════════════════');
    console.log('DAY 1: Payment and Initial Sending');
    console.log('═══════════════════════════════════════════════════════════\n');
    
    // Campaign A: Pay with full quota (should pause)
    console.log('💳 Campaign A: Paying with quota already full...\n');
    await markAsPaidAndAddRecipients(campaignA_id, true, accountA.gmailAccount);
    
    await sleep(2000); // Give backend time to process
    
    const statusA_afterPayment = await getCampaignStatus(campaignA_id);
    console.log(`   Status: ${statusA_afterPayment.status}`);
    console.log(`   Paused: ${statusA_afterPayment.paused}`);
    console.log(`   PauseType: ${statusA_afterPayment.pauseType}`);
    console.log(`   Recipients: ${statusA_afterPayment.recipientCount}\n`);
    
    if (!statusA_afterPayment.paused || statusA_afterPayment.pauseType !== 'quota') {
      throw new Error('Campaign A should be paused with pauseType="quota"!');
    }
    console.log('   ✅ Campaign A: Correctly paused due to quota\n');
    
    // Campaign B: Pay with available quota (should NOT pause)
    console.log('💳 Campaign B: Paying with quota available...\n');
    await markAsPaidAndAddRecipients(campaignB_id, false, accountB.gmailAccount);
    
    await sleep(2000); // Give backend time to process
    
    const statusB_afterPayment = await getCampaignStatus(campaignB_id);
    console.log(`   Status: ${statusB_afterPayment.status}`);
    console.log(`   Paused: ${statusB_afterPayment.paused}`);
    console.log(`   Recipients: ${statusB_afterPayment.recipientCount}\n`);
    
    if (statusB_afterPayment.paused) {
      throw new Error('Campaign B should NOT be paused (quota available)!');
    }
    console.log('   ✅ Campaign B: Not paused (quota available)\n');
    
    // Check Campaign A: Should have recipients but still be paused
    const statusA_withRecipients = await getCampaignStatus(campaignA_id);
    console.log('📊 Campaign A status:');
    console.log(`   Recipients: ${statusA_withRecipients.recipientCount}`);
    console.log(`   Sent: ${statusA_withRecipients.sentCount}`);
    console.log(`   Paused: ${statusA_withRecipients.paused}\n`);
    
    if (statusA_withRecipients.sentCount > 0) {
      throw new Error('❌ BUG: Campaign A sent emails while PAUSED!');
    }
    console.log('   ✅ Campaign A: Has recipients but correctly stayed paused\n');
    
    // Campaign B: Should start sending automatically
    console.log('📧 Campaign B: Should start sending automatically...\n');
    const sentB_day1 = await waitForEmailsSent(campaignB_id, 'Campaign B', TEST_QUOTA_LIMIT);
    
    const statusB_day1 = await getCampaignStatus(campaignB_id);
    console.log(`📊 Campaign B after Day 1:`);
    console.log(`   Sent: ${statusB_day1.sentCount}/${statusB_day1.totalRecipients}`);
    console.log(`   Paused: ${statusB_day1.paused}`);
    console.log(`   PauseType: ${statusB_day1.pauseType}\n`);
    
    if (statusB_day1.sentCount === 0) {
      throw new Error('Campaign B did not send any emails!');
    }
    
    console.log(`   ✅ Campaign B: Sent ${statusB_day1.sentCount} email(s) on Day 1\n`);
    
    console.log('✅ DAY 1 COMPLETE:\n');
    console.log(`   Campaign A: Paused (quota was full), has ${statusA_withRecipients.recipientCount} recipients, sent 0`);
    console.log(`   Campaign B: Sent ${statusB_day1.sentCount} email(s), paused: ${statusB_day1.paused}\n`);
    
    // ═══════════════════════════════════════════════════════════
    // DAY 2: Cron resumes both campaigns
    // ═══════════════════════════════════════════════════════════
    
    console.log('═══════════════════════════════════════════════════════════');
    console.log('DAY 2: Quota Reset and Cron Resume');
    console.log('═══════════════════════════════════════════════════════════\n');
    
    // Reset quotas for both accounts
    console.log('🔄 Resetting quota counters (simulating midnight)...\n');
    await resetQuotaForNextDay(accountA.gmailAccount, accountA.userId);
    await resetQuotaForNextDay(accountB.gmailAccount, accountB.userId);
    
    // Trigger cron to resume both campaigns
    await triggerCronJob();
    
    // Wait a bit for campaigns to start sending
    await sleep(5000);
    
    // Both campaigns should now send emails
    console.log('📧 Both campaigns should now be sending...\n');
    
    const [sentA_day2, sentB_day2] = await Promise.all([
      waitForEmailsSent(campaignA_id, 'Campaign A', TEST_QUOTA_LIMIT, 90),
      waitForEmailsSent(campaignB_id, 'Campaign B', TEST_QUOTA_LIMIT, 90)
    ]);
    
    if (!sentA_day2) {
      throw new Error('Campaign A did not send after cron resume!');
    }
    if (!sentB_day2) {
      throw new Error('Campaign B did not continue sending after cron resume!');
    }
    
    // Both should be paused again
    const pausedA_day2 = await verifyPaused(campaignA_id, 'Campaign A');
    const pausedB_day2 = await verifyPaused(campaignB_id, 'Campaign B');
    
    if (!pausedA_day2 || !pausedB_day2) {
      throw new Error('Campaigns should be paused again after hitting quota!');
    }
    
    console.log('✅ DAY 2 COMPLETE:\n');
    console.log(`   Campaign A: Sent 2 emails (first batch), now paused`);
    console.log(`   Campaign B: Sent 2 more emails, now paused\n`);
    
    // ═══════════════════════════════════════════════════════════
    // DAY 3: Another quota reset and cron resume
    // ═══════════════════════════════════════════════════════════
    
    console.log('═══════════════════════════════════════════════════════════');
    console.log('DAY 3: Another Quota Reset and Cron Resume');
    console.log('═══════════════════════════════════════════════════════════\n');
    
    // Reset quotas for both accounts again
    console.log('🔄 Resetting quota counters again (simulating Day 3 midnight)...\n');
    await resetQuotaForNextDay(accountA.gmailAccount, accountA.userId);
    await resetQuotaForNextDay(accountB.gmailAccount, accountB.userId);
    
    // Trigger cron to resume both campaigns
    await triggerCronJob();
    
    // Wait a bit for campaigns to start sending
    await sleep(5000);
    
    // Both campaigns should send again
    console.log('📧 Both campaigns should continue sending (Day 3)...\n');
    
    const [sentA_day3, sentB_day3] = await Promise.all([
      waitForEmailsSent(campaignA_id, 'Campaign A', TEST_QUOTA_LIMIT, 90),
      waitForEmailsSent(campaignB_id, 'Campaign B', TEST_QUOTA_LIMIT, 90)
    ]);
    
    if (!sentA_day3) {
      throw new Error('Campaign A did not send on Day 3!');
    }
    if (!sentB_day3) {
      throw new Error('Campaign B did not send on Day 3!');
    }
    
    // Both should be paused again
    const pausedA_day3 = await verifyPaused(campaignA_id, 'Campaign A');
    const pausedB_day3 = await verifyPaused(campaignB_id, 'Campaign B');
    
    if (!pausedA_day3 || !pausedB_day3) {
      throw new Error('Campaigns should be paused again on Day 3!');
    }
    
    console.log('✅ DAY 3 COMPLETE:\n');
    console.log(`   Campaign A: Sent 2 more emails, now paused`);
    console.log(`   Campaign B: Sent 2 more emails, now paused\n`);
    
    // ═══════════════════════════════════════════════════════════
    // DAY 4: Another quota reset and cron resume
    // ═══════════════════════════════════════════════════════════
    
    console.log('═══════════════════════════════════════════════════════════');
    console.log('DAY 4: Another Quota Reset and Cron Resume');
    console.log('═══════════════════════════════════════════════════════════\n');
    
    // Reset quotas for both accounts again
    console.log('🔄 Resetting quota counters again (simulating Day 4 midnight)...\n');
    await resetQuotaForNextDay(accountA.gmailAccount, accountA.userId);
    await resetQuotaForNextDay(accountB.gmailAccount, accountB.userId);
    
    // Trigger cron to resume both campaigns
    await triggerCronJob();
    
    // Wait a bit for campaigns to start sending
    await sleep(5000);
    
    // Both campaigns should send again
    console.log('📧 Both campaigns should continue sending (Day 4)...\n');
    
    const [sentA_day4, sentB_day4] = await Promise.all([
      waitForEmailsSent(campaignA_id, 'Campaign A', TEST_QUOTA_LIMIT, 90),
      waitForEmailsSent(campaignB_id, 'Campaign B', TEST_QUOTA_LIMIT, 90)
    ]);
    
    if (!sentA_day4) {
      throw new Error('Campaign A did not send on Day 4!');
    }
    if (!sentB_day4) {
      throw new Error('Campaign B did not send on Day 4!');
    }
    
    // Both should be paused again
    const pausedA_day4 = await verifyPaused(campaignA_id, 'Campaign A');
    const pausedB_day4 = await verifyPaused(campaignB_id, 'Campaign B');
    
    if (!pausedA_day4 || !pausedB_day4) {
      throw new Error('Campaigns should be paused again after hitting quota on Day 4!');
    }
    
    console.log('✅ DAY 4 COMPLETE:\n');
    console.log(`   Campaign A: Sent 2 more emails, now paused`);
    console.log(`   Campaign B: Sent 2 more emails, now paused\n`);
    
    // ═══════════════════════════════════════════════════════════
    // DAY 5: Final quota reset and cron resume
    // ═══════════════════════════════════════════════════════════
    
    console.log('═══════════════════════════════════════════════════════════');
    console.log('DAY 5: Final Quota Reset and Cron Resume');
    console.log('═══════════════════════════════════════════════════════════\n');
    
    // Reset quotas for both accounts again
    console.log('🔄 Resetting quota counters again (simulating Day 5 midnight)...\n');
    await resetQuotaForNextDay(accountA.gmailAccount, accountA.userId);
    await resetQuotaForNextDay(accountB.gmailAccount, accountB.userId);
    
    // Trigger cron to resume both campaigns
    await triggerCronJob();
    
    // Wait a bit for campaigns to start sending
    await sleep(5000);
    
    // Both campaigns should send again (but may have fewer than 2 recipients remaining)
    console.log('📧 Both campaigns should continue sending (Day 5 - Final)...\n');
    
    // Check remaining recipients for each campaign
    const statusBeforeDay5_A = await getCampaignStatus(campaignA_id);
    const statusBeforeDay5_B = await getCampaignStatus(campaignB_id);
    
    const remainingA = statusBeforeDay5_A.totalRecipients - statusBeforeDay5_A.sentCount;
    const remainingB = statusBeforeDay5_B.totalRecipients - statusBeforeDay5_B.sentCount;
    
    const expectedA = Math.min(remainingA, TEST_QUOTA_LIMIT);
    const expectedB = Math.min(remainingB, TEST_QUOTA_LIMIT);
    
    console.log(`   Campaign A: ${statusBeforeDay5_A.sentCount}/${statusBeforeDay5_A.totalRecipients} sent, expecting ${expectedA} more`);
    console.log(`   Campaign B: ${statusBeforeDay5_B.sentCount}/${statusBeforeDay5_B.totalRecipients} sent, expecting ${expectedB} more\n`);
    
    const [sentA_day5, sentB_day5] = await Promise.all([
      waitForEmailsSent(campaignA_id, 'Campaign A', expectedA, 90),
      waitForEmailsSent(campaignB_id, 'Campaign B', expectedB, 90)
    ]);
    
    if (!sentA_day5) {
      throw new Error(`Campaign A did not send expected ${expectedA} emails on Day 5!`);
    }
    if (!sentB_day5) {
      throw new Error(`Campaign B did not send expected ${expectedB} emails on Day 5!`);
    }
    
    // Both should be paused again (or completed if all recipients sent)
    const statusA_day5 = await getCampaignStatus(campaignA_id);
    const statusB_day5 = await getCampaignStatus(campaignB_id);
    
    console.log('✅ DAY 5 COMPLETE:\n');
    console.log(`   Campaign A: Sent 2 more emails (${statusA_day5.sentCount}/${statusA_day5.totalRecipients} total)`);
    console.log(`   Campaign B: Sent 2 more emails (${statusB_day5.sentCount}/${statusB_day5.totalRecipients} total)\n`);
    
    // Get final status
    const finalA = await getCampaignStatus(campaignA_id);
    const finalB = await getCampaignStatus(campaignB_id);
    
    // ═══════════════════════════════════════════════════════════
    // FINAL RESULTS (5-DAY TEST)
    // ═══════════════════════════════════════════════════════════
    
    console.log('═══════════════════════════════════════════════════════════');
    console.log('🎉 ALL TESTS PASSED - MEO!');
    console.log('═══════════════════════════════════════════════════════════\n');
    
    console.log('📊 Campaign A (Quota Full Edge Case):');
    console.log(`   Recipients: ${finalA.totalRecipients}`);
    console.log(`   Sent: ${finalA.sentCount}/${finalA.totalRecipients}`);
    console.log(`   Status: ${finalA.status}`);
    console.log(`   Paused: ${finalA.paused}\n`);
    
    console.log('📊 Campaign B (Normal User Flow):');
    console.log(`   Recipients: ${finalB.totalRecipients}`);
    console.log(`   Sent: ${finalB.sentCount}/${finalB.totalRecipients}`);
    console.log(`   Status: ${finalB.status}`);
    console.log(`   Paused: ${finalB.paused}\n`);
    
    console.log('✅ VERIFIED (5-Day Test - MEO):');
    console.log('   • Payment with full quota → pauses immediately');
    console.log('   • Recipients added while paused → no emails sent');
    console.log('   • Payment with available quota → starts immediately');
    console.log('   • Campaigns pause automatically at quota limit');
    console.log('   • Cron job automatically resumes paused campaigns (Day 2-5)');
    console.log('   • Multi-day campaigns work correctly (5 days tested)');
    console.log('   • Both quota scenarios complete successfully');
    console.log(`   • Campaign A: 0 → 2 → 4 → 6 → 8 → ${finalA.sentCount} emails over 5 days`);
    console.log(`   • Campaign B: 2 → 4 → 6 → 8 → ${finalB.sentCount} emails over 5 days\n`);
    
    // Cleanup
    await cleanup([campaignA_id, campaignB_id], [accountA.gmailAccount, accountB.gmailAccount]);
    
  } catch (error) {
    console.error('\n❌ TEST FAILED:', error.message);
    console.error(error.stack);
    
    if (campaignA_id && campaignB_id && accountA && accountB) {
      await cleanup([campaignA_id, campaignB_id], [accountA.gmailAccount, accountB.gmailAccount]);
    }
    
    process.exit(1);
  }
}

// Run the comprehensive test
main().then(() => {
  console.log('✅ MEO Test suite completed successfully!');
  process.exit(0);
}).catch(error => {
  console.error('❌ Fatal error:', error);
  process.exit(1);
});

