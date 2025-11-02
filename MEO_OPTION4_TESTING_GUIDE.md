# 🧪 OPTION 4 (HYBRID) FIX - TESTING GUIDE

**Deployment Date:** October 30, 2025 19:39  
**Build ID:** `20251030193740`  
**Status:** ✅ **LIVE IN PRODUCTION**

---

## ✅ **DEPLOYMENT CONFIRMED**

The Option 4 (Hybrid) fix is now live and ready to test!

**What Was Fixed:**
- ❌ **Before:** Payment completes when Gmail quota is full (40/40) → Campaign stuck in `status: "pending"` forever
- ✅ **After:** Payment completes at 40/40 → Campaign pauses with `pauseType: "quota"` → Auto-resumes at midnight

---

## 🔍 **VERIFY DEPLOYMENT IN BROWSER**

1. Open: https://next-remedy-musician-outreach.web.app
2. Open DevTools (F12)
3. Go to Console tab
4. Look for: **`🔖 Build ID: 20251030193740`**

**✅ If you see this Build ID, the deployment is successful!**

---

## 🧪 **HOW TO TEST THE FIX**

### **Test Scenario: Payment at 40/40 Quota**

This tests the core fix - ensuring campaigns don't get stuck when payment completes while quota is exhausted.

---

### **Step 1: Exhaust Gmail Quota (Send 40 Emails)**

**Option A: Use Existing Campaign**
```
1. Check if you already have a Gmail account that has sent 40 emails today
2. In Firestore, check quotaCounters collection:
   - Find document for today (format: YYYY-MM-DD)
   - Look for Gmail account with emailsSent: 40
```

**Option B: Create Test Campaign**
```
1. Create a campaign with 40 recipients
2. Use a test Gmail account
3. Let it run until all 40 emails are sent
4. This Gmail account is now at 40/40 quota
```

---

### **Step 2: Create New Campaign (Should Trigger Fix)**

```
1. Go to Email Campaigns page
2. Click "Create New Campaign"
3. Fill in campaign details:
   - Select the SAME Gmail account that's at 40/40 quota
   - Add campaign name, search term, etc.
   - Add at least 10 recipients
4. Complete Stripe payment
5. ✅ Payment succeeds
```

---

### **Step 3: Verify Campaign State in Firestore**

After payment completes, check the campaign document in Firestore:

**Expected State (Option 4 Fix Working):**
```javascript
{
  campaignId: "...",
  status: "running",                // ✅ NOT "pending"
  paused: true,                     // ✅ Paused
  pauseType: "quota",               // ✅ NEW FIELD - Key indicator
  pauseReason: "Awaiting quota reset (payment received, quota full)",
  paymentStatus: "paid",
  pausedAt: Timestamp,
  quotaExhaustedAt: Timestamp,
  gmailAccount: "test@gmail.com",
  recipients: [...],                // Recipients array exists
  totalRecipients: 10
}
```

**🚨 Old Behavior (Bug - Should NOT See This):**
```javascript
{
  status: "pending",                // ❌ Stuck in pending
  paused: false,                    // ❌ Not paused
  pauseType: undefined,             // ❌ Missing field
  paymentStatus: "paid"
}
```

---

### **Step 4: Check Backend Logs (Heroku)**

```bash
heroku logs --tail --app musician-email-backend | grep -E "(Option 4|pauseType|quota)"
```

**Expected Logs:**
```
⏸️ [Lifecycle] Campaign {id} paid but quota exhausted - marking as paused
✅ [Lifecycle] Campaign {id} will auto-resume when quota resets (pauseType: quota)
```

**🚨 Should NOT See:**
```
🚫 [Lifecycle] Missing field: Gmail quota exhausted
⏸️ [Lifecycle] Campaign {id} not ready to run
```

---

### **Step 5: Verify Auto-Resume (Next Day)**

**Option A: Wait for Midnight UTC**
```
1. Wait until next day (after midnight UTC)
2. Cron job should automatically resume campaign
3. Check Firestore - campaign should be:
   - paused: false
   - pauseType: null (cleared)
   - resumedAt: <timestamp>
   - autoResumedBy: "cron"
4. Campaign starts sending emails automatically
```

**Option B: Manually Trigger Cron (Immediate Test)**
```bash
curl -X POST https://api.venues.nextremedy.net/api/cron/resume-campaigns \
  -H "x-cron-secret: YOUR_CRON_SECRET" \
  -H "Content-Type: application/json"
```

**Expected Response:**
```json
{
  "message": "Resumed N paused campaigns",
  "resumed": 1,
  "totalPausedFound": 1
}
```

**Check Logs:**
```
🔄 Starting automatic campaign resume process...
✅ Resumed campaign {id} for user {userId} (pauseType: quota cleared)
```

**Check Firestore After Resume:**
```javascript
{
  status: "running",
  paused: false,                    // ✅ Unpaused
  pauseType: null,                  // ✅ Cleared
  resumedAt: <timestamp>,
  autoResumedBy: "cron"
}
```

