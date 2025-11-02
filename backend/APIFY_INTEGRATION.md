# Apify Integration - Google Maps Email Extractor

## Overview

This app now uses **Apify SDK v2** (`apify-client@2.x`) to automatically scrape venue emails from Google Maps after campaign payment.

## Flow Diagram

```
Campaign Created → Payment (Stripe) → Apify Triggered → Dataset Processed → Recipients Stored → Gmail Sending
```

### Detailed Steps:

1. **User creates campaign** → Frontend sends campaign data to backend
2. **User pays via Stripe** → Stripe webhook fires
3. **Stripe webhook** → Triggers Apify Google Maps Email Extractor (non-blocking)
4. **Apify runs** → Scrapes venues based on `searchTerm`, `contactTier`, `targetCountry`
5. **Polling/Webhook** → Backend polls every 10s (max 5 min) OR receives webhook notification
6. **Dataset processed** → Extracts unique emails, stores venue details
7. **Firestore updated** → `recipients`, `pendingRecipients`, `venueDetails` populated
8. **Gmail trigger** → `checkAndRunCampaignInternal()` automatically called
9. **Emails sent** → Gmail sending pipeline takes over (quota-managed, 40/day)

---

## Required Environment Variables

Add these to your `.env` file:

```bash
# Apify Configuration
APIFY_TOKEN=your_apify_api_token_here
APIFY_ACTOR_ID=lukaskrivka~google-maps-with-contact-details

# API Configuration (for webhooks)
API_BASE_URL=https://your-domain.com
# For local dev: http://localhost:5000

# Webhook Security
WEBHOOK_SECRET=your_webhook_secret_for_validation
```

### How to Get Your Apify Token:

