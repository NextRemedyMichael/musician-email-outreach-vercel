const db = require('../db/connect');
const { processGoogleMapsDataset } = require('../services/apifyService');

/**
 * Apify Webhook Controller
 * 
 * Handles webhook notifications from Apify when actor runs complete.
 * This is an optimization over polling - webhook provides immediate notification.
 * 
 * Route: POST /api/apify-webhook/:campaignId
 * Auth: Webhook secret validation
 */

/**
 * Handle Apify webhook for run completion
 * 
 * @param {object} req - Express request
 * @param {object} res - Express response
 */
async function handleApifyWebhook(req, res) {
  try {
    const { campaignId } = req.params;
    const { webhookSecret } = req.body;
    
    console.log(`🔗 Apify webhook received for campaign ${campaignId}`);
    
    // Validate webhook secret
    if (process.env.WEBHOOK_SECRET && webhookSecret !== process.env.WEBHOOK_SECRET) {
      console.error(`❌ Invalid webhook secret for campaign ${campaignId}`);
      return res.status(401).json({ error: 'Invalid webhook secret' });
    }
    
    // Get campaign to extract datasetId
    const campaignDoc = await db.collection('campaigns').doc(campaignId).get();
    
    if (!campaignDoc.exists) {
      console.error(`❌ Campaign ${campaignId} not found`);
      return res.status(404).json({ error: 'Campaign not found' });
    }
    
    const campaignData = campaignDoc.data();
    const datasetId = campaignData.apifyDatasetId;
    
    if (!datasetId) {
      console.error(`❌ No dataset ID found for campaign ${campaignId}`);
      return res.status(400).json({ error: 'No dataset ID found' });
    }
    
    console.log(`📊 Processing dataset ${datasetId} for campaign ${campaignId} via webhook`);
    
    // Process dataset (non-blocking)
    setImmediate(async () => {
      try {
        await processGoogleMapsDataset(campaignId, datasetId);
        console.log(`✅ Webhook processing completed for campaign ${campaignId}`);
      } catch (processError) {
        console.error(`❌ Webhook processing failed for campaign ${campaignId}:`, processError);
      }
    });
    
    // Return immediately (webhook must respond quickly)
    res.json({
      message: 'Webhook received, processing in background',
      campaignId,
      datasetId,
      timestamp: new Date().toISOString()
    });
    
  } catch (error) {
    console.error('❌ Apify webhook error:', error);
    res.status(500).json({ 
      error: 'Webhook processing failed',
      message: error.message 
    });
  }
}

module.exports = {
  handleApifyWebhook
};
