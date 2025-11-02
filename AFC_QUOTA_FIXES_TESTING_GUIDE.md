# AFC Quota Fixes – Complete Testing Guide

**Date:** October 31, 2025  
**Version:** 1.0  
**Status:** READY FOR TESTING

---

## 🎯 Testing Overview

This guide provides **three testing approaches**:

1. **Automated Test Suite** (Recommended) - Run `npm run test:quota`
2. **Manual API Testing** - Use curl commands
3. **Production Verification** - Live testing in production

---

## 🚀 Approach 1: Automated Test Suite (RECOMMENDED)

### Prerequisites

1. **Start Backend Server:**
   ```bash
   cd _ref/fan-creator-backend-main/backend
   node server.js
   ```

2. **Configure Test Environment (Optional):**
   ```bash
   # .env or shell environment
   export TEST_API_URL="http://localhost:5000"
   export TEST_USER_ID="your-test-user-id"
   export CRON_SECRET="your-cron-secret"  # If configured
   ```

### Run Tests

```bash
cd _ref/fan-creator-backend-main/backend
npm run test:quota
```

### Expected Output

```
══════════════════════════════════════════════════════════════════════
🧪 AFC QUOTA MANAGEMENT VERIFICATION TEST SUITE
══════════════════════════════════════════════════════════════════════

Configuration:
  API URL: http://localhost:5000
  Test User: test_quota_user_1234567890
  Test Gmail: test.quota@gmail.com
  Cleanup After Tests: true

══════════════════════════════════════════════════════════════════════
TEST 1: Payment with Quota Available (0/40) → Campaign Starts
══════════════════════════════════════════════════════════════════════

✅ Campaign did not pause (quota available)
✅ pauseType is null (campaign not quota-paused)
✅ Campaign status is valid: pending

✅ Test 1 Complete: Campaign starts when quota available

══════════════════════════════════════════════════════════════════════
TEST 2: Payment with Full Quota (40/40) → Campaign Pauses Immediately
══════════════════════════════════════════════════════════════════════

✅ FIX #1: Campaign is paused (quota full)
✅ FIX #1: pauseType is "quota"
✅ FIX #1: pauseReason mentions quota
✅ FIX #1: Campaign status is "running" (resumable by cron)
✅ FIX #1: Payment was confirmed despite pause

🎯 FIX #1 Verification Summary:
  ✅ Quota check prevented campaign from starting
  ✅ Campaign paused with correct pauseType
  ✅ Campaign is in "running" state for cron resume
  ✅ Payment was confirmed (not blocked by pause)

✅ Test 2 Complete: Campaign pauses immediately when quota full

══════════════════════════════════════════════════════════════════════
TEST 3: Campaign Reaches 40/40 Mid-Day → Pauses with pauseType
══════════════════════════════════════════════════════════════════════

✅ FIX #2: pauseType is "quota"
✅ FIX #2: Campaign is paused
✅ FIX #2: pauseReason includes "40/40"
✅ FIX #2: pausedAt timestamp exists

🎯 FIX #2 Verification Summary:
  ✅ pauseType field is correctly set to "quota"
  ✅ Campaign pause includes all required fields
  ✅ Cron job can now identify this as quota-paused

✅ Test 3 Complete: Campaign pauses with correct pauseType

══════════════════════════════════════════════════════════════════════
TEST 4: Cron Job Resumes Quota-Paused Campaigns
══════════════════════════════════════════════════════════════════════

✅ FIX #3: Campaign is unpaused
✅ FIX #3: pauseType is cleared (null)
✅ FIX #3: pauseReason is cleared
✅ FIX #3: resumedAt timestamp exists
✅ FIX #3: autoResumedBy is set (cron)

🎯 FIX #3 Verification Summary:
  ✅ Cron endpoint successfully resumed campaign
  ✅ pauseType and pauseReason cleared
  ✅ Resume timestamp recorded
  ✅ Campaign ready to continue sending

✅ Test 4 Complete: Cron job successfully resumes campaigns

══════════════════════════════════════════════════════════════════════
🧹 CLEANUP: Removing Test Data
══════════════════════════════════════════════════════════════════════

✅ Cleanup complete

══════════════════════════════════════════════════════════════════════
📊 TEST RESULTS SUMMARY
══════════════════════════════════════════════════════════════════════

⏱️  Total Duration: 3542ms

✅ Passed: 18
   • Campaign did not pause (quota available)
   • pauseType is null (campaign not quota-paused)
   • Campaign status is valid: pending
   • FIX #1: Campaign is paused (quota full)
   • FIX #1: pauseType is "quota"
   • FIX #1: pauseReason mentions quota
   • FIX #1: Campaign status is "running" (resumable by cron)
   • FIX #1: Payment was confirmed despite pause
   • FIX #2: pauseType is "quota"
   • FIX #2: Campaign is paused
   • FIX #2: pauseReason includes "40/40"
   • FIX #2: pausedAt timestamp exists
   • FIX #3: Campaign is unpaused
   • FIX #3: pauseType is cleared (null)
   • FIX #3: pauseReason is cleared
   • FIX #3: resumedAt timestamp exists
   • FIX #3: autoResumedBy is set (cron)
   • Cron endpoint returned 200

══════════════════════════════════════════════════════════════════════

🎉 ALL TESTS PASSED - QUOTA MANAGEMENT FIXES VERIFIED ✅

AFC is now production-ready for multi-day quota management.
```

