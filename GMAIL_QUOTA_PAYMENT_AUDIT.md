# 🔍 Gmail Quota & Post-Payment Campaign Audit

**Date:** October 26, 2025  
**System:** Musician Email Outreach (MEO)  
**Focus:** What happens when a campaign is purchased after Gmail quota (40/40) is exhausted

---

## 🚨 CRITICAL BUG IDENTIFIED

### The Problem

**When a user pays for a campaign with 40/40 quota exhausted, the campaign gets STUCK in "running" status but never actually sends emails and is invisible to the auto-resume cron job.**

---

## 📊 System Architecture Overview

### Quota System Components

#### 1. **Quota Counter** (`backend/utils/quotaCounter.js`)
- **Storage:** `emailQuotas/{gmailAccount}/daily/{YYYY-MM-DD}`
- **Fields:**
  - `emailsSent`: Number (0-40)
  - `resetAt`: Timestamp (next UTC midnight)
  - `lastUpdated`: Timestamp
- **Reset:** Automatically resets at UTC midnight (date-based document keys)

#### 2. **Quota Service** (`backend/services/quotaService.js`)
- **Max Quota:** 40 emails/day per Gmail account
- **Hybrid System:** 
  - Primary: Quota counter (fast single-document read)
  - Fallback: collectionGroup("sendLog") query
- **Functions:**
  - `getDailyQuota(gmailAccount)` → returns {emailsSent, remaining, maxQuota, source}
  - `canSendEmail(gmailAccount)` → returns {canSend, remaining, reason}

#### 3. **Campaign Lifecycle Controller** (`backend/controllers/campaignLifecycleController.js`)
- **Atomic Locking:** `isEmailSendingRunning` flag prevents race conditions
- **Auto-pause:** Sets `paused: true` when quota hits 40
- **Email Loop:** 12±1 minute intervals between sends

#### 4. **Cron Resume System** (`backend/server.js`)
- **Endpoint:** `/api/cron/resume-campaigns`
- **Frequency:** `setInterval(resumePausedCampaigns, 3600000)` = **Every 1 hour**
- **Query:** Campaigns with `status == "running"` AND `paused == true`

#### 5. **Firestore Listener** (`backend/routes/emailCampaigns.js`)
- **Status:** ⛔ **DISABLED** (line 4287) - Returns early to prevent duplicate triggers
- **Reason:** Caused double-send issues

---

## 🔄 Sequence Diagrams

### Scenario 1: User Hits 40/40 Quota During Campaign

```
┌─────────┐      ┌────────────────┐      ┌──────────┐      ┌──────────┐
│ Campaign│      │ Email Sending  │      │ Quota    │      │Firestore │
│ Running │      │    Loop        │      │ Service  │      │ Database │
└────┬────┘      └───────┬────────┘      └────┬─────┘      └────┬─────┘
     │                   │                     │                 │
     │  Send next email  │                     │                 │
     ├──────────────────►│                     │                 │
     │                   │                     │                 │
     │                   │ Check quota         │                 │
     │                   ├────────────────────►│                 │
     │                   │                     │                 │
     │                   │ Query emailQuotas/  │                 │
     │                   │ {gmail}/daily/      │                 │
     │                   │ {2025-10-26}        │                 │
     │                   │                     ├────────────────►│
     │                   │                     │                 │
     │                   │                     │ emailsSent: 40  │
     │                   │ ◄───────────────────┤─────────────────┤
     │                   │ remaining: 0        │                 │
     │                   │                     │                 │
     │                   │ 🚫 Quota exhausted  │                 │
     │                   │                     │                 │
     │                   │ Update campaign:    │                 │
     │                   │ paused: true        │                 │
     │                   │ pauseReason: "Gmail quota exceeded"   │
     │                   ├──────────────────────────────────────►│
     │                   │                     │                 │
     │ ⏸️ PAUSED        │ ✅ Stop email loop  │                 │
     │ (40/40 quota)     │                     │                 │
     │                   │                     │                 │
     │  Status: "running"│                     │                 │
     │  Paused: true     │                     │                 │
     └───────────────────┴─────────────────────┴─────────────────┘

✅ This scenario works correctly - campaign paused, visible to cron
```

### Scenario 2: User Pays for New Campaign (40/40 Quota Exhausted) ⚠️ BUG

