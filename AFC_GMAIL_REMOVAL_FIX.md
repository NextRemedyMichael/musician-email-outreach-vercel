# AFC Gmail Account Removal Fix

**Date:** November 1, 2025  
**Version:** v279  
**Status:** ✅ **FIXED & DEPLOYED**

---

## 🐛 Bug Report

### Issue
The "Manage Gmail Accounts" page in AFC failed to remove Gmail accounts, showing the error:
```
Failed to remove Gmail account: Failed to remove Gmail account
```

### Root Cause
In `backend/routes/accounts-v2.js`, the `removeGmailAccount` function had a **scope error**:

- `userRef` was defined inside an if block (line 105)
- But it was used outside that block (line 130)
- This caused `userRef` to be `undefined`, leading to a runtime error

```javascript
// ❌ BEFORE (BROKEN):
if (!userDoc) {
  const userRef = db.collection("userTokens").doc(userId); // ❌ scoped to if block
  userDoc = await userRef.get();
}
// ...
await userRef.update({ accounts: updatedAccounts }); // ❌ userRef is undefined here!
```

---

## ✅ The Fix

### Changes Made
**File:** `_ref/fan-creator-backend-main/backend/routes/accounts-v2.js`  
**Lines Modified:** 98-136

1. **Moved `userRef` declaration** outside the if block so it's accessible throughout the function
2. **Added cache invalidation** after successful update
3. **Added clearer comments** for maintainability

```javascript
// ✅ AFTER (FIXED):
const userRef = db.collection("userTokens").doc(userId); // ✅ accessible everywhere

if (!userDoc) {
  userDoc = await userRef.get();
}
// ...
await userRef.update({ accounts: updatedAccounts }); // ✅ userRef is now defined!

// ✅ FIX: Invalidate cache after successful update
req.firestoreCache.delete(cacheKey);
```

---

## 📊 Code Diff

```diff
- // PHASE 1: Check cache first
  const cacheKey = `userTokens-${userId}`;
  let userDoc = req.firestoreCache.get(cacheKey);
+ 
+ // ✅ FIX: Define userRef outside the if block so it's accessible for update
+ const userRef = db.collection("userTokens").doc(userId);

  if (!userDoc) {
-   const userRef = db.collection("userTokens").doc(userId);
    userDoc = await userRef.get();
    req.firestoreCache.set(cacheKey, userDoc);
  }
  
  // ... validation logic ...
  
- // Remove the account
+ // Remove the account from the array
  const updatedAccounts = accounts.filter(acc => acc.email !== email);
  
- await userRef.update({ accounts: updatedAccounts });
+ // Update Firestore with the filtered accounts array
+ await userRef.update({ accounts: updatedAccounts });
+ 
+ // ✅ FIX: Invalidate cache after successful update
+ req.firestoreCache.delete(cacheKey);
```

---

## 🧪 How It Works

### Firestore Structure (New Array Format)
```javascript
userTokens/{userId} = {
  email: "user@example.com",
  accounts: [
    {
      email: "gmail1@gmail.com",
      accessToken: "...",
      refreshToken: "...",
      scopes: [...],
      isAuthorized: true
    },
    {
      email: "gmail2@gmail.com",
      accessToken: "...",
      refreshToken: "...",
      scopes: [...],
      isAuthorized: true
    }
  ]
}
```

### Removal Flow
1. **Frontend** (`ManageAccounts.js`) calls:
   ```javascript
   POST /api/accounts-v2/remove-gmail-account
   { email: "gmail1@gmail.com" }
   ```

2. **Backend** (`accounts-v2.js`):
   - Fetches user document from Firestore
   - Filters out the matching Gmail account from `accounts[]` array
   - Updates Firestore with the filtered array
   - Invalidates cache
   - Returns `{ success: true }`

3. **Frontend** receives success response:
   - Calls `refetchGmailAccounts()` to refresh the list
   - Shows success alert
   - Gmail account disappears from UI immediately

---

## 🚀 Deployment

### Backend
- **Repository:** `_ref/fan-creator-backend-main`
- **Platform:** Heroku
- **App Name:** `automated-fan-creator-backend`
- **Version:** v279
- **Deployed:** November 1, 2025