---

## 🔧 Approach 2: Manual API Testing

### Test 1: Verify Cron Endpoint

```bash
curl -X POST http://localhost:5000/api/cron/resume-campaigns \
  -H "Content-Type: application/json" \
  -H "x-cron-secret: YOUR_SECRET"
```

**Expected Response (No Campaigns):**
```json
{
  "success": true,
  "message": "No quota-paused campaigns to resume",
  "resumed": 0
}
```

**Expected Response (Campaigns Resumed):**
```json
{
  "success": true,
  "message": "Resumed 2 paused campaigns",
  "resumed": 2,
  "totalPausedFound": 3
}
```

### Test 2: Create Test Campaign

```bash
# 1. Create draft campaign
curl -X POST http://localhost:5000/api/campaigns \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "name": "Test Quota Campaign",
    "emailSubject": "Test Subject",
    "emailBody": "Test Body",
    "gmailAccount": "your-gmail@gmail.com",
    "recipients": [
      {"email": "test1@example.com", "name": "Test 1"},
      {"email": "test2@example.com", "name": "Test 2"}
    ]
  }'

# Expected Response:
# { "campaignId": "abc123...", "status": "draft" }
```

### Test 3: Simulate Payment with Full Quota

**Setup:** Set Gmail quota to 40/40 in Firestore first

```bash
# Firebase console or Admin SDK:
# emailQuotas/your-gmail@gmail.com/daily/2025-10-31
# { emailsSent: 40 }

# Then mark campaign as paid
curl -X POST http://localhost:5000/api/payment/mark-campaign-paid \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_TOKEN" \
  -d '{
    "campaignId": "abc123...",
    "paymentIntentId": "pi_test_123"
  }'

# Expected Response (Quota Full):
# {
#   "success": true,
#   "data": {
#     "message": "Campaign payment confirmed. Quota full — will resume automatically at midnight.",
#     "paused": true,
#     "pauseType": "quota",
#     "paymentStatus": "paid"
#   }
# }
```

### Test 4: Verify Campaign in Firestore

**Using Firebase Console:**
1. Navigate to Firestore Database
2. Go to `campaigns` collection
3. Find your test campaign
4. Verify fields:
   - `paused: true`
   - `pauseType: "quota"`
   - `status: "running"`
   - `paymentStatus: "paid"`

**Using curl + Admin API:**
```bash
curl -X GET http://localhost:5000/api/campaigns/abc123 \
  -H "Authorization: Bearer YOUR_TOKEN"
```

---

## 🌐 Approach 3: Production Verification

### Before Testing in Production

⚠️ **Warning:** These tests will affect live campaigns. Only proceed if you understand the implications.

**Recommended Approach:**
1. Test in staging environment first
2. Use a test Gmail account (not production)
3. Create test campaigns with test recipients
4. Monitor Firestore and logs closely

### Production Test Plan

#### Step 1: Deploy All Fixes

