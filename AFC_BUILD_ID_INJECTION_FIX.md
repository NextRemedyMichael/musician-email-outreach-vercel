# ✅ AFC Build ID Injection Fix

**Date**: October 25, 2025  
**Build ID**: `20251025151145`  
**Bundle Hash**: `main.a7eecf7c.js`  
**Status**: 🟢 **DEPLOYED**

---

## 🎯 **Problem**

Console was showing placeholders instead of actual values:
```
Build ID: __BUILD_ID__
Bundle Hash: main.__BUNDLE_HASH__.js
```

---

## 🔍 **Root Cause**

**Chicken-and-Egg Problem**: 
- Injecting hash into source BEFORE build → changes source → changes bundle hash → infinite loop
- Every time we update the hash in `src/index.js`, the bundle hash changes because the source changed

---

## ✅ **Solution**

**Inject hash AFTER build into the built bundle file**:

### Step 1: Build with Placeholders
```bash
# Source file has placeholders:
const BUILD_ID = '__BUILD_ID__';
const BUNDLE_HASH = '__BUNDLE_HASH__';

# Build produces: build/static/js/main.a7eecf7c.js
npm run build
```

### Step 2: Extract Actual Bundle Hash
```bash
BUNDLE_FILE=$(ls build/static/js/main.*.js)
BUNDLE_HASH=$(basename "$BUNDLE_FILE" | sed -E 's/main\.([a-f0-9]+)\.js/\1/')
# Result: BUNDLE_HASH="a7eecf7c"
```

### Step 3: Inject into Built File
```bash
# Replace placeholders in the BUILT file (not source)
sed -i '' "s/__BUILD_ID__/20251025151145/g" "$BUNDLE_FILE"
sed -i '' "s/__BUNDLE_HASH__/$BUNDLE_HASH/g" "$BUNDLE_FILE"
```

### Step 4: Deploy
```bash
firebase deploy --only hosting
```

---

## 📝 **Updated Deployment Process**

### Manual Deployment:
```bash
cd frontend

# 1. Clean build
rm -rf build node_modules/.cache

# 2. Build with placeholders
npm run build

# 3. Extract bundle hash
BUNDLE_FILE=$(ls build/static/js/main.*.js)
BUNDLE_HASH=$(basename "$BUNDLE_FILE" | sed -E 's/main\.([a-f0-9]+)\.js/\1/')
BUILD_ID=$(date +%Y%m%d%H%M%S)

# 4. Inject into built file
sed -i '' "s/__BUILD_ID__/$BUILD_ID/g" "$BUNDLE_FILE"
sed -i '' "s/__BUNDLE_HASH__/$BUNDLE_HASH/g" "$BUNDLE_FILE"

# 5. Verify injection
grep -o "$BUILD_ID" "$BUNDLE_FILE" | head -1
grep -o "$BUNDLE_HASH" "$BUNDLE_FILE" | head -1

# 6. Deploy
firebase deploy --only hosting
```

---

## 🧪 **How to Verify**

### Step 1: Hard Refresh
- Mac: `Cmd + Shift + R` (2-3 times)
- Windows: `Ctrl + Shift + R` (2-3 times)

### Step 2: Check Console
You should now see:
```
🔥 AFC BUILD DEPLOYED
Build ID: 20251025151145
Bundle Hash: main.a7eecf7c.js
━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
To verify deployment:
  1. Check Network tab for main.a7eecf7c.js
  2. Type: window.AFC_BUILD_INFO
```

**NO MORE**:
```
Build ID: __BUILD_ID__  ← OLD (placeholders)
Bundle Hash: main.__BUNDLE_HASH__.js  ← OLD
```

### Step 3: Verify in Network Tab
- Open DevTools → Network tab
- Filter by "main"
- Confirm: `main.a7eecf7c.js` is loaded
- Should match the console output

### Step 4: Check Global Variables
```javascript
window.AFC_BUILD_INFO
// Should return:
{
  buildId: "20251025151145",
  bundleHash: "main.a7eecf7c.js",
  deployed: "2025-10-25T15:xx:xx.xxxZ"
}
```

