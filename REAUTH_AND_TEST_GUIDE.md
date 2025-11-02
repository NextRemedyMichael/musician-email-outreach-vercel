# 🔐 MEO v586 - Re-Authorization & Live Gmail Test Guide

**Status:** ⚠️ **Awaiting Re-Authorization**  
**Version:** v586  
**Date:** November 1, 2025

---

## 🎯 Objective

Run a complete 3-day live Gmail quota management test for MEO v586 using **re-authorized Gmail accounts** with valid OAuth tokens.

---

## ⚠️ Current Status

```
📊 Token Scan Results:
   • Total Gmail Accounts: 39
   • Valid Tokens (MEO OAuth Client): 0
   • Recently Authorized (Nov 1+): 0
   
❌ Cannot proceed: No compatible OAuth tokens found
```

**Why?** All 39 existing Gmail accounts have tokens issued by a different OAuth client. They are **incompatible** with MEO's current configuration (`1090286457747-...`).

---

## ✅ Solution: Re-Authorize Gmail Accounts

### Step 1: Open MEO Frontend

Navigate to:
```
https://musician-email-outreach-aa0b9.web.app
```

### Step 2: Log In

Use any existing user account (or create a new test account).

### Step 3: Connect Gmail

1. Go to **Settings** → **Connect Gmail**
2. Click **"Connect Gmail Account"**
3. Select a Gmail account from the OAuth popup
4. Click **"Allow"** to grant permissions

### Step 4: Repeat for Second Account

Repeat Step 3 to authorize a **second Gmail account** (must be different from the first).

**Important:** Do NOT use these accounts:
- ❌ `nurture@net2nurture.com`
- ❌ `info@nextremedy.net`

**Recommended Accounts to Re-Authorize:**
- ✅ `ferrerdaniel68945@gmail.com`
- ✅ `fehmitogayuv3497@gmail.com`
- ✅ `discodedj1@gmail.com`
- ✅ `bookingdiscodedj@gmail.com`
- ✅ Any other personal Gmail account

---

## 🚀 Running the Live Test

### Option 1: Automated Script (Recommended)

Once you've re-authorized 2 Gmail accounts, run:

```bash
cd backend
node scripts/run-live-test-with-reauth.js
```

This script will:
1. ✅ Verify you have at least 2 valid tokens
2. ✅ Automatically select the 2 most recent accounts
3. ✅ Run the full 3-day quota test
4. ✅ Output comprehensive validation logs

**Expected Runtime:** ~6 minutes

### Option 2: Manual Verification + Test

If you want to verify tokens first:

```bash
# Step 1: Verify tokens
cd backend
node scripts/verify-reauth-tokens.js

# Step 2: Run test (if verification passes)
node scripts/test-complete-quota-flow-NEW.js
```

---

## 📊 What the Test Validates

| Component | Validation |
|-----------|-----------|
| **Gmail OAuth** | Tokens issued by MEO's OAuth client work |
| **Gmail API Sending** | Real emails sent via `gmail.users.messages.send` |
| **Quota Enforcement** | Campaigns pause at 2/2 (test mode) or 40/40 (production) |
| **Auto-Pause Logic** | Campaigns set `paused: true`, `pauseType: 'quota'` |
| **Cron Resumption** | `/api/cron/resume-campaigns` unpauses at midnight |
| **Multi-Day Flow** | Campaign A: 0→2→4 emails, Campaign B: 2→4→6 emails |
| **Firestore Updates** | All `campaigns`, `emailQuotas`, `sendLog` writes succeed |
| **Edge Cases** | Payment with full quota handled correctly |

---

## ✅ Expected Test Output

### Day 1
```
✅ Campaign A paused due to quota
   Status: running
   Paused: true
   PauseType: quota
   Sent: 0/6

✅ Campaign B sent 2 emails and paused at quota
   Status: running
   Paused: true
   PauseType: quota
   Sent: 2/6
```

### Day 2 (After Cron)
```
✅ Cron resumed 2 paused campaigns
   Campaign A: Sent 2 emails → Paused (2/6 total)
   Campaign B: Sent 2 emails → Paused (4/6 total)
```

### Day 3 (After Cron)
```
✅ Cron resumed 2 paused campaigns
   Campaign A: Sent 2 emails → Paused (4/6 total)
   Campaign B: Sent 2 emails → Completed (6/6 total)
```

### Final Confirmation
```
📨 Gmail send verified via Sent folder check.
✅ All campaigns completed successfully
✅ No quota violations detected
✅ Firestore counters accurate
```

---

## 🔍 Troubleshooting

### "No recently authorized accounts found"

**Cause:** You haven't re-authorized any Gmail accounts yet, or the authorization didn't complete.

**Solution:**
1. Clear browser cache/cookies
2. Re-open MEO frontend: `https://musician-email-outreach-aa0b9.web.app`
3. Try authorizing again
4. Check browser console for errors during OAuth flow

### "invalid_request: Could not determine client ID"

**Cause:** The test picked up an old token instead of a new one.

**Solution:**
1. Check Firestore manually:
   ```
   userTokens/{userId}/accounts[]/createdAt
   ```
2. Ensure the most recent tokens have today's timestamp
3. If not, delete old tokens in Firestore and re-authorize

### "Test failed: Campaign B did not send any emails"

**Cause:** OAuth tokens are still incompatible, or Gmail API quota exhausted.

**Solution:**
1. Verify the accounts used in the test were **freshly authorized**
2. Check Gmail API quota in Google Cloud Console
3. Try different Gmail accounts
4. Run standalone test first:
   ```bash
   node backend/scripts/test-gmail-send.js
   ```

---

## 📝 Post-Test Cleanup

After the test completes, the script automatically:
- ✅ Deletes test campaigns from Firestore
- ✅ Clears quota counters for test accounts
- ✅ Removes `sendLog` entries

**Note:** Real emails sent during the test will remain in Gmail's "Sent" folder.

---

## 🎉 Success Criteria

The test is considered **successful** if:

1. ✅ No `invalid_request` or `403` errors
2. ✅ Campaign A: 0→2→4 emails over 3 days
3. ✅ Campaign B: 2→4→6 emails over 3 days
4. ✅ Both campaigns pause at quota (2 emails)
5. ✅ Cron job resumes campaigns after "midnight" reset
6. ✅ Firestore updates reflect correct state
7. ✅ Gmail "Sent" folder shows all emails

---

## 📞 Support

If issues persist:

1. **Check Heroku Logs:**
   ```bash
   heroku logs --tail --app musician-email-backend
   ```

2. **Check Firestore:**
   - Collection: `campaigns` (check `status`, `paused`, `sentCount`)
   - Collection: `emailQuotas` (check daily counters)
   - Collection: `userTokens` (verify token dates)

3. **Verify OAuth Client:**
   - Google Cloud Console → APIs & Services → Credentials
   - Client ID: `1090286457747-a4btb4shcc1pj8gklciknroqoulhaesu.apps.googleusercontent.com`
   - Redirect URIs:
     - `https://api.venues.nextremedy.net/api/auth/google/callback`
     - `https://musician-email-outreach-aa0b9.web.app/__/auth/handler`

4. **Review Validation Report:**
   - `MEO_V586_FINAL_VALIDATION_REPORT.md`

---

## 🚀 Ready to Test?

1. ✅ Re-authorize 2 Gmail accounts via MEO frontend
2. ✅ Run: `node backend/scripts/run-live-test-with-reauth.js`
3. ✅ Wait ~6 minutes for completion
4. ✅ Verify all success criteria met

**Once this test passes, MEO v586 is fully validated for production deployment.** 🎉

---

**End of Guide**