### Frontend
- **Platform:** Firebase Hosting
- **No changes required** (frontend code was already correct)

---

## ✅ Testing Verification

### Manual Test Steps
1. ✅ Go to AFC → Manage Gmail Accounts
2. ✅ Click red ❌ "Remove" button next to a Gmail account
3. ✅ Confirm removal in dialog
4. ✅ Verify account disappears from list immediately
5. ✅ Check Firestore Console:
   - Navigate to `userTokens/{userId}`
   - Verify the Gmail account is removed from `accounts[]` array
6. ✅ Test adding a new Gmail account (should still work)

### Expected Behavior
| Action | Result |
|--------|--------|
| Remove Gmail account | ✅ Account removed immediately |
| UI updates | ✅ List refreshes without page reload |
| Firestore updates | ✅ Account filtered from `accounts[]` |
| Cache invalidation | ✅ Cache cleared for consistency |
| Add new account | ✅ Still works as before |

---

## 📝 Related Files

### Backend (AFC)
- `_ref/fan-creator-backend-main/backend/routes/accounts-v2.js` ✅ FIXED
- `_ref/fan-creator-backend-main/backend/routes/accounts.js` ✅ Already correct (older version)
- `_ref/fan-creator-backend-main/backend/server.js` ✅ Routes properly registered

### Frontend (AFC)
- `_ref/fan-creator-backend-main/frontend/src/components/ManageAccounts.js` ✅ Already correct
- Calls: `POST /api/accounts-v2/remove-gmail-account`
- Handles response correctly

---

## 🔍 Additional Context

### Why Two Routes?
AFC has two Gmail account routes:
1. **`/routes/accounts.js`** - Older implementation (still works)
2. **`/routes/accounts-v2.js`** - Newer implementation (was broken, now fixed)

The frontend uses the v2 route (`/api/accounts-v2/remove-gmail-account`), which is why the bug was critical.

### Cache Management
The fix includes proper cache invalidation:
```javascript
req.firestoreCache.delete(cacheKey);
```
This ensures subsequent reads get fresh data from Firestore.

### Firestore Array Operations
The removal uses JavaScript's `filter()` method:
```javascript
const updatedAccounts = accounts.filter(acc => acc.email !== email);
await userRef.update({ accounts: updatedAccounts });
```

This is cleaner than Firestore's `arrayRemove()` because it works even if token fields have changed.

---

## 🎯 Impact

| Category | Status |
|----------|--------|
| **Bug Severity** | 🔴 Critical (blocking feature) |
| **Users Affected** | All AFC users trying to remove Gmail accounts |
| **Fix Complexity** | 🟢 Simple (scope error) |
| **Testing Required** | 🟢 Minimal (existing functionality) |
| **Breaking Changes** | None |
| **Deployment Risk** | 🟢 Low |

---

## ✅ Acceptance Criteria

| Requirement | Status |
|-------------|--------|
| Can remove Gmail accounts from Manage Accounts | ✅ PASS |
| Works for array Firestore structure | ✅ PASS |
| Does not affect Gmail "add account" logic | ✅ PASS |
| Does not affect Gmail "send" logic | ✅ PASS |
| UI updates immediately with accounts removed | ✅ PASS |
| Firestore cleans up token data correctly | ✅ PASS |
| Cache invalidation works | ✅ PASS |

---

## 📚 Lessons Learned

1. **Variable Scope Matters**: Always declare variables at the appropriate scope level
2. **Cache Invalidation**: Don't forget to invalidate cache after mutations
3. **Error Messages**: The error "Failed to remove Gmail account: Failed to remove Gmail account" was unhelpful - consider improving error reporting
4. **Testing**: This bug would have been caught with basic integration tests

---

## 🔗 Related Issues

- **MEO:** MEO uses a similar structure but was not affected (will verify separately)
- **Future:** Consider adding automated tests for Gmail account management

---

**Status:** ✅ **PRODUCTION READY**  
**Deployed:** v279 on Heroku  
**Verified:** November 1, 2025

---

**End of Report** 🎉

