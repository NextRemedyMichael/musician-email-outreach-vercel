# 🧪 Manual Apify Trigger Testing Guide

**Status:** ✅ **Endpoint Deployed** (v272)  
**Build:** `20251101005648`

---

## 🎯 **New Endpoint Added**

```
POST /api/campaigns/:campaignId/trigger-apify
```

**Purpose:** Manually trigger Apify scraping for any campaign (no authentication required for testing)

---

## 🔍 **Step 1: Get Campaign ID**

### **Option A: From Browser Console**

1. Open AFC: https://app-fans-nextremedy-net.web.app/campaigns
2. Open DevTools (F12) → Console tab
3. Paste this code:

```javascript
// Find all campaigns with 0 recipients
const rows = document.querySelectorAll('table tbody tr');
const campaignsWithNoRecipients = [];

rows.forEach(row => {
  const searchTerm = row.cells[0]?.textContent?.trim();
  const recipients = row.cells[3]?.textContent?.trim();
  
  if (recipients && recipients.includes('Waiting for recipients')) {
    console.log(`Campaign: ${searchTerm} - Needs recipients`);
    campaignsWithNoRecipients.push(searchTerm);
  }
});

console.log('Campaigns needing recipients:', campaignsWithNoRecipients);
```

4. Copy the search term (e.g., "#salons Missouri")

### **Option B: From Firebase Console**

1. Go to Firebase Console: https://console.firebase.google.com/
2. Select "nextremedy-fan-creator" project
3. Navigate to Firestore Database
4. Click on "campaigns" collection
5. Look for campaigns with:
   - `recipients: []` (empty array)
   - `searchTerm: "#salons Missouri"` or similar
   - `paymentStatus: "paid"`
6. Copy the **Document ID** (this is the campaign ID)

---

## 🚀 **Step 2: Trigger Apify Scraping**

Once you have the campaign ID, run this curl command:

```bash
# Replace CAMPAIGN_ID with the actual ID
curl -X POST "https://automated-fan-creator-backend-63d68af5aff5.herokuapp.com/api/campaigns/CAMPAIGN_ID/trigger-apify" \
  -H "Content-Type: application/json"
```

### **Example Response:**

```json
{
  "success": true,
  "message": "Apify scraping started in background",
  "campaignId": "abc123xyz456",
  "searchTerm": "#salons Missouri",
  "targetCountry": "US"
}
```

---

## 📊 **Step 3: Monitor Progress**

### **Watch Heroku Logs:**

```bash
heroku logs --tail --app automated-fan-creator-backend
```

**Look for these logs:**

```
🔧 [Manual Trigger] Apify scraping requested for campaign abc123xyz456
🚀 Starting Apify actor for campaign abc123xyz456
📤 Sending clean input to Apify actor: {
  "keywords": ["#salons Missouri"],
  "location": "US",
  "platform": "TikTok",
  "proxyConfiguration": { "useApifyProxy": true }
}
✅ [Manual Trigger] Apify scraping started for campaign abc123xyz456
```

**Then wait for webhook (2-5 minutes):**

```
📥 External webhook received for campaign abc123xyz456: { recipients: 50, status: 'SUCCEEDED' }
📝 V2: Updated 50 recipients for campaign abc123xyz456
🚀 V2: Triggering Gmail V2 automatic email sending for campaign abc123xyz456
✅ V2: Campaign abc123xyz456 started successfully
```

---

## 🧪 **Testing Campaigns**

### **Best Candidates for Testing:**

1. **"Salons Missouri"** – Currently completed with 0 recipients
2. **"Salons Vermont"** – Draft status, needs recipients
3. **"Salons Oklahoma"** – Draft status, needs recipients

---

## 🔧 **Step 4: Test the Full Flow**

### **Test Case 1: Campaign with Full Quota**

1. **Setup:**
   - Use a Gmail account that has sent 40 emails today
   - Create a new campaign (e.g., "Test Vermont")
   - Pay for the campaign

2. **Expected Behavior:**
   - ✅ Campaign pauses immediately with `status: "pending"`, `pauseType: "quota"`
   - ✅ Apify starts scraping in background
   - ✅ After 2-5 minutes, campaign shows recipient count (e.g., 66)
   - ✅ Status shows "Awaiting quota reset..."

3. **Trigger Cron at Midnight:**
   ```bash
   curl -X POST https://automated-fan-creator-backend-63d68af5aff5.herokuapp.com/api/cron/resume-campaigns
   ```

4. **Expected Result:**
   - ✅ Campaign unpauses
   - ✅ Starts sending emails immediately
   - ✅ Hits 40/40 and pauses again
   - ✅ Repeats until completion

---

### **Test Case 2: Manually Trigger Apify for Stuck Campaign**

1. **Find a stuck campaign** (0 recipients, completed status)
2. **Get its campaign ID** from Firestore
3. **Trigger Apify:**
   ```bash
   curl -X POST "https://automated-fan-creator-backend-63d68af5aff5.herokuapp.com/api/campaigns/YOUR_CAMPAIGN_ID/trigger-apify"
   ```
4. **Wait 2-5 minutes** for scraping to complete
5. **Check Firestore** – Recipients should now be populated

---

## 📝 **Quick Reference**

### **Endpoints:**

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/campaigns/:id/trigger-apify` | POST | Manually trigger Apify scraping |
| `/api/cron/resume-campaigns` | POST | Resume all quota-paused campaigns |
| `/api/campaigns/external/:id` | PATCH | Apify webhook (receives scraped data) |
| `/health/apify` | GET | Check Apify configuration |

---

### **Campaign Status Flow:**

```
Payment → "pending" → Apify scrapes → Webhook → "running" → Send emails
                                                     ↓
                                                 Hits 40/40
                                                     ↓
                                      "running" + paused:true + pauseType:"quota"
                                                     ↓
                                          Cron resumes at midnight
                                                     ↓
                                            Continue sending → Complete
```

---

## ✅ **Verification Checklist**

- [ ] Manual Apify trigger endpoint works
- [ ] Campaign receives recipients after scraping
- [ ] Cron finds and resumes quota-paused campaigns
- [ ] Campaigns with "pending" status start via `checkAndRunCampaignInternalV2`
- [ ] Campaigns with "running" status resume via `startEmailSendingProcessV2`
- [ ] Multi-day campaigns complete automatically

---

## 🎉 **Ready to Test!**

The manual trigger endpoint is now live. Use it to test Apify scraping for any campaign without waiting for the payment flow.

**Next:** Get a campaign ID and run the curl command above! 🚀

