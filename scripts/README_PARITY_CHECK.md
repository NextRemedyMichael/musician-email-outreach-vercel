# 🔍 Endpoint Parity Verification Script

**Script**: `verifyEndpointParity.js`  
**Purpose**: Compare `/api/email-campaigns` vs `/api/unified-campaigns`  
**Mode**: Read-only diagnostic (no modifications)

---

## 📋 Prerequisites

1. **Backend running** on `localhost:5000` or production URL
2. **Valid authentication token** (Firebase ID token or JWT)
3. **At least 1 campaign** in the database for your user

---

## 🚀 How to Run

### **Step 1: Get Your Auth Token**

#### Option A: From Browser (Recommended)
1. Open your app in Chrome
2. Open DevTools (F12)
3. Go to Application tab → Storage → Local Storage
4. Find `firebase:authUser:...` or similar
5. Copy the `stsTokenManager.accessToken` value

#### Option B: From Firebase Console
1. Go to Firebase Console → Authentication
2. Click on your test user
3. Copy the UID
4. Use Firebase Admin SDK to generate a custom token (not recommended for testing)

### **Step 2: Set Environment Variables**

```bash
# Required: Your authentication token
export AUTH_TOKEN="your_token_here"

# Optional: API base URL (defaults to localhost:5000)
export API_BASE_URL="https://api.venues.nextremedy.net"
```

### **Step 3: Run the Script**

```bash
cd /path/to/project
node scripts/verifyEndpointParity.js
```

---

## 📊 Expected Output

### **Success Output**
```
🔍 ENDPOINT PARITY VERIFICATION
Comparing /api/email-campaigns vs /api/unified-campaigns

═══════════════════════════════════════════════════════════════════════════════
STEP 1: Fetch campaign lists from both endpoints
═══════════════════════════════════════════════════════════════════════════════
📡 Fetching from /api/email-campaigns (legacy)...
📡 Fetching from /api/unified-campaigns (unified)...
✅ Legacy endpoint returned 15 campaigns
✅ Unified endpoint returned 15 campaigns

═══════════════════════════════════════════════════════════════════════════════
DETAILED COMPARISON: Campaign abc123
═══════════════════════════════════════════════════════════════════════════════
Field                     | Legacy               | Unified              | Match  | Notes
------------------------------------------------------------------------------------------------------------------------
id *                      | abc123               | abc123               | ✅     | Exact match
name *                    | Campaign Name        | Campaign Name        | ✅     | Exact match
status *                  | running              | running              | ✅     | Exact match
progress *                | 10/50                | 10/50                | ✅     | Exact match
totalSent *               | 10                   | 10                   | ✅     | Exact match
sentCount *               | undefined            | 10                   | ⚠️     | Legacy missing
dailyEmailsSent *         | 10                   | 10                   | ✅     | Exact match
gmailAccount *            | user@gmail.com       | user@gmail.com       | ✅     | Exact match
...

* = Critical field

═══════════════════════════════════════════════════════════════════════════════
📊 SUMMARY
═══════════════════════════════════════════════════════════════════════════════
Total fields compared: 38
Matches: 26 (68.4%)
Mismatches: 12 (31.6%)
Critical mismatches: 3

❌ CRITICAL MISMATCHES:
  - name: Legacy has emailSubject fallback, Unified doesn't
  - firstSent: Date diff: Timestamp vs Date format
  - completedAt: Unified null/undefined, Legacy has value

⚠️  Some non-critical fields differ, but all critical fields match
```

### **Error Output**
```
❌ ERROR: AUTH_TOKEN environment variable not set
Usage: AUTH_TOKEN=your_token node scripts/verifyEndpointParity.js
```

---

## 🎯 What the Script Tests

### **Test 1: List Endpoints**
- Compares `GET /api/email-campaigns` vs `GET /api/unified-campaigns`
- Verifies campaign count matches
- Compares first campaign field-by-field

### **Test 2: Single Campaign**
- Compares `GET /api/email-campaigns/:id` vs `GET /api/unified-campaigns/:id`
- Verifies all fields for a specific campaign

### **Test 3: Field Validation**
- Checks data types match
- Verifies timestamp formats
- Validates progress calculations
- Confirms quota calculations

---

## 📝 Interpreting Results

### **✅ Green (Match)**
- Field values are identical
- May show note like "Exact match" or "Match (±1s)"

### **⚠️ Yellow (Non-Critical)**
- Field differs but not critical
- Example: New fields in unified that legacy doesn't have

### **❌ Red (Critical Mismatch)**
- Field differs and is marked as critical
- **Action required**: Fix before activating unified endpoint

---

## 🔧 Troubleshooting

### **"Authentication failed" Error**
```bash
# Check your token is valid
echo $AUTH_TOKEN

# Make sure it starts with "ey" (JWT format)
# Or is a long Firebase ID token

# Try getting a fresh token from browser
```

### **"Connection refused" Error**
```bash
# Make sure backend is running
curl http://localhost:5000/api/health

# Or set production URL
export API_BASE_URL="https://api.venues.nextremedy.net"
```

### **"No campaigns found" Warning**
```bash
# Create a test campaign first
# Or use a different user account that has campaigns
```

### **"Rate limit exceeded" Error**
```bash
# Wait a few minutes and try again
# Or reduce number of requests in script
```

---

## 📊 Understanding Parity Score

| Score | Status | Action |
|-------|--------|--------|
| **95-100%** | ✅ **Excellent** | Ready to activate |
| **85-94%** | ⚠️ **Good** | Minor fixes needed |
| **70-84%** | ⚠️ **Fair** | Several fixes required |
| **<70%** | ❌ **Poor** | Major rework needed |

**Current Score**: ~68.4% (see `PHASE2_PARITY_ANALYSIS.md`)

---

## 🎯 Next Steps After Running

1. **Review output** - Look for ❌ red critical mismatches
2. **Read analysis** - See `PHASE2_PARITY_ANALYSIS.md` for detailed breakdown
3. **Implement fixes** - Fix critical issues in `firestoreService.js`
4. **Re-run script** - Verify fixes resolved issues
5. **Enable flag** - Set `USE_UNIFIED_CAMPAIGNS = true` in `EmailCampaigns.js`
6. **Monitor** - Watch logs for 24 hours after activation

---

## 📁 Related Files

- **Analysis**: `PHASE2_PARITY_ANALYSIS.md` (detailed comparison)
- **Summary**: `PHASE2_PARITY_SUMMARY.md` (executive summary)
- **Script**: `scripts/verifyEndpointParity.js` (this script)
- **Phase 1 Docs**: `PHASE1_UNIFIED_IMPLEMENTATION_COMPLETE.md`

---

**Created**: October 20, 2025  
**Updated**: October 20, 2025  
**Maintainer**: Phase 1 Implementation Team
