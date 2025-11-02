#!/usr/bin/env node
/**
 * BACKFILL CAMPAIGN AGGREGATES — MEO
 * 
 * Purpose: Populate missing aggregate fields for old campaigns
 * to eliminate sendLog queries on Analytics page.
 * 
 * This script:
 * 1. Finds campaigns missing sentCount, firstSent, or lastSent
 * 2. Queries their sendLog subcollection once
 * 3. Writes aggregates to campaign document
 * 4. After running, Analytics page will have ZERO (or minimal) sendLog queries
 * 
 * Run with: node backend/scripts/backfill-campaign-aggregates.js
 */

const admin = require('firebase-admin');
const serviceAccount = require('../config/serviceAccountKey.json');

// Initialize Firebase Admin
if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id
  });
}

const db = admin.firestore();

// Configuration
const DRY_RUN = process.env.DRY_RUN !== 'false'; // Default to dry run for safety
const BATCH_SIZE = 500; // Firestore batch limit

async function main() {
  console.log('\n═══════════════════════════════════════════════════════════');
  console.log('🔄 CAMPAIGN AGGREGATES BACKFILL SCRIPT — MEO');
  console.log('═══════════════════════════════════════════════════════════\n');
  
  if (DRY_RUN) {
    console.log('⚠️  DRY RUN MODE: No changes will be written to Firestore');
    console.log('   Set DRY_RUN=false to actually write changes\n');
  } else {
    console.log('🚨 LIVE MODE: Changes will be written to Firestore\n');
  }

  try {
    // Step 1: Query ALL campaigns
    console.log('📊 Step 1: Fetching all campaigns...\n');
    const campaignsSnapshot = await db.collection('campaigns').get();
    console.log(`✅ Found ${campaignsSnapshot.size} total campaigns\n`);

    // Step 2: Identify campaigns needing backfill
    console.log('📊 Step 2: Identifying campaigns needing backfill...\n');
    const campaignsNeedingBackfill = [];
    
    campaignsSnapshot.docs.forEach(doc => {
      const data = doc.data();
      
      // Check if campaign is missing aggregates
      const missingSentCount = typeof data.sentCount !== 'number';
      const missingTimestamps = !(data.firstSent || data.startedAt) || !(data.lastSent || data.lastSentAt || data.sentAt);
      const missingTotalRecipients = !data.totalRecipients && data.recipients && data.recipients.length > 0;
      
      if (missingSentCount || missingTimestamps || missingTotalRecipients) {
        campaignsNeedingBackfill.push({
          id: doc.id,
          data: data,
          reasons: {
            missingSentCount,
            missingTimestamps,
            missingTotalRecipients
          }
        });
      }
    });

    console.log(`✅ Found ${campaignsNeedingBackfill.length} campaigns needing backfill`);
    console.log(`✅ ${campaignsSnapshot.size - campaignsNeedingBackfill.length} campaigns already have aggregates\n`);

    if (campaignsNeedingBackfill.length === 0) {
      console.log('🎉 All campaigns already have aggregates! No backfill needed.\n');
      return;
    }

    // Step 3: Process each campaign needing backfill
    console.log('📊 Step 3: Processing campaigns needing backfill...\n');
    
    let updated = 0;
    let skipped = 0;
    let errors = 0;
    
    for (const campaign of campaignsNeedingBackfill) {
      try {
        console.log(`\n📝 Processing campaign ${campaign.id}:`);
        console.log(`   Reasons: ${JSON.stringify(campaign.reasons)}`);
        
        // Query sendLog for this campaign
        const sendLogSnapshot = await db.collection('campaigns')
          .doc(campaign.id)
          .collection('sendLog')
          .where('status', '==', 'sent')
          .orderBy('sentAt', 'asc')
          .get();
        
        console.log(`   SendLog entries: ${sendLogSnapshot.size}`);
        
        if (sendLogSnapshot.size === 0) {
          // No emails sent yet - set aggregates to 0/null
          const updates = {};
          
          if (campaign.reasons.missingSentCount) {
            updates.sentCount = 0;
          }
          
          if (campaign.reasons.missingTotalRecipients && campaign.data.recipients) {
            updates.totalRecipients = campaign.data.recipients.length;
          }
          
          if (Object.keys(updates).length > 0) {
            if (DRY_RUN) {
              console.log(`   [DRY RUN] Would update with:`, updates);
            } else {
              await db.collection('campaigns').doc(campaign.id).update(updates);
              console.log(`   ✅ Updated with:`, updates);
            }
            updated++;
          } else {
            console.log(`   ⏭️  No updates needed (no sendLog, no recipients)`);
            skipped++;
          }
        } else {
          // Has sendLog entries - calculate aggregates
          const firstDoc = sendLogSnapshot.docs[0];
          const lastDoc = sendLogSnapshot.docs[sendLogSnapshot.size - 1];
          
          const updates = {};
          
          if (campaign.reasons.missingSentCount) {
            updates.sentCount = sendLogSnapshot.size;
          }
          
          if (campaign.reasons.missingTimestamps) {
            const firstSentAt = firstDoc.data().sentAt;
            const lastSentAt = lastDoc.data().sentAt;
            
            if (firstSentAt) {
              updates.firstSent = firstSentAt;
            }
            if (lastSentAt) {
              updates.lastSent = lastSentAt;
            }
          }
          
          if (campaign.reasons.missingTotalRecipients && campaign.data.recipients) {
            updates.totalRecipients = campaign.data.recipients.length;
          }
          
          // Add metadata
          updates.lastAggregated = admin.firestore.FieldValue.serverTimestamp();
          updates.aggregatesBackfilled = true;
          
          console.log(`   Updates to apply:`, {
            sentCount: updates.sentCount,
            hasFirstSent: !!updates.firstSent,
            hasLastSent: !!updates.lastSent,
            totalRecipients: updates.totalRecipients
          });
          
          if (DRY_RUN) {
            console.log(`   [DRY RUN] Would update campaign ${campaign.id}`);
          } else {
            await db.collection('campaigns').doc(campaign.id).update(updates);
            console.log(`   ✅ Campaign ${campaign.id} updated`);
          }
          updated++;
        }
      } catch (error) {
        console.error(`   ❌ Error processing campaign ${campaign.id}:`, error.message);
        errors++;
      }
    }

    // Step 4: Summary
    console.log('\n═══════════════════════════════════════════════════════════');
    console.log('📊 BACKFILL SUMMARY');
    console.log('═══════════════════════════════════════════════════════════\n');
    console.log(`Total campaigns: ${campaignsSnapshot.size}`);
    console.log(`Already had aggregates: ${campaignsSnapshot.size - campaignsNeedingBackfill.length}`);
    console.log(`Needed backfill: ${campaignsNeedingBackfill.length}`);
    console.log(`  ✅ Updated: ${updated}`);
    console.log(`  ⏭️  Skipped: ${skipped}`);
    console.log(`  ❌ Errors: ${errors}\n`);

    if (DRY_RUN) {
      console.log('⚠️  This was a DRY RUN - no changes were written');
      console.log('   Run with DRY_RUN=false to apply changes:\n');
      console.log('   DRY_RUN=false node backend/scripts/backfill-campaign-aggregates.js\n');
    } else {
      console.log('✅ Backfill complete!\n');
      console.log('📊 Next steps:');
      console.log('   1. Check Heroku logs for Analytics page');
      console.log('   2. Should see: "0/X campaigns need sendLog fallback"');
      console.log('   3. Analytics page load time should be < 500ms\n');
    }

  } catch (error) {
    console.error('\n❌ Fatal error:', error);
    console.error(error.stack);
    process.exit(1);
  }
}

// Run the backfill
main().then(() => {
  console.log('✅ Script completed successfully');
  process.exit(0);
}).catch(error => {
  console.error('❌ Script failed:', error);
  process.exit(1);
});