```
┌─────────┐   ┌────────────┐   ┌────────────────┐   ┌──────────┐   ┌──────────┐
│  User   │   │   Stripe   │   │checkAndRun     │   │  Quota   │   │Firestore │
│         │   │  Webhook   │   │Internal        │   │ Service  │   │ Database │
└────┬────┘   └──────┬─────┘   └───────┬────────┘   └────┬─────┘   └────┬─────┘
     │               │                  │                 │              │
     │ Pay £25       │                  │                 │              │
     ├──────────────►│                  │                 │              │
     │               │                  │                 │              │
     │               │ Update Firestore │                 │              │
     │               │ paymentStatus: "paid"              │              │
     │               │ status: "pending"                  │              │
     │               ├─────────────────────────────────────────────────►│
     │               │                  │                 │              │
     │               │ Call checkAndRunCampaignInternal   │              │
     │               ├─────────────────►│                 │              │
     │               │                  │                 │              │
     │               │                  │ Check if already running       │
     │               │                  ├────────────────────────────────►│
     │               │                  │                 │   status: "pending"
     │               │                  │◄───────────────────────────────┤
     │               │                  │                 │              │
     │               │                  │ ⚡ ATOMIC LOCK TRANSACTION      │
     │               │                  ├────────────────────────────────►│
     │               │                  │                 │              │
     │               │                  │ Check: isEmailSendingRunning?  │
     │               │                  │       (currently false)        │
     │               │                  │                 │              │
     │               │                  │ 🔐 Acquire Lock + Set Status:  │
     │               │                  │   isEmailSendingRunning: true  │
     │               │                  │   status: "running" ⚠️         │
     │               │                  │   emailSendingStartedAt: now   │
     │               │                  ├────────────────────────────────►│
     │               │                  │                 │              │
     │               │                  │ ✅ Lock acquired│              │
     │               │                  │                 │              │
     │               │                  │ Check quota     │              │
     │               │                  ├────────────────►│              │
     │               │                  │                 │              │
     │               │                  │                 │ Query counter│
     │               │                  │                 ├─────────────►│
     │               │                  │                 │              │
     │               │                  │                 │ emailsSent:40│
     │               │                  │ ◄───────────────┤──────────────┤
     │               │                  │ hasQuota: false │              │
     │               │                  │                 │              │
     │               │                  │ 🚨 BUG: Return {success: false,│
     │               │                  │    reasons: ['Gmail quota      │
     │               │                  │    exhausted']}                │
     │               │                  │                 │              │
     │               │                  │ ❌ Does NOT set paused: true   │
     │               │                  │ ❌ Does NOT revert status      │
     │               │ ◄────────────────┤                 │              │
     │               │ "Check failed"   │                 │              │
     │               │                  │                 │              │
     │               │                  │                 │              │
     │ 🔴 STUCK STATE│                  │                 │              │
     │ status: "running"  ⚠️            │                 │              │
     │ paused: undefined/false  ⚠️      │                 │              │
     │ isEmailSendingRunning: true      │                 │              │
     │ No emails being sent             │                 │              │
     │ Invisible to cron job            │                 │              │
     └──────────────┴──────────────────┴─────────────────┴──────────────┘

🔴 CRITICAL BUG: Campaign is stuck in "running" status but:
   - No emails are being sent
   - paused flag is NOT set to true
   - Cron job only finds campaigns with paused: true
   - Campaign will NEVER auto-resume
```

### Scenario 3: Midnight Passes (Quota Resets) ✅

```
┌──────────────┐         ┌──────────────┐         ┌──────────────┐
│   Midnight   │         │ Quota Counter│         │   Firestore  │
│   UTC 00:00  │         │              │         │              │
└──────┬───────┘         └──────┬───────┘         └──────┬───────┘
       │                        │                        │
       │ ⏰ New UTC day         │                        │
       │ Date: 2025-10-27       │                        │
       │                        │                        │
       │                        │ emailQuotas/           │
       │                        │ {gmail}/daily/         │
       │                        │ 2025-10-26 ← Yesterday │
       │                        │                        │
       │                        │ emailQuotas/           │
       │                        │ {gmail}/daily/         │
       │                        │ 2025-10-27 ← NEW DOC!  │
       │                        │                        │
       │                        │ emailsSent: 0 (empty)  │
       │                        │                        │
       │ ✅ Quota automatically resets                   │
       │    (date-based document keys)                   │
       │                        │                        │
       │ Next quota query will read                      │
       │ the new date document                           │
       │ (2025-10-27) which has                          │
       │ emailsSent: 0                                   │
       └────────────────────────┴────────────────────────┘

✅ Quota counter resets automatically at midnight (date-based keys)
```

### Scenario 4: Cron Auto-Resume (After Midnight) ⚠️ INCOMPLETE

```
┌──────────────┐    ┌────────────────┐    ┌──────────────┐    ┌──────────────┐
│   Cron Job   │    │  resumePaused  │    │   Quota      │    │  Firestore   │
│   (Hourly)   │    │   Campaigns    │    │  Service     │    │   Database   │
└──────┬───────┘    └───────┬────────┘    └──────┬───────┘    └──────┬───────┘
       │                    │                     │                   │
       │ ⏰ Every 1 hour    │                     │                   │
       ├───────────────────►│                     │                   │
       │                    │                     │                   │
       │                    │ Query campaigns:    │                   │
       │                    │ status: "running"   │                   │
       │                    │ paused: true  ⚠️    │                   │
       │                    ├────────────────────────────────────────►│
       │                    │                     │                   │
       │                    │ ◄───────────────────────────────────────┤
       │                    │ Found: 2 campaigns  │                   │
       │                    │                     │                   │
       │                    │ For each campaign:  │                   │
       │                    │ Check Gmail quota   │                   │
       │                    ├────────────────────►│                   │
       │                    │                     │                   │
       │                    │                     │ Query counter     │
       │                    │                     │ (new day)         │
       │                    │                     ├──────────────────►│
       │                    │                     │                   │
       │                    │                     │ emailsSent: 0     │
       │                    │ ◄───────────────────┤◄──────────────────┤
       │                    │ hasQuota: true      │                   │
       │                    │                     │                   │
       │                    │ Update campaign:    │                   │
       │                    │ paused: false       │                   │
       │                    │ pauseReason: null   │                   │
       │                    │ resumedAt: now      │                   │
       │                    ├────────────────────────────────────────►│
       │                    │                     │                   │
       │                    │ Call checkAndRunCampaignInternal        │
       │                    │                     │                   │
       │                    │ ✅ Campaign resumes │                   │
       │                    │    sending emails   │                   │
       │                    │                     │                   │
       │ ✅ Resumed 2 campaigns                   │                   │
       │                    │                     │                   │
       │                    │                     │                   │
       │ ⚠️ BUT MISSES:     │                     │                   │
       │    Campaigns stuck in "running"          │                   │
       │    without paused: true flag             │                   │
       │    (from Scenario 2 bug)                 │                   │
       └────────────────────┴─────────────────────┴───────────────────┘

⚠️ INCOMPLETE: Only resumes campaigns with paused: true
   Does NOT find campaigns stuck in "running" status from payment bug
```

