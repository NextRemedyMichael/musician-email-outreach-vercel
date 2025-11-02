const { ApifyClient } = require('apify-client');
const db = require('../db/connect');

/**
 * Apify Service for Google Maps Email Extractor Integration
 */

const getApifyClient = () => {
  if (!process.env.APIFY_TOKEN) throw new Error('APIFY_TOKEN is not set');
  return new ApifyClient({ token: process.env.APIFY_TOKEN });
};

async function startApifyForCampaignGoogleMaps(campaignId, campaignData) {
  try {
    console.log(`🚀 Starting Apify Google Maps scraping for campaign ${campaignId}`);

    const client = getApifyClient();
    const actorId = process.env.APIFY_ACTOR_ID || 'lukaskrivka~google-maps-with-contact-details';
    const MAX_RESULTS = 10;

    const input = {
      searchStringsArray: [campaignData.searchTerm || 'salons'],
      maxCrawledPlacesPerSearch: MAX_RESULTS,
      skipClosedPlaces: true,
      language: 'en',
      countryCode: campaignData.targetCountry?.toLowerCase() || 'gb',
      locationQuery: campaignData.targetCity || '',
      includeContactDetails: true,
      onlyWithEmails: true,
      website: 'withWebsite',
      searchMatching: 'all',
      webhook: process.env.API_BASE_URL
        ? `${process.env.API_BASE_URL}/api/apify-webhook/${campaignId}`
        : undefined,
      placeMinimumStars: ''
    };

    console.log('📦 Final Apify Payload:', JSON.stringify(input, null, 2));

    const run = await client.actor(actorId).call(input);
    console.log(`✅ Apify run started: ${run.id}`);

    await db.collection('campaigns').doc(campaignId).update({
      apifyRunId: run.id,
      apifyDatasetId: run.defaultDatasetId,
      scrapingStatus: 'started',
      scrapingStartedAt: new Date(),
      apifyActorId: actorId,
      apifyInput: input,
      updatedAt: new Date()
    });

    startApifyPolling(campaignId, run.id, run.defaultDatasetId);
  } catch (err) {
    console.error(`❌ Failed to start Apify run for ${campaignId}:`, err);
    await db.collection('campaigns').doc(campaignId).update({
      scrapingStatus: 'error',
      scrapingError: err.message,
      scrapingFailedAt: new Date(),
      updatedAt: new Date()
    });
  }
}

function startApifyPolling(campaignId, runId, datasetId) {
  const client = getApifyClient();
  const maxAttempts = 30;
  let attempts = 0;

  const poll = setInterval(async () => {
    attempts++;
    console.log(`🔍 Polling Apify run ${runId} (attempt ${attempts})`);

    try {
      const run = await client.run(runId).get();
      if (run.status === 'SUCCEEDED') {
        clearInterval(poll);
        console.log(`✅ Apify run ${runId} succeeded`);
        await processGoogleMapsDataset(campaignId, datasetId);
      } else if (['FAILED', 'ABORTED'].includes(run.status)) {
        clearInterval(poll);
        console.error(`❌ Apify run failed: ${run.status}`);
        await db.collection('campaigns').doc(campaignId).update({
          scrapingStatus: 'failed',
          scrapingError: `Apify run ${run.status}`,
          updatedAt: new Date()
        });
      } else if (attempts >= maxAttempts) {
        clearInterval(poll);
        console.error('⏰ Apify run timed out');
        await db.collection('campaigns').doc(campaignId).update({
          scrapingStatus: 'timeout',
          scrapingError: 'Polling timeout after 5 minutes',
          updatedAt: new Date()
        });
      }
    } catch (err) {
      console.error('❌ Polling error:', err);
    }
  }, 10000);
}

async function processGoogleMapsDataset(campaignId, datasetId) {
  try {
    console.log(`🔄 Processing dataset ${datasetId} for campaign ${campaignId}`);
    const client = getApifyClient();
    const campaignRef = db.collection('campaigns').doc(campaignId);
    const campaignDoc = await campaignRef.get();
    if (!campaignDoc.exists) throw new Error('Campaign not found');

    const { items } = await client.dataset(datasetId).listItems();
    console.log(`📊 Fetched ${items.length} items`);

    // Debug: Check first item structure
    if (items.length > 0) {
      console.log('🔍 First item keys:', Object.keys(items[0]));
      console.log('🔍 First item has emails field?', 'emails' in items[0]);
      if (items[0].emails) {
        console.log('🔍 First item emails:', items[0].emails);
      }
    }

    const emailSet = new Set();
    let skippedCount = 0;
    
    items.forEach((item, idx) => {
      if (Array.isArray(item.emails) && item.emails.length > 0) {
        item.emails.forEach(email => {
          if (isValidEmail(email)) emailSet.add(email.toLowerCase().trim());
        });
      } else {
        skippedCount++;
        if (idx < 3) console.log(`⏭️ Skipped item: ${item.name || item.title || 'Unknown'}`);
      }
    });

    const uniqueEmails = Array.from(emailSet);
    console.log(`📧 Extracted ${uniqueEmails.length} emails from ${items.length - skippedCount} items (${skippedCount} skipped)`);

    if (uniqueEmails.length === 0) {
      await campaignRef.update({
        scrapingStatus: 'completed',
        scrapingCompletedAt: new Date(),
        scrapingError: 'No valid emails found in dataset',
        recipients: [],
        pendingRecipients: [],
        totalRecipients: 0,
        updatedAt: new Date()
      });
      console.warn('⚠️ No valid emails found');
      return;
    }

    await campaignRef.update({
      recipients: uniqueEmails,
      pendingRecipients: uniqueEmails,
      totalRecipients: uniqueEmails.length,
      scrapingStatus: 'completed',
      scrapingCompletedAt: new Date(),
      progress: `0/${uniqueEmails.length}`,
      percentComplete: 0,
      updatedAt: new Date()
    });

    console.log(`✅ Stored ${uniqueEmails.length} recipients in Firestore`);
    console.log(`📧 First 5 emails:`, uniqueEmails.slice(0, 5));

    // Trigger Gmail sending
    setImmediate(async () => {
      try {
        console.log(`🚀 Triggering Gmail validation for campaign ${campaignId}`);
        const { checkAndRunCampaignInternal } = require('../routes/emailCampaigns');
        await checkAndRunCampaignInternal(campaignId, {
          source: 'apify',
          webhookSecret: process.env.WEBHOOK_SECRET
        });
        console.log(`✅ Gmail trigger completed for campaign ${campaignId}`);
      } catch (triggerError) {
        console.error(`❌ Gmail trigger failed for campaign ${campaignId}:`, triggerError);
        await campaignRef.update({
          gmailTriggerError: triggerError.message,
          gmailTriggerAttemptedAt: new Date()
        });
      }
    });

  } catch (err) {
    console.error('❌ Dataset processing error:', err);
    await db.collection('campaigns').doc(campaignId).update({
      scrapingStatus: 'error',
      scrapingError: err.message,
      scrapingFailedAt: new Date(),
      updatedAt: new Date()
    });
  }
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

module.exports = {
  startApifyForCampaignGoogleMaps,
  startApifyPolling,
  processGoogleMapsDataset
};
