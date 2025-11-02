# Phase 3: Quick Start Guide 🚀

## ⚡ 5-Minute Activation Guide

### Step 1: Check Current Status (30 seconds)
```javascript
// Open console on https://next-remedy-musician-outreach.web.app
window.getFeatureFlags()

// Should show all flags = false (legacy mode)
```

### Step 2: Enable Regression Guard (1 minute)
```javascript
window.toggleUnifiedMode('regressionGuard', true)
// Page will reload
// Watch console for parity checks (runs every 5 min)
```

### Step 3: Wait for 3 Consecutive Passes (15 minutes)
Look for these messages:
```
✅ [RegressionGuard] Email Campaigns parity PASSED (1 consecutive)
✅ [RegressionGuard] Analytics parity PASSED (1 consecutive)
✅ [RegressionGuard] Dashboard parity PASSED (1 consecutive)
```

After **3 consecutive passes** (count increments each time):
```
✅ [RegressionGuard] Email Campaigns parity PASSED (3 consecutive)
```

### Step 4: Enable Email Campaigns (1 minute)
```javascript
window.toggleUnifiedMode('emailCampaigns', true)
// Page will reload
// Check console: "📧 [EmailCampaigns] Using UNIFIED data source"
```

**Verify**:
- ✅ Campaigns load correctly
- ✅ Status/Progress/Quota columns display
- ✅ No console errors

**Monitor for 24 hours** before proceeding.

### Step 5: Enable Analytics (Next Day)
```javascript
window.toggleUnifiedMode('analytics', true)
```

**Monitor for 24 hours**.

### Step 6: Enable Dashboard (Day After)
```javascript
window.toggleUnifiedMode('dashboard', true)
```

**Monitor for 48 hours**.

### Step 7: Full Activation (After All Stable)
```javascript
window.toggleUnifiedMode('all', true)
```

---

## 🚨 Emergency Rollback

**Instant disable all**:
```javascript
window.toggleUnifiedMode('all', false)
```

**Disable specific page**:
```javascript
window.toggleUnifiedMode('emailCampaigns', false)
window.toggleUnifiedMode('analytics', false)
window.toggleUnifiedMode('dashboard', false)
```

---

## 📚 Full Documentation

- **Detailed Guide**: `LIVE_VALIDATION_COMPLETE.md`
- **Deployment Summary**: `PHASE3_DEPLOYMENT_COMPLETE.md`
- **Technical Details**: `UNIFIED_DATA_IMPLEMENTATION_COMPLETE.md`

---

## ✅ Current Status

**Deployed**: October 20, 2025  
**Mode**: 🔴 ALL LEGACY (Safe Baseline)  
**Ready for Activation**: ✅ Yes  
**First Step**: Enable regression guard and monitor

---

## 🎯 Key Console Commands

```javascript
// Check flags
window.getFeatureFlags()

// Toggle modes
window.toggleUnifiedMode('regressionGuard', true)
window.toggleUnifiedMode('emailCampaigns', true)
window.toggleUnifiedMode('analytics', true)
window.toggleUnifiedMode('dashboard', true)
window.toggleUnifiedMode('all', true)

// Manual parity checks
window.checkParity.emailCampaigns()
window.checkParity.analytics()
window.checkParity.dashboard()
window.checkParity.all()

// Get parity state
window.checkParity.getState()
```

---

**Remember**: The current app is working perfectly in legacy mode. Take your time with each rollout phase.

