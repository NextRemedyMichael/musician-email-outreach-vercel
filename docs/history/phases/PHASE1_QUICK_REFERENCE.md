# 📋 PHASE 1 QUICK REFERENCE

## ✅ WHAT WAS CHANGED

### **New File**
- `backend/utils/quotaCounter.js` - Quota counter utility module

### **Modified Files**
- `backend/routes/emailCampaigns.js` - Added dual-write + hybrid reads
- `backend/routes/accounts.js` - Use hybrid quota function
- `backend/routes/analytics.js` - Use hybrid quota function

---

## 🔑 KEY FUNCTIONS

### **incrementQuotaCounter(gmailAccount, options)**
Increments quota counter after each email send.
```javascript
await incrementQuotaCounter("artist@gmail.com", {
  campaignId: "abc123",
  recipientEmail: "venue@example.com"
});
```

### **getDailyQuotaHybrid(gmailAccount)**
Gets daily quota with automatic fallback.
```javascript
const quotaData = await getDailyQuotaHybrid("artist@gmail.com");
// Returns: { emailsSent: 12, remaining: 28, source: 'counter' }
```

### **validateQuotaCounter(gmailAccount)**
Compares quota counter vs sendLog for accuracy.
```javascript
const validation = await validateQuotaCounter("artist@gmail.com");
// Returns: { counter: 12, sendLog: 12, match: true, accuracy: "100.00%" }
```

---

## 🧪 QUICK TEST COMMANDS

### **Test 1: Send Email & Check Quota**
```bash
# 1. Send email (use your actual campaign ID and token)
curl -X POST http://localhost:5000/api/email-campaigns/send \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"campaignId":"abc123","to":"test@example.com","subject":"Test","body":"Test"}'

# 2. Validate quota counter
curl -X GET http://localhost:5000/api/email-campaigns/validate-quota/YOUR_GMAIL_ACCOUNT \
  -H "Authorization: Bearer YOUR_TOKEN"
```

**Expected Output:**
```json
{
  "success": true,
  "validation": {
    "counter": 1,
    "sendLog": 1,
    "match": true,
    "accuracy": "100.00%"
  },
  "message": "✅ Quota counter accurate"
}
```

---

## 📊 MONITORING CHECKLIST

### **Every 6 Hours (48-hour period)**

Run validation for all active Gmail accounts:
```bash
curl -X GET /api/email-campaigns/validate-quota/account1@gmail.com
curl -X GET /api/email-campaigns/validate-quota/account2@gmail.com
curl -X GET /api/email-campaigns/validate-quota/account3@gmail.com
```

**Track These Metrics:**
- ✅ Matches: ___% (target: 95%+)
- ⚠️ Mismatches: ___ (target: < 5%)
- 📊 Fallbacks: ___ (target: < 5%)

---

## 🚨 ROLLBACK (If Needed)

### **Emergency Rollback**
```bash
cd backend
git checkout main routes/emailCampaigns.js
git checkout main routes/accounts.js
git checkout main routes/analytics.js
npm restart
```

---

## 🎯 SUCCESS CRITERIA

Before Phase 2:
- [ ] Accuracy >= 95%
- [ ] Zero quota enforcement failures
- [ ] < 5% fallback rate
- [ ] No systematic errors

---

## 📞 QUICK SUPPORT

**Console Logs to Watch:**
```bash
# Good logs
✅ Dual-write complete: sendLog + quotaCounter
📊 Quota calculation: { source: 'counter' }

# Warning logs (OK during Phase 1)
⚠️ Quota counter failed, falling back to sendLog

# Error logs (investigate immediately)
❌ Error incrementing quota counter
```

**Firestore Location:**
```
emailQuotas/{gmailAccount}/daily/{YYYY-MM-DD}
```

---

## ⏭️ NEXT PHASE

After 48 hours validation:
1. Remove sendLog query fallbacks
2. Switch to counter-only mode
3. Update analytics aggregate fields
4. Remove expensive sendLog queries

---

**Status:** ✅ READY  
**Mode:** Hybrid (counter + fallback)  
**Duration:** 48 hours validation