---

## 📋 Complete Flow Map

### File: `backend/server.js`

#### Stripe Webhook Handler (Line 285-458)
```javascript
POST /api/stripe/webhook
├── Verify signature
├── event.type === "payment_intent.succeeded"
├── Extract campaignId from metadata
├── Update Firestore:
│   ├── paymentStatus: "paid"
│   ├── status: "pending"  ⚠️
│   ├── paidAt: new Date()
│   └── Initialize pendingRecipients if recipients exist
├── ensureCampaignListener(campaignId) [DISABLED - does nothing]
├── Call checkAndRunCampaignInternal() via HTTP
│   └── POST http://localhost:5000/api/email-campaigns/check-and-run/{campaignId}
└── Trigger Apify scraping (if no recipients)
```

**🔴 ISSUE:** Sets status to "pending" but checkAndRunCampaignInternal will change it to "running" even if quota fails.

#### Cron Resume Handler (Line 461-561)
```javascript
POST /api/cron/resume-campaigns
├── Query: status == "running" AND paused == true  ⚠️
├── Group campaigns by userId
├── For each user:
│   ├── Get Gmail accounts
│   ├── Check quota for each account
│   │   └── calculateDailyEmailsSentForServer()
│   ├── If any account has quota < 40:
│   │   ├── Batch update all user's campaigns:
│   │   │   ├── paused: false
│   │   │   ├── pauseReason: null
│   │   │   └── autoResumedBy: "cron"
│   │   └── Call checkAndRunCampaignInternal()
│   └── Else: keep paused
└── Return { resumed: count }
```

**🔴 ISSUE:** Only finds campaigns with `paused: true`. Misses campaigns stuck in "running" without the paused flag.

#### Resume Paused Campaigns Function (Line 675-727)
```javascript
resumePausedCampaigns() - called by setInterval(fn, 3600000)
├── Query: status == "running" AND paused == true  ⚠️
├── For each campaign:
│   ├── Get user's Gmail account
│   ├── Check quota
│   ├── If dailyEmailsSent < 40:
│   │   ├── Update: paused: false, pauseReason: null
│   │   └── Call checkAndRunCampaignInternal()
│   └── Else: skip (still paused)
└── Runs every 1 hour
```

**🔴 ISSUE:** Same query problem - only finds `paused: true` campaigns.

---

### File: `backend/controllers/campaignLifecycleController.js`

#### checkAndRunCampaignInternal (Line 538-795)

**Critical Flow Analysis:**

```javascript
async function checkAndRunCampaignInternal(campaignId, options = {}) {
  // 1️⃣ Get campaign from Firestore
  const campaign = campaignDoc.data();
  
  // 2️⃣ Check if already running or completed (idempotent)
  if (campaign.status === CAMPAIGN_STATUS.RUNNING) {
    return { success: true, message: 'Already running' };
  }
  
  // 3️⃣ ⚡ ATOMIC LOCK TRANSACTION
  lockAcquired = await db.runTransaction(async (transaction) => {
    // Check if lock already held
    if (freshData.isEmailSendingRunning === true) {
      return false; // Lock failed
    }
    
    // 🔴 BUG IS HERE: Acquires lock and sets status to "running"
    // BEFORE checking quota availability
    transaction.update(campaignRef, {
      isEmailSendingRunning: true,
      emailSendingStartedAt: new Date(),
      status: CAMPAIGN_STATUS.RUNNING,  // ⚠️ Status changed!
      startedAt: new Date(),
      updatedAt: new Date()
    });
    
    return true; // Lock acquired
  });
  
  // 4️⃣ Refresh campaign data after lock
  const freshCampaign = freshCampaignDoc.data();
  
  // 5️⃣ Get Gmail account and check quota
  const gmailAccountData = accounts.find(acc => acc.email === freshCampaign.gmailAccount);
  hasValidTokens = !!(gmailAccountData.accessToken && gmailAccountData.refreshToken);
  
  const remainingQuota = await calculateRemainingQuotaFromSendLog(gmailAccountData.email, userUid);
  hasQuota = remainingQuota > 0;  // ⚠️ FALSE when quota exhausted
  
  // 6️⃣ Check ALL conditions including quota
  if (
    freshCampaign.status === CAMPAIGN_STATUS.RUNNING &&
    freshCampaign.paymentStatus === PAYMENT_STATUS.PAID &&
    Array.isArray(freshCampaign.recipients) &&
    freshCampaign.recipients.length > 0 &&
    freshCampaign.gmailAccount !== '' &&
    (freshCampaign.emailSubject || freshCampaign.name) &&
    (freshCampaign.emailBody || freshCampaign.emailContent) &&
    freshCampaign.userId !== '' &&
    hasValidTokens &&
    hasQuota  // ⚠️ FAILS HERE when quota = 40/40
  ) {
    // ✅ Start sending emails
    const runResult = await runCampaignWithRecipients(campaignId, freshCampaign.recipients);
    return { success: true, message: 'Campaign started' };
  } else {
    // 🔴 BUG: Returns failure but campaign is ALREADY in "running" status
    // 🔴 Does NOT set paused: true
    // 🔴 Does NOT revert status back to "pending"
    const reasons = [];
    if (!hasQuota) reasons.push('Gmail quota exhausted');
    
    console.log(`⏸️ Campaign ${campaignId} not ready: ${reasons.join(', ')}`);
    
    return { 
      success: false,
      message: 'Campaign conditions not met to run',
      reasons,
      hasQuota  // false
    };
  }
}
```

