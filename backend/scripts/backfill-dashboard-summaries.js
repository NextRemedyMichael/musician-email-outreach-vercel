/**
 * DASHBOARD SUMMARY BACKFILL SCRIPT
 * 
 * Populates dashboard summary documents for existing users
 * 
 * Summary Structure:
 * - dashboardSummaries/{userId} → Overall totals
 * - dailySummaries/{userId}_{date} → Daily breakdowns for graphs
 * 
 * This script:
 * 1. Finds all users with campaigns
 * 2. Calculates total campaigns and emails sent
 * 3. Creates daily summaries for graph data
 * 4. Writes summary documents to Firestore
 * 
 * Run with: node backend/scripts/backfill-dashboard-summaries.js
 * 
 * Dry run (default): DRY_RUN=true node backend/scripts/backfill-dashboard-summaries.js
 * Live mode: DRY_RUN=false node backend/scripts/backfill-dashboard-summaries.js
 */

const admin = require('firebase-admin');
const serviceAccount = require('../config/serviceAccountKey.json');

if (!admin.apps.length) {
  admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    projectId: serviceAccount.project_id
  });
}

const db = admin.firestore();

const DRY_RUN = process.env.DRY_RUN !== 'false'; // Default to true

async function backfillDashboardSummaries() {
  console.log('\n═══════════════════════════════════════════════════════════');
  console.log('🔄 DASHBOARD SUMMARY BACKFILL SCRIPT');
  console.log('═══════════════════════════════════════════════════════════\n');

  if (DRY_RUN) {
    console.log('⚠️  DRY RUN MODE: No changes will be written to Firestore');
    console.log('   Set DRY_RUN=false to actually write changes\n');
  } else {
    console.log('🚨 LIVE MODE: Changes will be written to Firestore\n');
  }

  console.log('📊 Step 1: Fetching all campaigns...');
  const campaignsSnapshot = await db.collection('campaigns').get();
  console.log(`\n✅ Found ${campaignsSnapshot.size} total campaigns\n`);

  // Group campaigns by userId
  const campaignsByUser = {};
  campaignsSnapshot.forEach(doc => {
    const data = doc.data();
    const userId = data.userId;
    
    if (!userId) {
      console.warn(`⚠️  Campaign ${doc.id} has no userId - skipping`);
      return;
    }
    
    if (!campaignsByUser[userId]) {
      campaignsByUser[userId] = [];
    }
    
    campaignsByUser[userId].push({
      id: doc.id,
      data: data
    });
  });

  const userCount = Object.keys(campaignsByUser).length;
  console.log(`📊 Found ${userCount} users with campaigns\n`);

  console.log('📊 Step 2: Calculating summaries for each user...\n');
  
  let processedUsers = 0;
  let totalSummariesCreated = 0;
  let totalDailySummariesCreated = 0;
  let errors = 0;

  for (const [userId, campaigns] of Object.entries(campaignsByUser)) {
    try {
      console.log(`\n👤 Processing user ${userId} (${campaigns.length} campaigns)...`);
      
      // Calculate overall totals
      let totalCampaigns = campaigns.length;
      let totalEmailsSent = 0;
      let activeCampaigns = 0;
      let completedCampaigns = 0;
      
      // Daily breakdown
      const dailyStats = {}; // { '2025-11-02': { campaignsCreated: 0, emailsSent: 0, campaignsCompleted: 0 } }
      
      for (const campaign of campaigns) {
        const data = campaign.data;
        
        // Count emails sent
        const sentCount = data.sentCount || data.emailsSent || 0;
        totalEmailsSent += sentCount;
        
        // Count completed campaigns
        if (data.status === 'completed') {
          completedCampaigns++;
        }
        
        // Count active campaigns (running, not paused, or sent in last 24h)
        if (data.status === 'running' || 
            (data.status === 'pending' && data.paymentStatus === 'paid')) {
          const isPaused = data.paused === true;
          if (!isPaused) {
            activeCampaigns++;
          }
        }
        
        // Daily breakdown: campaigns created
        if (data.createdAt) {
          try {
            const createdDate = data.createdAt.toDate ? data.createdAt.toDate() : new Date(data.createdAt);
            if (createdDate instanceof Date && !isNaN(createdDate)) {
              const dateKey = createdDate.toISOString().split('T')[0];
              if (!dailyStats[dateKey]) {
                dailyStats[dateKey] = { campaignsCreated: 0, emailsSent: 0, campaignsCompleted: 0 };
              }
              dailyStats[dateKey].campaignsCreated++;
            }
          } catch (dateError) {
            console.warn(`   ⚠️  Invalid createdAt for campaign ${campaign.id}`);
          }
        }
        
        // Daily breakdown: campaigns completed
        if (data.completedAt && data.status === 'completed') {
          try {
            const completedDate = data.completedAt.toDate ? data.completedAt.toDate() : new Date(data.completedAt);
            if (completedDate instanceof Date && !isNaN(completedDate)) {
              const dateKey = completedDate.toISOString().split('T')[0];
              if (!dailyStats[dateKey]) {
                dailyStats[dateKey] = { campaignsCreated: 0, emailsSent: 0, campaignsCompleted: 0 };
              }
              dailyStats[dateKey].campaignsCompleted++;
            }
          } catch (dateError) {
            console.warn(`   ⚠️  Invalid completedAt for campaign ${campaign.id}`);
          }
        }
        
        // Daily breakdown: emails sent
        // Use lastSentAt or completedAt as a proxy for when emails were sent
        if (sentCount > 0) {
          let dateField = data.lastSentAt || data.lastSent || data.completedAt || data.updatedAt;
          if (dateField) {
            try {
              const sentDate = dateField.toDate ? dateField.toDate() : new Date(dateField);
              if (sentDate instanceof Date && !isNaN(sentDate)) {
                const dateKey = sentDate.toISOString().split('T')[0];
                if (!dailyStats[dateKey]) {
                  dailyStats[dateKey] = { campaignsCreated: 0, emailsSent: 0, campaignsCompleted: 0 };
                }
                dailyStats[dateKey].emailsSent += sentCount;
              }
            } catch (dateError) {
              console.warn(`   ⚠️  Invalid date for campaign ${campaign.id}`);
            }
          }
        }
      }
      
      console.log(`   📊 Overall stats: ${totalCampaigns} campaigns, ${totalEmailsSent} emails sent, ${activeCampaigns} active, ${completedCampaigns} completed`);
      console.log(`   📅 Daily stats: ${Object.keys(dailyStats).length} unique dates`);
      
      // Write dashboard summary
      const dashboardSummaryRef = db.collection('dashboardSummaries').doc(userId);
      const dashboardSummary = {
        totalCampaigns,
        totalEmailsSent,
        activeCampaigns,
        completedCampaigns,
        lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
        backfilledAt: new Date()
      };
      
      if (DRY_RUN) {
        console.log(`   [DRY RUN] Would create dashboard summary:`, dashboardSummary);
      } else {
        await dashboardSummaryRef.set(dashboardSummary);
        console.log(`   ✅ Created dashboard summary`);
        totalSummariesCreated++;
      }
      
      // Write daily summaries
      let dailySummariesWritten = 0;
      for (const [dateKey, stats] of Object.entries(dailyStats)) {
        const dailySummaryRef = db.collection('dailySummaries').doc(`${userId}_${dateKey}`);
        const dailySummary = {
          userId: userId,
          date: dateKey,
          campaignsCreated: stats.campaignsCreated,
          emailsSent: stats.emailsSent,
          campaignsCompleted: stats.campaignsCompleted,
          lastUpdated: admin.firestore.FieldValue.serverTimestamp(),
          backfilledAt: new Date()
        };
        
        if (DRY_RUN) {
          console.log(`   [DRY RUN] Would create daily summary for ${dateKey}:`, dailySummary);
        } else {
          await dailySummaryRef.set(dailySummary);
          dailySummariesWritten++;
        }
      }
      
      if (!DRY_RUN) {
        console.log(`   ✅ Created ${dailySummariesWritten} daily summaries`);
        totalDailySummariesCreated += dailySummariesWritten;
      }
      
      processedUsers++;
    } catch (error) {
      console.error(`   ❌ Error processing user ${userId}:`, error.message);
      errors++;
    }
  }

  console.log('\n═══════════════════════════════════════════════════════════');
  console.log('📊 BACKFILL SUMMARY');
  console.log('═══════════════════════════════════════════════════════════\n');
  console.log(`Total users: ${userCount}`);
  console.log(`  ✅ Processed: ${processedUsers}`);
  console.log(`  ❌ Errors: ${errors}\n`);
  
  if (!DRY_RUN) {
    console.log(`Dashboard summaries created: ${totalSummariesCreated}`);
    console.log(`Daily summaries created: ${totalDailySummariesCreated}\n`);
  }

  if (errors === 0 && !DRY_RUN) {
    console.log('✅ Backfill complete!\n');
    console.log('📊 Next steps:');
    console.log('   1. Deploy the updated backend (with dashboard summary updates)');
    console.log('   2. Check Dashboard page - should load in < 100ms');
    console.log('   3. Verify logs show "source: summary" instead of "source: fallback"\n');
  } else if (DRY_RUN) {
    console.log('ℹ️  Dry run complete. Run with DRY_RUN=false to write changes.\n');
  } else {
    console.error('❌ Backfill completed with errors. Please review logs.\n');
  }
}

backfillDashboardSummaries()
  .then(() => process.exit(0))
  .catch(error => {
    console.error('❌ Fatal error:', error);
    process.exit(1);
  });