1. Sign up at [Apify Console](https://console.apify.com)
2. Go to **Settings → Integrations**
3. Copy your **API Token**
4. Add to `.env` as `APIFY_TOKEN=...`

---

## File Structure

### New Files Created:

```
backend/
├── services/
│   └── apifyService.js          # Apify orchestration (SDK v2)
├── controllers/
│   └── apifyController.js       # Webhook handler
└── APIFY_INTEGRATION.md         # This file
```

### Modified Files:

```
backend/
├── server.js                    # Added Apify trigger in Stripe webhook
├── routes/emailCampaigns.js     # Exported checkAndRunCampaignInternal
└── package.json                 # Added apify-client@2.x
```

---

## Firestore Schema

### Campaign Document Fields (New):

```javascript
{
  // Existing fields...
  campaignId: "abc123",
  searchTerm: "music venues in Nashville",
  contactTier: 500,
  targetCountry: "United States",
  
  // NEW Apify fields
  apifyRunId: "run_xyz789",
  apifyDatasetId: "dataset_abc456",
  apifyActorId: "lukaskrivka~google-maps-with-contact-details",
  apifyInput: { /* actor input object */ },
  
  scrapingStatus: "completed", // "started" | "completed" | "failed" | "timeout" | "error"
  scrapingStartedAt: Timestamp,
  scrapingCompletedAt: Timestamp,
  scrapingFailedAt: Timestamp,
  scrapingError: "Error message if failed",
  
  // Venue data
  venueDetails: [
    {
      name: "Venue Name",
      address: "123 Main St",
      phone: "+1234567890",
      website: "https://venue.com",
      email: "info@venue.com",
      placeId: "ChIJ...",
      rating: 4.5,
      reviews: 120,
      category: "Live Music Venue",
      city: "Nashville",
      country: "United States",
      latitude: 36.1627,
      longitude: -86.7816
    }
  ],
  
  // Recipients (extracted from venueDetails)
  recipients: ["email1@venue.com", "email2@venue.com"],
  pendingRecipients: ["email1@venue.com", "email2@venue.com"],
  totalRecipients: 2,
  
  // Gmail trigger metadata
  gmailTriggerError: "Error message if trigger failed",
  gmailTriggerAttemptedAt: Timestamp
}
```

---

## API Endpoints

### Webhook Endpoint (New):

```
POST /api/apify-webhook/:campaignId
```

**Purpose:** Receives notifications from Apify when actor run completes

**Request Body:**
```json
{
  "webhookSecret": "your_webhook_secret"
}
```

**Response:**
```json
{
  "message": "Webhook received, processing in background",
  "campaignId": "abc123",
  "datasetId": "dataset_xyz",
  "timestamp": "2025-10-05T12:00:00.000Z"
}
```

---

## Key Functions

### `apifyService.js`

#### `startApifyForCampaignGoogleMaps(campaignId, campaignData)`
- Initiates Apify actor run
- Updates Firestore with run metadata
- Starts polling fallback

#### `startApifyPolling(campaignId, runId, datasetId)`
- Polls run status every 10 seconds
- Max 30 attempts (5 minutes total)
- Calls `processGoogleMapsDataset()` on success

#### `processGoogleMapsDataset(campaignId, datasetId)`
- Fetches dataset items using SDK v2
- Extracts unique valid emails
- Stores venue details
- Updates Firestore
- **Triggers Gmail sending** via `checkAndRunCampaignInternal()`

### `apifyController.js`

#### `handleApifyWebhook(req, res)`
- Validates webhook secret
- Extracts dataset ID from campaign
- Calls `processGoogleMapsDataset()` (non-blocking)
- Returns immediate response (< 3s)

---

## Apify Actor Input

The Google Maps Email Extractor actor receives:

```javascript
{
  language: "en",
  locationQuery: campaignData.targetCountry || "",
  maxCrawledPlacesPerSearch: parseInt(campaignData.contactTier) || 500,
  searchStringsArray: [campaignData.searchTerm],
  skipClosedPlaces: false,
  webhook: `${API_BASE_URL}/api/apify-webhook/${campaignId}` // Optional
}
```

### Example:

```javascript
{
  language: "en",
  locationQuery: "United States",
  maxCrawledPlacesPerSearch: 500,
  searchStringsArray: ["music venues in Nashville"],
  skipClosedPlaces: false,
  webhook: "https://your-domain.com/api/apify-webhook/abc123"
}
```

---

## SDK v2 Migration

### Old Approach (axios):
```javascript
const response = await axios.post(
  'https://api.apify.com/v2/acts/actor-id/runs?token=TOKEN',
  { input: {...} }
);
```

### New Approach (SDK v2):
```javascript
const { ApifyClient } = require('apify-client');
const client = new ApifyClient({ token: process.env.APIFY_TOKEN });

const run = await client.actor(actorId).call(input);
const { items } = await client.dataset(run.defaultDatasetId).listItems();
```

**Benefits:**
- Type-safe API
- Built-in error handling
- Automatic retries
- Better documentation

---

## Non-Blocking Execution

All long-running operations use `setImmediate()` to prevent blocking:

```javascript
// In Stripe webhook
setImmediate(() => {
  const { startApifyForCampaignGoogleMaps } = require('./services/apifyService');
  startApifyForCampaignGoogleMaps(campaignId, campaignData);
});

// In dataset processing
setImmediate(async () => {
  const { checkAndRunCampaignInternal } = require('../routes/emailCampaigns');
  await checkAndRunCampaignInternal(campaignId, { source: 'apify' });
});
```

**Why?**
- Stripe webhooks must respond within 3 seconds
- Apify runs can take 3-5 minutes
- Non-blocking ensures webhook responds immediately

---

## Error Handling

### Scraping Errors:

```javascript
scrapingStatus: "error" | "failed" | "timeout"
scrapingError: "Error message"
scrapingFailedAt: Timestamp
```

### Gmail Trigger Errors:

```javascript
gmailTriggerError: "Error message"
gmailTriggerAttemptedAt: Timestamp
```

**Note:** Scraping errors don't prevent manual recipient addition. Users can still add recipients manually via the UI.

---

## Testing Checklist

### 1. Payment → Apify Trigger
```bash
# Check Firestore after payment
status: "pending"
paymentStatus: "paid"
scrapingStatus: "started"
apifyRunId: "run_..."
```

### 2. Apify Completion
```bash
# Check Firestore after 3-5 minutes
scrapingStatus: "completed"
recipients: [...emails...]
totalRecipients: 50
venueDetails: [...venues...]
```

### 3. Gmail Trigger
```bash
# Check Firestore after recipients populated
status: "running"
progress: "5/50"
percentComplete: 10
```

### 4. Quota Management
```bash
# After 40 emails sent
status: "paused"
pauseReason: "Daily quota reached (40/40)"
```

### 5. Resume After Midnight
```bash
# Check next day
status: "running"
progress: "45/50"
```

---

## Logs to Monitor

```bash
# Apify start
🚀 Starting Apify Google Maps scraping for campaign abc123

# Polling
🔍 Polling Apify run run_xyz (attempt 5/30)
📊 Run status: RUNNING

# Completion
✅ Apify run run_xyz completed successfully
📧 Extracted 50 unique valid emails from 120 venues

# Gmail trigger
🚀 Triggering Gmail validation for campaign abc123
✅ Gmail trigger completed for campaign abc123
```

---

## Troubleshooting

### Issue: Apify not triggering after payment

**Check:**
1. `APIFY_TOKEN` is set in `.env`
2. Stripe webhook is firing (check logs)
3. Campaign has `searchTerm`, `contactTier`, `targetCountry`

**Fix:**
```bash
# Manually trigger Apify
const { startApifyForCampaignGoogleMaps } = require('./services/apifyService');
await startApifyForCampaignGoogleMaps('campaignId', campaignData);
```

### Issue: Polling timeout (5 minutes)

**Possible causes:**
- Actor run is taking longer than expected
- Apify API is slow
- Network issues

**Fix:**
- Increase `maxAttempts` in `startApifyPolling()` (currently 30)
- Check Apify console for run status
- Webhook will still work if polling times out

### Issue: No emails extracted

**Check:**
1. Apify dataset has results (check Apify console)
2. Results have `email` field
3. Email validation regex is correct

**Fix:**
```javascript
// Check dataset manually
const { ApifyClient } = require('apify-client');
const client = new ApifyClient({ token: process.env.APIFY_TOKEN });
const { items } = await client.dataset('datasetId').listItems();
console.log(items);
```

### Issue: Gmail not triggering after recipients added

**Check:**
1. `checkAndRunCampaignInternal` is exported from `emailCampaigns.js`
2. Campaign has `gmailAccount` field
3. Gmail account is authorized

**Fix:**
```bash
# Manually trigger Gmail
POST /api/email-campaigns/check-and-run/:campaignId
Body: { "webhookSecret": "your_secret" }
```

---

## Maintenance

### Updating Actor ID:

If you want to use a different Apify actor:

1. Update `.env`:
   ```bash
   APIFY_ACTOR_ID=different-actor-id
   ```

2. Update input format in `apifyService.js` if needed

### Monitoring Apify Usage:

- Check [Apify Console](https://console.apify.com) for usage stats
- Free tier: 5,000 actor compute units/month
- Google Maps extractor: ~10-50 units per run (depends on `contactTier`)

---

## Support

For issues related to:
- **Apify SDK:** https://docs.apify.com/api/client/js
- **Google Maps Extractor:** https://apify.com/lukaskrivka/google-maps-with-contact-details
- **Firestore:** https://firebase.google.com/docs/firestore

---

**Last Updated:** October 5, 2025  
**SDK Version:** apify-client@2.x  
**Actor:** lukaskrivka~google-maps-with-contact-details