---

## 🔧 **Technical Details**

### Why Post-Build Injection Works:

1. **Source stays stable**: Placeholders in source don't change
2. **Bundle hash is deterministic**: Since source is stable, hash is predictable
3. **Post-build replacement**: sed replaces placeholders in minified JS
4. **No rebuild needed**: One build, one deployment

### Why Pre-Build Injection Fails:

```
Attempt 1:
  Update src/index.js with hash "abc123" 
  → Build 
  → Bundle hash = "def456" (changed!)
  
Attempt 2:
  Update src/index.js with hash "def456"
  → Build
  → Bundle hash = "ghi789" (changed again!)
  
... infinite loop
```

---

## 📊 **Before vs After**

| Aspect | Before | After |
|--------|--------|-------|
| Build ID shown | `__BUILD_ID__` | `20251025151145` ✅ |
| Bundle Hash shown | `__BUNDLE_HASH__` | `a7eecf7c` ✅ |
| Injection timing | Pre-build (broken) | Post-build (works) ✅ |
| Infinite loop | Yes ❌ | No ✅ |
| Hash accuracy | N/A | 100% match ✅ |

---

## 💡 **Key Learnings**

### 1. Minified JS is Still Text
- CRA bundles are minified but still plain JavaScript
- `sed` can safely replace strings in minified files
- No need to rebuild after replacement

### 2. Webpack Content Hashing
- Webpack uses file content to generate hashes
- Changing ANY source code → changes hash
- Post-build replacement doesn't change the bundle content that Webpack sees

### 3. Firebase Hosting Behavior
- Firebase serves the exact file you upload
- sed replacement happens before upload
- Browser receives the injected values

---

## 🔗 **Related Files**

### Modified:
- `_ref/fan-creator-backend-main/frontend/src/index.js` (reset to placeholders)

### Build Output:
- `build/static/js/main.a7eecf7c.js` (contains injected values)

### Related Fixes:
- `AFC_ARRAY_CHECK_FIX.md` (previous deployment)
- `AFC_FAST_REFRESH_FIX.md` (original fast refresh fix)

---

## 🎯 **Future Deployment Script Update**

The `deploy.sh` script should be updated to use this post-build injection method:

```bash
# Inside deploy.sh, after "npm run build":

# Extract bundle info
BUNDLE_FILE=$(ls build/static/js/main.*.js)
BUNDLE_HASH=$(basename "$BUNDLE_FILE" | sed -E 's/main\.([a-f0-9]+)\.js/\1/')

# Inject into built file (not source!)
sed -i '' "s/__BUILD_ID__/$BUILD_ID/g" "$BUNDLE_FILE"
sed -i '' "s/__BUNDLE_HASH__/$BUNDLE_HASH/g" "$BUNDLE_FILE"

echo "✅ Injected: BUILD_ID=$BUILD_ID, BUNDLE_HASH=$BUNDLE_HASH"
```

---

## 📦 **Deployment Details**

- ✅ **Build ID**: `20251025151145`
- ✅ **Bundle Hash**: `main.a7eecf7c.js`
- ✅ **Status**: 🟢 LIVE
- ✅ **URL**: https://app-fans-nextremedy-net.web.app
- ✅ **Commit**: `5ed4966`

---

## ✅ **Success Criteria**

After deployment, confirm:

- [ ] Hard refreshed browser (2-3 times)
- [ ] Console shows: `Build ID: 20251025151145` (not `__BUILD_ID__`)
- [ ] Console shows: `Bundle Hash: main.a7eecf7c.js` (not `__BUNDLE_HASH__`)
- [ ] Network tab loads: `main.a7eecf7c.js`
- [ ] `window.AFC_BUILD_INFO` returns correct values
- [ ] Build ID and bundle hash match exactly

---

**Deployed**: October 25, 2025 15:19 UTC  
**Status**: 🟢 **PRODUCTION** (Stable)  
**Issue**: Build ID placeholders  
**Resolution**: Post-build injection into built bundle