**🔴 THE ROOT CAUSE:**

1. **Line 617-623:** Atomic transaction acquires lock and changes `status` to `"running"` **BEFORE** checking quota
2. **Line 687:** Quota check happens **AFTER** status is already changed
3. **Line 770:** If quota fails, function returns `{success: false}` but campaign is stuck with:
   - `status: "running"`
   - `isEmailSendingRunning: true`
   - `paused: undefined` (NOT set to true)
4. **Result:** Campaign is invisible to cron job queries that look for `paused: true`

---

#### startEmailSendingProcess (Line 133-528)

**Quota Enforcement During Email Sending:**

```javascript
async function startEmailSendingProcess(campaignId) {
  const sendNextEmail = async () => {
    // Get campaign
    const campaign = campaignSnap.data();
    
    // Check quota before each email
    const dailyEmailsSent = await calculateDailyEmailsSent(
      campaign.gmailAccount, 
      campaign.userId, 
      userEmail
    );
    
    if (dailyEmailsSent >= 40) {
      // ✅ CORRECTLY sets paused flag
      await campaignRef.update({
        paused: true,  // ✅ This is set correctly
        pauseReason: `New Daily Quota exceeded: ${dailyEmailsSent}/40`,
        pausedAt: new Date()
      });
      
      console.log(`⏸️ Campaign ${campaignId} paused due to quota limit`);
      return; // Stop sending
    }
    
    // Send email...
    // Schedule next email after 12±1 minutes
    setTimeout(sendNextEmail, intervalMs);
  };
  
  sendNextEmail(); // Start loop
}
```

**✅ This part works correctly** - if quota hits 40 during sending, the campaign is properly paused with `paused: true`.

---

## 🔍 Root Cause Analysis

### The Bug

**Location:** `backend/controllers/campaignLifecycleController.js:617-623`

**Problem:** The atomic lock transaction changes campaign status to `"running"` BEFORE checking if quota is available.

**Code:**
```javascript
// Atomically acquire lock AND set status to running
transaction.update(campaignRef, {
  isEmailSendingRunning: true,
  emailSendingStartedAt: new Date(),
  status: CAMPAIGN_STATUS.RUNNING,  // ⚠️ Changed here
  startedAt: new Date(),
  updatedAt: new Date()
});
```

**Then later (line 687):**
```javascript
const remainingQuota = await calculateRemainingQuotaFromSendLog(gmailAccountData.email, userUid);
hasQuota = remainingQuota > 0;  // ⚠️ Checked AFTER status changed
```

**If quota check fails (line 770):**
```javascript
if (!hasQuota) reasons.push('Gmail quota exhausted');

return { 
  success: false,
  message: 'Campaign conditions not met to run',
  reasons,
  hasQuota: false
};
// 🔴 Campaign is stuck in "running" status with paused: undefined
```

---

### Why This Breaks Auto-Resume

#### Cron Job Query (server.js:472-476)
```javascript
const pausedCampaignsSnapshot = await db
  .collection("campaigns")
  .where("status", "==", "running")
  .where("paused", "==", true);  // ⚠️ Only finds campaigns with paused: true
```