```bash
# 1. Deploy code to Heroku
cd _ref/fan-creator-backend-main
git add .
git commit -m "Deploy quota fixes #1, #2, #3"
git push heroku main

# 2. Deploy Firestore index
firebase deploy --only firestore:indexes

# 3. Wait 2-5 minutes for index creation
# 4. Verify index in Firebase Console → Firestore → Indexes
```

#### Step 2: Set Up Cron Job

1. Go to [cron-job.org](https://cron-job.org) or similar service
2. Create new cron job:
   - **URL:** `https://automated-fan-creator-backend.herokuapp.com/api/cron/resume-campaigns`
   - **Method:** POST
   - **Schedule:** Every hour (0 */1 * * *)
   - **Headers (Optional):** `x-cron-secret: YOUR_SECRET`
   - **Timeout:** 60 seconds

#### Step 3: Test Scenario 1 - Normal Campaign

1. **Create Campaign:**
   - Log into production AFC
   - Create new campaign with 50-100 recipients
   - Select Gmail account with quota < 40

2. **Pay for Campaign:**
   - Complete payment process
   - Expected: Campaign starts immediately
   - Expected: Status shows "Running"

3. **Monitor Campaign:**
   - Check dashboard after 30 minutes
   - Expected: Shows progress (e.g., "20/100 sent")
   - Expected: Gmail quota shows usage (e.g., "20/40")

4. **Wait for Quota Full:**
   - Campaign should pause automatically at 40 emails
   - Check campaign status
   - Expected: "Paused - Daily quota exceeded: 40/40"

5. **Verify Firestore:**
   ```
   campaigns/{campaignId}
   - paused: true
   - pauseType: "quota"
   - pauseReason: "Daily quota exceeded: 40/40 emails sent today"
   - status: "running"
   ```

#### Step 4: Test Scenario 2 - Payment with Full Quota

1. **Setup:**
   - Ensure a Gmail account has already sent 40 emails today
   - Check quota in dashboard: "40/40"

2. **Create and Pay:**
   - Create new campaign using that Gmail
   - Complete payment

3. **Verify Immediate Pause:**
   - Expected: Campaign shows "Paused" immediately
   - Expected: Message: "Will resume automatically at midnight"
   - Expected: Status is "Running" (not "Pending")
   - Expected: 0 emails sent (no quota violation)

4. **Verify Firestore:**
   ```
   campaigns/{campaignId}
   - paused: true
   - pauseType: "quota"
   - pauseReason: "Awaiting quota reset (payment received, quota full: 40/40)"
   - status: "running"
   - paymentStatus: "paid"
   ```

#### Step 5: Test Scenario 3 - Auto-Resume at Midnight

1. **Wait for Midnight UTC:**
   - Set alarm for 00:05 UTC (5 minutes after midnight)

2. **Check Cron Logs:**
   ```bash
   heroku logs --tail --app automated-fan-creator-backend | grep CRON
   ```
   - Expected: `🔄 [CRON] Starting automatic campaign resume process...`
   - Expected: `✅ [CRON] Resumed campaign {id} for user {userId}`

3. **Verify Campaign Resumed:**
   - Check dashboard
   - Expected: Campaign shows "Running" (not paused)
   - Expected: Quota reset to 0/40
   - Expected: Campaign starts sending next batch

4. **Verify Firestore:**
   ```
   campaigns/{campaignId}
   - paused: false
   - pauseType: null
   - pauseReason: null
   - resumedAt: {timestamp}
   - autoResumedBy: "cron"
   ```

#### Step 6: Test Scenario 4 - Multi-Day Completion

1. **Create Large Campaign:**
   - 200-300 recipients
   - Will take 5-8 days at 40/day

2. **Monitor Daily:**
   - Day 1: 40 sent, pauses
   - Day 2 (after midnight): Resumes, sends 40 more, pauses
   - Day 3: Resumes, sends 40 more, pauses
   - ...continues until complete

3. **Verify Completion:**
   - Expected: All recipients eventually receive emails
   - Expected: Campaign status changes to "Completed"
   - Expected: No manual intervention required

---

## 🐛 Troubleshooting

### Issue 1: Tests Fail with "Backend server not running"

**Symptom:** Test suite shows "ECONNREFUSED" errors

**Solution:**
```bash
# Start backend server first
cd _ref/fan-creator-backend-main/backend
node server.js

# In another terminal, run tests
npm run test:quota
```

### Issue 2: Firestore Index Error

**Symptom:** Cron endpoint returns "requires an index" error

**Solution:**
```bash
# Deploy Firestore index
firebase deploy --only firestore:indexes

# Wait 2-5 minutes for creation
# Check Firebase Console → Firestore → Indexes
```

### Issue 3: Cron Endpoint Returns 401

**Symptom:** Cron call returns "Invalid cron secret"

**Solution:**
```bash
# Option 1: Remove cron secret requirement (for testing)
# Comment out lines 250-254 in server.js

# Option 2: Set correct secret
heroku config:set CRON_SECRET=your-secret --app automated-fan-creator-backend

# Update cron-job.org header: x-cron-secret: your-secret
```

### Issue 4: Campaign Doesn't Pause at 40/40

**Symptom:** Campaign sends 41+ emails in one day

**Solution:**
```bash
# Check quota counter in Firestore
# emailQuotas/{gmailAccount}/daily/{YYYY-MM-DD}

# If missing, quota counter may not be incrementing
# Check backend logs for quota counter errors
heroku logs --tail --app automated-fan-creator-backend | grep Quota
```

### Issue 5: Campaign Doesn't Resume at Midnight

**Symptom:** Paused campaigns stay paused after midnight

**Possible Causes:**
1. Cron job not running
2. Quota not actually reset
3. pauseType field missing

**Solution:**
```bash
# 1. Check cron-job.org execution history
# 2. Manually trigger cron:
curl -X POST https://automated-fan-creator-backend.herokuapp.com/api/cron/resume-campaigns

# 3. Check campaign pauseType in Firestore
# Should be: pauseType: "quota"
# Not: pauseType: null or undefined

# 4. Check quota counter reset
# emailQuotas/{gmailAccount}/daily/{TODAY}
# Should show emailsSent: 0 for new day
```

---

## ✅ Success Criteria

After testing, verify all of these are true:

- [ ] ✅ Test suite passes all 4 tests with 0 failures
- [ ] ✅ Campaigns pause at exactly 40/40 (no violations)
- [ ] ✅ Paused campaigns have `pauseType: "quota"` in Firestore
- [ ] ✅ Payment with full quota pauses immediately (0 emails sent)
- [ ] ✅ Cron endpoint returns 200 and resumes campaigns
- [ ] ✅ Campaigns resume automatically at midnight
- [ ] ✅ Multi-day campaigns complete without manual intervention
- [ ] ✅ No errors in Heroku logs related to quota management
- [ ] ✅ Firestore index is created and active

---

## 📊 Monitoring & Validation

### Key Metrics to Monitor

1. **Quota Violations:** Should be **0**
   - Check: `emailQuotas` collection
   - Verify: No Gmail has > 40 emails in one day

2. **Stuck Campaigns:** Should be **0**
   - Check: Campaigns with `paused: true` for > 24 hours
   - Verify: All have `autoResumedBy: "cron"` field

3. **Cron Success Rate:** Should be **100%**
   - Check: cron-job.org execution history
   - Verify: All runs return 200 status

4. **Campaign Completion Rate:** Should be **100%**
   - Check: Multi-day campaigns
   - Verify: All eventually reach "Completed" status

### Firestore Queries for Monitoring

**Find Stuck Campaigns:**
```javascript
// Run in Firebase Console
db.collection('campaigns')
  .where('paused', '==', true)
  .where('pauseType', '==', 'quota')
  .where('pausedAt', '<', new Date(Date.now() - 86400000)) // 24 hours ago
  .get()
```

**Check Quota Violations:**
```javascript
// Run in Firebase Console
db.collection('emailQuotas')
  .where('emailsSent', '>', 40)
  .get()
```

---

## 🎉 Testing Complete Checklist

Once all tests pass, confirm:

- [x] ✅ Automated test suite passes
- [x] ✅ Manual API tests work
- [ ] ✅ Production testing complete
- [ ] ✅ All success criteria met
- [ ] ✅ Monitoring in place
- [ ] ✅ Documentation reviewed
- [ ] ✅ Team notified

**Status:** READY FOR PRODUCTION DEPLOYMENT ✅

---

**Guide Version:** 1.0  
**Last Updated:** October 31, 2025  
**Next Review:** After 7 days of production monitoring

