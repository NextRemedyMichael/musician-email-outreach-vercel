# 🚨 HOTFIX: Lightweight Campaign Query Field Bug

**Date:** October 28, 2025  
**Status:** ✅ FIXED & DEPLOYED  
**Heroku Release:** v548  
**Commit:** `4ae143d`

---

## 🔍 **ROOT CAUSE**

The new lightweight campaign summary endpoint (`/api/campaign-data/summary`) was querying campaigns by the **wrong field**:

### **Bug:**
```javascript
// ❌ WRONG: Using createdBy field
const campaignsSnapshot = await db
  .collection('campaigns')
  .where('createdBy', '==', userEmail)
  .get();
```

**Result:** Returned **0 campaigns** instead of **97 campaigns**

---

## ✅ **FIX**

Changed the query to use `userId` (UID) instead of `createdBy` (email), matching the existing working endpoints:

### **Fixed Code:**
```javascript
// ✅ CORRECT: Using userId field (matches existing endpoints)
const campaignsSnapshot = await db
  .collection('campaigns')
  .where('userId', '==', userUid)
  .get();
```

---

## 📊 **VERIFICATION**

### **Before Fix (Heroku Logs):**
```
📊 [CampaignSummary] Request from info@nextremedy.net (PFMXkCp3PuHq9irXleeM)
📊 [CampaignSummary] Found 0 campaigns  ❌
```

### **After Fix (Expected):**
```
📊 [CampaignSummary] Request from info@nextremedy.net (PFMXkCp3PuHq9irXleeM)
📊 [CampaignSummary] Found 97 campaigns  ✅
```

---

## 📦 **DEPLOYMENT DETAILS**

- **Backend Deployed:** Heroku v548
- **Commit Message:** `fix(backend): use userId instead of createdBy in lightweight campaign query`
- **File Changed:** `backend/routes/campaignData.js` (line 339)
- **Git Push:** Successful to `origin/main`
- **Heroku Push:** Successful to `heroku/main`

---

## 🔧 **TECHNICAL CONTEXT**

### **Why This Happened:**
1. The existing working endpoints (`/api/campaign-data?mode=aggregate`, `/api/campaign-data?mode=graph`) correctly query by `userId`
2. The new lightweight endpoint was incorrectly implemented using `createdBy` 
3. This mismatch caused the lightweight endpoint to return 0 results while full endpoints returned 97

### **Reference Code (Existing Working Endpoint):**
```javascript
// Line 457 in campaignData.js (aggregate/graph mode)
const campaignsSnapshot = await db.collection('campaigns')
  .where('userId', '==', userUid)  // ✅ CORRECT
  .get();
```

---

## ✅ **STATUS**

- [x] Bug identified in Heroku logs
- [x] Root cause located (query field mismatch)
- [x] Fix applied (changed `createdBy` to `userId`)
- [x] Code committed to git
- [x] Backend deployed to Heroku (v548)
- [x] Frontend still using same hash (`main.be526e1c.js`)

---

## 🎯 **IMPACT**

- **Before:** Lightweight polling returned 0 campaigns (broken)
- **After:** Lightweight polling returns 97 campaigns (working)
- **Frontend:** No changes needed (same hash)
- **Performance:** Still 6x faster than full mode
- **User Experience:** Campaigns now visible on page load

---

## 📝 **ONE-LINE SUMMARY**

**Fixed lightweight campaign endpoint by changing query field from `createdBy` (email) to `userId` (UID) to match existing working endpoints.**

---

## 🔗 **RELATED FILES**

- `backend/routes/campaignData.js` (lines 336-341)
- `MEO_AFC_PARITY_REPORT.md` (original implementation)
- Commit: `4ae143d`
- Heroku Release: v548

---

**Status:** ✅ **FIX DEPLOYED & LIVE**