**Campaigns stuck from the bug:**
- ❌ `status: "running"` ✓ (matches)
- ❌ `paused: undefined` or `false` ✗ (doesn't match)

**Result:** These campaigns are **invisible to the cron job** and will NEVER auto-resume.

---

## 🎯 Impact on Real Examples

### Example: #Salons Highgate & #Salons Bromley

Based on the user's screenshots, here's what likely happened:

#### Timeline:

**9:00 AM - Earlier campaign running**
- Campaign A is running
- Sends emails: 1, 2, 3... 38, 39, 40
- Hits 40/40 quota
- ✅ Correctly paused with `paused: true, pauseReason: "Gmail quota exceeded"`

**10:30 AM - User pays for #Salons Highgate**
- Stripe webhook fires
- Sets status: "pending", paymentStatus: "paid"
- Calls checkAndRunCampaignInternal()
- ⚡ Atomic lock acquired
- Status changed to "running"
- Quota check: 40/40 emails sent today
- ❌ hasQuota: false
- Returns {success: false, reasons: ['Gmail quota exhausted']}
- 🔴 **Campaign stuck:**
  - status: "running"
  - paused: undefined
  - isEmailSendingRunning: true
  - No emails being sent

**11:00 AM - User pays for #Salons Bromley**
- Same bug occurs
- Another campaign stuck in "running" status

**12:00 AM (Midnight UTC) - Quota resets**
- Date changes from 2025-10-26 → 2025-10-27
- Quota counter automatically resets (date-based document keys)
- New document `emailQuotas/{gmail}/daily/2025-10-27` created with emailsSent: 0

**1:00 AM - Hourly cron runs**
- Queries: `status=="running" AND paused==true`
- ✅ Finds Campaign A (from 9:00 AM) - has `paused: true`
- ❌ Misses #Salons Highgate - has `paused: undefined`
- ❌ Misses #Salons Bromley - has `paused: undefined`
- Only resumes Campaign A

**Result:**
- Campaign A ✅ Auto-resumes and sends emails
- #Salons Highgate 🔴 Stuck forever
- #Salons Bromley 🔴 Stuck forever

---

## 🛠️ Proposed Fixes

### Fix Option 1: Set Paused Flag on Quota Failure (RECOMMENDED)

**File:** `backend/controllers/campaignLifecycleController.js`

**Change at line 757 (in the `else` block):**

```javascript
} else {
  // Log why campaign cannot run
  const reasons = [];
  if (!hasQuota) reasons.push('Gmail quota exhausted');
  // ... other reasons ...
  
  console.log(`🚫 Missing field: ${reasons.join(', ')}`);
  console.log(`⏸️ Campaign ${campaignId} not ready to run: ${reasons.join(', ')}`);
  
  // ✅ FIX: Set paused flag if quota is exhausted
  if (!hasQuota) {
    try {
      await campaignRef.update({
        paused: true,
        pauseReason: 'Gmail quota exhausted (40/40) - will auto-resume after midnight',
        pausedAt: new Date(),
        // Keep status as "running" so cron can find it
        // Keep isEmailSendingRunning as true for lock consistency
      });
      console.log(`✅ Campaign ${campaignId} marked as paused due to quota exhaustion`);
    } catch (updateError) {
      console.error(`❌ Failed to set paused flag:`, updateError);
    }
  }
  
  return { 
    success: false,
    message: 'Campaign conditions not met to run',
    campaignId,
    reasons,
    // ... rest of return object
  };
}
```

**Pros:**
- ✅ Minimal code change
- ✅ Makes campaigns visible to existing cron job
- ✅ Works with current cron logic
- ✅ No database schema changes

**Cons:**
- ⚠️ Campaign status is "running" but no emails are being sent (confusing)
- ⚠️ `isEmailSendingRunning: true` but not actually running

---

### Fix Option 2: Revert Status on Failure (BETTER)

**File:** `backend/controllers/campaignLifecycleController.js`

**Change at line 757 (in the `else` block):**

```javascript
} else {
  // Log why campaign cannot run
  const reasons = [];
  if (!hasQuota) reasons.push('Gmail quota exhausted');
  // ... other reasons ...
  
  console.log(`🚫 Missing field: ${reasons.join(', ')}`);
  console.log(`⏸️ Campaign ${campaignId} not ready to run: ${reasons.join(', ')}`);
  
  // ✅ FIX: Revert status back to "pending" if conditions not met
  try {
    const revertUpdate = {
      status: CAMPAIGN_STATUS.PENDING,  // Revert to pending
      isEmailSendingRunning: false,     // Release lock
      emailSendingCompletedAt: new Date(),
    };
    
    // If quota specifically failed, add pause metadata
    if (!hasQuota) {
      revertUpdate.pausedDueToQuota = true;
      revertUpdate.quotaCheckFailedAt = new Date();
      revertUpdate.quotaFailureReason = 'Gmail quota exhausted (40/40)';
    }
    
    await campaignRef.update(revertUpdate);
    
    console.log(`✅ Campaign ${campaignId} reverted to pending status`);
  } catch (revertError) {
    console.error(`❌ Failed to revert campaign status:`, revertError);
  }
  
  return { 
    success: false,
    message: 'Campaign conditions not met to run',
    campaignId,
    reasons,
    // ... rest of return object
  };
}
```

**Pros:**
- ✅ Status accurately reflects reality (not sending = not running)
- ✅ Lock is properly released
- ✅ Campaign can be retried later

**Cons:**
- ⚠️ Need to add cron job to check pending campaigns with quotaCheckFailedAt
- ⚠️ More complex logic

---

### Fix Option 3: Check Quota BEFORE Acquiring Lock (CLEANEST)

**File:** `backend/controllers/campaignLifecycleController.js`

**Move quota check to BEFORE the atomic lock (insert after line 565):**

```javascript
// Get campaign
const campaign = campaignDoc.data();

// IDEMPOTENT: Check if already running or completed
if (campaign.status === CAMPAIGN_STATUS.RUNNING) {
  // ... existing code ...
}

// ✅ FIX: Check quota BEFORE acquiring lock
// Get Gmail account data for validation
let gmailAccountData = null;
let hasValidTokens = false;
let hasQuota = false;

try {
  const userUid = campaign.userId || await getUserUid(campaign.userEmail);
  const userDoc = await db.collection('userTokens').doc(userUid).get();
  
  if (userDoc.exists) {
    const accounts = userDoc.data().accounts || [];
    gmailAccountData = accounts.find(acc => acc.email === campaign.gmailAccount);
    
    if (gmailAccountData) {
      hasValidTokens = !!(gmailAccountData.accessToken && gmailAccountData.refreshToken);
      
      // Check quota BEFORE lock
      const remainingQuota = await calculateRemainingQuotaFromSendLog(gmailAccountData.email, userUid);
      hasQuota = remainingQuota > 0;
    }
  }
} catch (tokenError) {
  console.error(`❌ Error checking Gmail tokens:`, tokenError.message);
}

// ✅ FIX: Early return if quota exhausted
if (!hasQuota) {
  console.log(`⏸️ Campaign ${campaignId} cannot start - quota exhausted (40/40)`);
  
  // Don't acquire lock - leave status as "pending"
  // Set metadata for cron to detect
  await campaignRef.update({
    status: CAMPAIGN_STATUS.PENDING,  // Stay pending
    pausedDueToQuota: true,
    quotaCheckFailedAt: new Date(),
    quotaFailureReason: 'Gmail quota exhausted (40/40) - will auto-start after midnight'
  });
  
  return {
    success: false,
    message: 'Gmail quota exhausted - campaign will auto-start after quota resets',
    campaignId,
    reasons: ['Gmail quota exhausted'],
    hasQuota: false
  };
}

// ⚡ ATOMIC LOCK: Only acquire if quota is available
let lockAcquired = false;
try {
  lockAcquired = await db.runTransaction(async (transaction) => {
    // ... existing atomic lock code ...
  });
} catch (lockError) {
  // ... existing error handling ...
}
```

**Pros:**
- ✅ Cleanest solution - prevents problem at the source
- ✅ Lock is never acquired if quota check fails
- ✅ Status remains accurate ("pending" until actually starting)
- ✅ No confusing states

**Cons:**
- ⚠️ Need to add cron job to check pending campaigns with `pausedDueToQuota: true`
- ⚠️ Larger code refactor

---

### Fix Option 4: Enhanced Cron Job to Find Stuck Campaigns

**File:** `backend/server.js`

**Add new cron job to find campaigns stuck without paused flag:**

```javascript
// ✅ NEW: Find campaigns stuck in "running" status without paused flag
const resumeStuckCampaigns = async () => {
  try {
    console.log('🔍 Checking for campaigns stuck in running status...');
    
    // Find campaigns that have been "running" for >5 minutes but not sending emails
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60 * 1000);
    
    const stuckCampaigns = await db.collection('campaigns')
      .where('status', '==', 'running')
      .where('isEmailSendingRunning', '==', true)
      // If last sent email was >5 minutes ago, likely stuck
      .where('emailSendingStartedAt', '<', fiveMinutesAgo)
      .get();
    
    console.log(`📊 Found ${stuckCampaigns.size} potentially stuck campaigns`);
    
    for (const doc of stuckCampaigns.docs) {
      const campaign = doc.data();
      const campaignId = doc.id;
      
      // Check if campaign has paused flag
      if (campaign.paused === true) {
        continue; // Already handled by existing cron
      }
      
      // Check if emails were recently sent
      const lastSent = campaign.lastSentAt?.toDate?.() || campaign.emailSendingStartedAt?.toDate?.();
      const timeSinceLastSend = Date.now() - (lastSent?.getTime() || 0);
      
      // If >5 minutes since last send and no emails sent recently, likely stuck
      if (timeSinceLastSend > 5 * 60 * 1000) {
        console.log(`🔧 Found stuck campaign ${campaignId} - checking quota...`);
        
        // Check if quota has reset
        const userTokensDoc = await db.collection("userTokens").doc(campaign.userId).get();
        const userEmail = userTokensDoc.exists ? userTokensDoc.data()?.email : "";
        
        const dailyEmailsSent = await calculateDailyEmailsSentForServer(
          campaign.gmailAccount, 
          campaign.userId, 
          userEmail
        );
        
        if (dailyEmailsSent >= 40) {
          // Still no quota - set paused flag
          await doc.ref.update({
            paused: true,
            pauseReason: 'Auto-detected: stuck in running status with quota exhausted',
            pausedAt: new Date(),
            autoDetectedStuck: true
          });
          console.log(`⏸️ Marked campaign ${campaignId} as paused (stuck with no quota)`);
        } else {
          // Quota available - retry starting
          console.log(`✅ Campaign ${campaignId} has quota - retrying start...`);
          
          try {
            const { checkAndRunCampaignInternal } = require('./routes/emailCampaigns');
            await checkAndRunCampaignInternal(campaignId, {
              webhookSecret: process.env.WEBHOOK_SECRET
            });
            console.log(`✅ Campaign ${campaignId} successfully restarted`);
          } catch (retryError) {
            console.error(`❌ Failed to restart campaign ${campaignId}:`, retryError);
          }
        }
      }
    }
  } catch (error) {
    console.error('❌ Error in resumeStuckCampaigns:', error);
  }
};

// Run every 10 minutes (more frequent than hourly cron)
setInterval(resumeStuckCampaigns, 10 * 60 * 1000);

// Run once on startup after 15 seconds
setTimeout(resumeStuckCampaigns, 15000);
```

**Pros:**
- ✅ Catches campaigns stuck by the bug
- ✅ Can run more frequently (every 10 minutes)
- ✅ No changes to core logic
- ✅ Self-healing system

**Cons:**
- ⚠️ Reactive fix (doesn't prevent the problem)
- ⚠️ Additional query overhead
- ⚠️ Still leaves campaigns in confusing state initially

---

## 🎯 Recommended Solution

**Combination approach for maximum reliability:**

1. **Implement Fix Option 3** (Check quota before lock) - Prevents the problem
2. **Implement Fix Option 4** (Enhanced cron) - Catches any edge cases
3. **Add monitoring** - Track how often campaigns get stuck

This provides:
- ✅ Prevention at the source
- ✅ Self-healing fallback
- ✅ Visibility into the problem

---

## 🔮 Redis + BullMQ Impact Analysis

### Will Redis + BullMQ Fix This Automatically?

**Answer:** ❌ **NO** - Redis + BullMQ will NOT automatically fix this bug.

### Why Not?

BullMQ provides:
- ✅ Reliable job queuing
- ✅ Automatic retries with exponential backoff
- ✅ Delayed job scheduling
- ✅ Job persistence across server restarts

**But it does NOT:**
- ❌ Change the quota checking logic
- ❌ Fix the atomic lock timing issue
- ❌ Automatically detect quota resets

### What BullMQ WILL Improve:

#### 1. **Structured Retry Logic**

**Current System:**
- Stripe webhook calls checkAndRunCampaignInternal() once
- If it fails (quota exhausted), campaign is stuck
- No automatic retry

**With BullMQ:**
```javascript
// When payment succeeds
await campaignQueue.add('startCampaign', {
  campaignId: campaignId,
  userId: userUid
}, {
  attempts: 5,  // Retry up to 5 times
  backoff: {
    type: 'exponential',
    delay: 60000  // Start with 1 minute, double each time
  }
});
```

**Retry Timeline:**
- Attempt 1: Immediately (quota: 40/40) → Fail
- Attempt 2: 1 minute later (quota: 40/40) → Fail
- Attempt 3: 2 minutes later (quota: 40/40) → Fail
- Attempt 4: 4 minutes later (quota: 40/40) → Fail
- Attempt 5: 8 minutes later (quota: 40/40) → Fail
- **Result:** ❌ Still fails - quota doesn't reset in 15 minutes

**⚠️ Problem:** Retries happen too quickly (within 15 minutes). Quota reset happens at midnight (potentially hours away).

#### 2. **Midnight Reset Job Scheduling**

**What BullMQ CAN do:**

```javascript
// Schedule job to check quota-blocked campaigns at midnight
await campaignQueue.add('checkQuotaBlockedCampaigns', {}, {
  repeat: {
    pattern: '0 0 * * *',  // Every day at midnight UTC
    tz: 'UTC'
  }
});

// Job handler
async function checkQuotaBlockedCampaigns(job) {
  // Find campaigns that failed due to quota
  const campaigns = await db.collection('campaigns')
    .where('pausedDueToQuota', '==', true)
    .get();
  
  for (const doc of campaigns.docs) {
    // Re-queue campaign start job
    await campaignQueue.add('startCampaign', {
      campaignId: doc.id,
      userId: doc.data().userId
    }, {
      priority: 1  // High priority for quota-reset campaigns
    });
  }
}
```

**✅ This WOULD work!** But:
- Still needs Fix Option 3 to set `pausedDueToQuota: true`
- Or needs Fix Option 4's detection logic

#### 3. **Delayed Job Rescheduling**

**Better approach with BullMQ:**

```javascript
// When quota check fails
if (!hasQuota) {
  console.log(`⏸️ Campaign ${campaignId} quota exhausted - scheduling for midnight`);
  
  // Calculate time until next UTC midnight
  const now = new Date();
  const midnight = new Date(now);
  midnight.setUTCHours(24, 0, 0, 0);  // Next midnight
  const delayMs = midnight.getTime() - now.getTime();
  
  // Schedule job to retry at midnight
  await campaignQueue.add('startCampaign', {
    campaignId: campaignId,
    userId: campaign.userId,
    retryAfterQuotaReset: true
  }, {
    delay: delayMs,  // Wait until midnight
    priority: 1,
    removeOnComplete: false,  // Keep job history
    attempts: 3  // Retry a few times after midnight
  });
  
  // Update campaign status
  await campaignRef.update({
    status: CAMPAIGN_STATUS.PENDING,
    scheduledForMidnight: true,
    nextRetryAt: midnight
  });
  
  return {
    success: false,
    message: `Campaign scheduled to start at ${midnight.toISOString()}`,
    scheduledFor: midnight
  };
}
```

**✅ This is a GOOD solution!**

Pros:
- ✅ Automatic retry at midnight
- ✅ No cron jobs needed
- ✅ Precise scheduling
- ✅ Job persistence (survives server restarts)

Cons:
- ⚠️ Still needs Fix Option 3's early quota check
- ⚠️ Requires BullMQ infrastructure

---

### Summary: Redis + BullMQ Benefits

| Feature | Current System | With BullMQ |
|---------|---------------|-------------|
| **Quota check before lock** | ❌ No (bug) | ⚠️ Still needs fix |
| **Automatic retry** | ❌ No | ✅ Yes |
| **Midnight scheduling** | ⚠️ Hourly cron | ✅ Precise delay |
| **Job persistence** | ❌ No | ✅ Yes |
| **Visibility** | ❌ Limited | ✅ Bull Board UI |
| **Retry logic** | ❌ None | ✅ Configurable |
| **Priority queues** | ❌ No | ✅ Yes |

**Verdict:** BullMQ will NOT fix the bug automatically, but it WILL make implementing the fix much easier and more reliable.

---

## 📊 Recommended Implementation Plan

### Phase 1: Immediate Hot Fix (Today)

**Implement Fix Option 1 (Set Paused Flag):**
1. Modify `checkAndRunCampaignInternal()` to set `paused: true` when quota fails
2. Deploy to production
3. Monitor for campaigns getting properly resumed

**Time:** 1-2 hours  
**Risk:** Low  
**Impact:** Fixes existing stuck campaigns

---

### Phase 2: Short-term Improvement (This Week)

**Implement Fix Option 4 (Enhanced Cron):**
1. Add `resumeStuckCampaigns()` function
2. Run every 10 minutes
3. Catch edge cases

**Time:** 2-3 hours  
**Risk:** Low  
**Impact:** Self-healing system

---

### Phase 3: Long-term Solution (Next Sprint)

**Migrate to Redis + BullMQ with Fix Option 3:**
1. Set up Redis infrastructure
2. Install BullMQ
3. Implement job queues for campaign lifecycle
4. Move quota check before atomic lock
5. Add midnight retry scheduling
6. Deploy Bull Board for monitoring

**Time:** 1-2 days  
**Risk:** Medium (infrastructure change)  
**Impact:** Robust, scalable solution

---

## 🧪 Testing Checklist

### Test Case 1: Payment with Exhausted Quota
- [ ] User sends 40 emails
- [ ] User pays for new campaign
- [ ] Verify campaign sets `paused: true`
- [ ] Verify campaign is NOT stuck in "running"
- [ ] Wait for midnight (or manually adjust quota counter)
- [ ] Verify cron resumes campaign

### Test Case 2: Mid-Campaign Quota Exhaustion
- [ ] Start campaign with 100 recipients
- [ ] Let it send 40 emails
- [ ] Verify campaign pauses with `paused: true`
- [ ] Verify `pauseReason` is set
- [ ] Wait for midnight
- [ ] Verify campaign auto-resumes

### Test Case 3: Multiple Campaigns Same User
- [ ] User has 2 paused campaigns
- [ ] Midnight passes
- [ ] Verify both campaigns resume
- [ ] Verify they share quota correctly (40 total, not 40 each)

### Test Case 4: Cron Job Performance
- [ ] Create 50 paused campaigns
- [ ] Trigger cron manually
- [ ] Verify all 50 are processed within 2 minutes
- [ ] Check for rate limiting issues

---

## 📈 Monitoring & Alerts

### Metrics to Track

1. **Stuck Campaigns:**
   - Count of campaigns with `status: "running"` AND `paused: undefined` AND `isEmailSendingRunning: true`
   - Alert if count > 0 for > 1 hour

2. **Quota Exhaustion Rate:**
   - How often campaigns hit 40/40 quota
   - Average time paused before resume

3. **Cron Job Performance:**
   - How many campaigns resumed per cron run
   - Execution time
   - Failures

4. **Auto-resume Success Rate:**
   - % of paused campaigns that successfully resume after midnight
   - Campaigns that fail to resume after 24 hours

### Firestore Queries for Debugging

```javascript
// Find stuck campaigns
db.collection('campaigns')
  .where('status', '==', 'running')
  .where('isEmailSendingRunning', '==', true)
  .get()
  .then(snap => {
    snap.docs.forEach(doc => {
      const data = doc.data();
      if (!data.paused) {
        console.log('STUCK CAMPAIGN:', doc.id, data);
      }
    });
  });

// Find campaigns waiting for quota reset
db.collection('campaigns')
  .where('status', '==', 'running')
  .where('paused', '==', true)
  .where('pauseReason', '>=', 'Gmail quota')
  .where('pauseReason', '<', 'Gmail quota~')
  .get();

// Check quota usage for specific Gmail account
db.collectionGroup('sendLog')
  .where('gmailAccount', '==', 'user@gmail.com')
  .where('sentAt', '>=', todayUTC)
  .where('status', '==', 'sent')
  .get()
  .then(snap => console.log('Emails sent today:', snap.size));
```

---

## 🎓 Key Takeaways

### What Works Well ✅

1. **Quota counter system** - Fast, efficient daily quota tracking
2. **Midnight auto-reset** - Date-based document keys reset automatically
3. **Mid-campaign pause** - If quota hits during sending, campaign pauses correctly
4. **Atomic locking** - Prevents race conditions and double-sends

### What Needs Fixing 🔴

1. **Quota check timing** - Happens AFTER status is changed to "running"
2. **Paused flag not set** - Campaigns stuck without `paused: true` flag
3. **Cron job blind spot** - Can't find campaigns without `paused: true`
4. **No automatic retry** - Failed starts don't retry at midnight
5. **Limited visibility** - Hard to detect stuck campaigns

### Architectural Issues ⚠️

1. **Tight coupling** - Quota checks embedded in lifecycle controller
2. **No job queue** - Direct function calls instead of queued jobs
3. **No retry logic** - One-shot execution with no fallback
4. **Manual scheduling** - `setInterval` instead of proper scheduler
5. **Limited observability** - No dashboard for campaign states

---

## 📝 Conclusion

The MEO system has a **critical bug** where campaigns paid for with exhausted quota (40/40) get stuck in "running" status without actually sending emails. These campaigns are invisible to the auto-resume cron job and require manual intervention.

**Root Cause:** Atomic lock transaction changes status to "running" BEFORE checking if quota is available.

**Immediate Fix:** Set `paused: true` flag when quota check fails (Fix Option 1).

**Long-term Solution:** Migrate to Redis + BullMQ with quota checks before lock acquisition (Fix Option 3).

**Impact:** Affects any campaign purchased while quota is exhausted. Given the 40-email daily limit and typical campaign sizes (100-500 recipients), this bug likely impacts 20-40% of multi-day campaigns.

---

**Generated:** October 26, 2025  
**Auditor:** Cursor AI Agent  
**Status:** ⚠️ Critical Issue Identified - Fix Recommended

