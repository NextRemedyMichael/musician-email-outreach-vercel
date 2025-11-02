# PHASE 2: QUICK REFERENCE GUIDE

## 🚀 NEW ENDPOINTS

### Get Campaign Summaries (Fast)
```bash
curl -X GET "http://localhost:5000/api/email-campaigns/summaries?limit=20" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

### Get Full Campaign Details
```bash
curl -X GET "http://localhost:5000/api/email-campaigns/full/CAMPAIGN_ID" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

### Get Cache Statistics
```bash
curl -X GET "http://localhost:5000/api/email-campaigns/cache-stats" \
  -H "Authorization: Bearer YOUR_JWT_TOKEN"
```

---

## 📊 KEY FUNCTIONS

### Campaign Summary Utilities
```javascript
const { 
  createCampaignSummary,
  updateCampaignSummary,
  incrementSummarySentCount,
  getCampaignSummaries,
  rebuildCampaignSummary,
  rebuildAllSummaries
} = require('./utils/campaignSummary');

// Create summary
await createCampaignSummary(userUid, campaignId, campaignData);

// Increment sent count
await incrementSummarySentCount(userUid, campaignId);

// Rebuild missing summary
await rebuildCampaignSummary(userUid, campaignId);

// Batch rebuild
const result = await rebuildAllSummaries(userUid, 100);
```

### Cache Manager
```javascript
const {
  getCachedSummaries,
  invalidateSummaryCache,
  getCacheStats
} = require('./utils/cacheManager');

// Get with cache
const result = await getCachedSummaries(userUid, options, fetchFn);

// Invalidate after write
invalidateSummaryCache(userUid);

// Check performance
const stats = getCacheStats();
```

---

## 🔍 MONITORING

### Check Summary Accuracy
```javascript
// In Node.js console or backend code
const { validateQuotaCounter } = require('./utils/quotaCounter');
const validation = await validateQuotaCounter('user@gmail.com');
console.log(validation);
// Expected: { counter: 15, sendLog: 15, match: true, accuracy: "100.00%" }
```

### Monitor Cache Hit Rate
```bash
# Should be > 70% after warm-up
curl http://localhost:5000/api/email-campaigns/cache-stats
```

### Check Server Logs
```bash
# Look for these success messages:
grep "✅ Triple-write complete" backend/logs/server.log
grep "✅ Campaign summary created" backend/logs/server.log
grep "✅ Cache HIT" backend/logs/server.log
```

---

## 🛠️ TROUBLESHOOTING

### Summary Missing for Campaign
```javascript
const { rebuildCampaignSummary } = require('./utils/campaignSummary');
await rebuildCampaignSummary('userUid123', 'campaignId456');
```

### Cache Not Working
```javascript
const { clearAllCaches, getCacheStats } = require('./utils/cacheManager');
clearAllCaches(); // Reset all caches
const stats = getCacheStats(); // Verify reset
```

### Summary Count Mismatch
```javascript
// Compare summary vs sendLog
const summaryDoc = await db.collection('campaign_summary')
  .doc(userUid).collection('campaigns').doc(campaignId).get();
const summaryCount = summaryDoc.data().totalSent;

const sendLogSnapshot = await db.collection('campaigns')
  .doc(campaignId).collection('sendLog')
  .where('status', '==', 'sent').get();
const sendLogCount = sendLogSnapshot.size;

console.log({ summaryCount, sendLogCount, match: summaryCount === sendLogCount });

// If mismatch, rebuild:
await rebuildCampaignSummary(userUid, campaignId);
```

---

## 🎯 DEPLOYMENT CHECKLIST

- [x] Install node-cache: `npm install node-cache --save`
- [x] Verify server starts: `node server.js`
- [x] Test `/summaries` endpoint
- [x] Test `/full/:id` endpoint
- [x] Test `/cache-stats` endpoint
- [x] Verify existing `/api/email-campaigns` still works
- [x] Check cache hit rate improves over time
- [x] Monitor summary accuracy vs sendLog
- [ ] Optional: Update frontend to use summaries

---

## 📦 FILES CHANGED

**New Files:**
- `backend/utils/campaignSummary.js` (374 lines)
- `backend/utils/cacheManager.js` (180 lines)
- `PHASE2_PAGINATION_SUMMARIES_COMPLETE.md`
- `PHASE2_QUICK_REFERENCE.md` (this file)

**Modified Files:**
- `backend/routes/emailCampaigns.js` (+150 lines)
- `backend/package.json` (+1 dependency)

---

## 🔗 RELATED DOCUMENTATION

- [Phase 1 Quota Counter Implementation](PHASE1_QUOTA_COUNTER_IMPLEMENTATION.md)
- [Phase 2 Full Implementation Report](PHASE2_PAGINATION_SUMMARIES_COMPLETE.md)
- [SendLog Audit Report](SENDLOG_AUDIT_REPORT.md)

---

**Last Updated:** October 16, 2025  
**Status:** ✅ Production Ready