---

## ⚠️ **IMPORTANT: Firestore Index**

The first time the cron job runs, you may see this error:

```
Error: The query requires an index. You can create it here:
https://console.firebase.google.com/project/.../indexes?create=...
```

**This is expected!** The composite index `(status, paused, pauseType)` needs to be created.

**Fix:**
1. Click the URL in the error message
2. Firebase Console will open with pre-filled index config
3. Click "Create Index"
4. Wait 5-10 minutes for index to build
5. Run cron again - it should work

---

## 📊 **SUCCESS CRITERIA**

The fix is working correctly if:

✅ **1. Campaign Pauses with pauseType**
- Campaign has `status: "running"` (not stuck in "pending")
- Campaign has `paused: true`
- Campaign has `pauseType: "quota"` ✅ **KEY FIELD**

✅ **2. Cron Finds and Resumes Campaign**
- Cron query filters by `pauseType: "quota"`
- Campaign is unpaused at midnight UTC
- `pauseType` is cleared to `null`
- `autoResumedBy: "cron"` is set

✅ **3. Campaign Starts Sending**
- After resume, campaign automatically sends next email
- `totalSent` increments
- `sendLog` entries are created
- No manual intervention needed

---

## 🐛 **TROUBLESHOOTING**

### **Issue: Campaign Still Stuck in "pending"**

**Check:**
1. Is code deployed? Run: `heroku releases --app musician-email-backend -n 1`
2. Should show: `v560` (latest release)
3. Check Heroku logs for "Option 4" comments

**Fix:**
- Redeploy if needed
- Manually update campaign in Firestore:
  ```javascript
  {
    status: "running",
    paused: true,
    pauseType: "quota"
  }
  ```

---

### **Issue: Cron Doesn't Resume Campaign**

**Check:**
1. Firestore index status: Database → Indexes
2. Should see: `(status, paused, pauseType)` - Status: "Enabled"

**Fix:**
- Create index manually or click URL from error message
- Wait 5-10 minutes for index to build
- Run cron again

---

### **Issue: Campaign Resumes but Doesn't Send**

**Check:**
1. Gmail quota reset? Should be 0/40 after midnight UTC
2. Campaign has pending recipients?
3. Gmail tokens valid?

**Fix:**
- Check `quotaCounters` collection for today's date
- Verify `pendingRecipients` array in campaign
- Re-authenticate Gmail if needed

---

## 📚 **REFERENCE DOCUMENTS**

- **Implementation:** `MEO_OPTION4_IMPLEMENTATION_COMPLETE.md`
- **Deployment:** `MEO_OPTION4_DEPLOYMENT_SUCCESS_20251029.md`
- **Audit Report:** `MEO_PAYMENT_QUOTA_FIX_OPTIONS_AUDIT.md`

---

## 🎯 **QUICK TEST CHECKLIST**

Use this checklist to verify the fix:

- [ ] **Deployment Verified**
  - [ ] Browser shows Build ID: `20251030193740`
  - [ ] Backend is Heroku release `v560`

- [ ] **Create Campaign at 40/40 Quota**
  - [ ] Gmail account is at 40/40 quota
  - [ ] Payment completes successfully
  - [ ] Campaign saved to Firestore

- [ ] **Verify Campaign State**
  - [ ] `status` is `"running"` (not "pending")
  - [ ] `paused` is `true`
  - [ ] `pauseType` is `"quota"` ✅
  - [ ] `paymentStatus` is `"paid"`

- [ ] **Check Backend Logs**
  - [ ] Logs show "pauseType: quota" message
  - [ ] No "not ready to run" errors

- [ ] **Test Auto-Resume**
  - [ ] Manually trigger cron or wait for midnight
  - [ ] Campaign `paused` changes to `false`
  - [ ] `pauseType` cleared to `null`
  - [ ] Campaign starts sending emails

- [ ] **Verify Firestore Index**
  - [ ] Index `(status, paused, pauseType)` exists
  - [ ] Index status is "Enabled"

---

## ✅ **NEXT STEPS AFTER TESTING**

Once you've verified the fix works:

1. **Monitor for 24 Hours**
   - Watch Heroku logs for any errors
   - Check for any campaigns stuck in "pending"
   - Verify cron runs successfully every day

2. **Document Results**
   - Note any issues encountered
   - Record test scenarios that worked
   - Share findings with team

3. **Optional: Migrate Legacy Campaigns**
   - If you have old paused campaigns (before this fix)
   - Add `pauseType: "quota"` field manually
   - Or run migration script

---

## 🎉 **FIX IS LIVE - READY TO TEST!**

The Option 4 (Hybrid) fix is now deployed and ready for testing. Follow the test scenarios above to verify everything works as expected.

**Key Indicator of Success:**  
Look for `pauseType: "quota"` field in paused campaign documents!

---

**END OF TESTING GUIDE**


