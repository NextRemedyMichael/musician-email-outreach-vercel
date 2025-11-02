# 🚀 MEO DEPLOYMENT PROCESS (BUILD HASH TRACKING)

**Last Updated:** October 24, 2025  
**Version:** 2.0 (Post-Deployment Pipeline Fix)

---

## 📋 OVERVIEW

This document defines the **mandatory** deployment process for the Musician Email Outreach (MEO) application. After the deployment pipeline failure on October 24, 2025, this process ensures **every deployment is tracked and verified**.

---

## ⚠️ CRITICAL RULE

### **NEVER DEPLOY WITHOUT CONFIRMING A NEW BUILD HASH**

**Why:**
- Previous deployments failed because we didn't verify new builds were created
- Unchanged build hashes = no actual deployment occurred
- Build hash tracking prevents wasted debugging time

---

## 🛠️ DEPLOYMENT METHOD

### **Option 1: Use the Automated Script (RECOMMENDED)**

```bash
./deploy.sh
```

The script automatically:
1. ✅ Commits all changes with unique timestamp hash
2. ✅ Pushes to GitHub
3. ✅ Deploys backend to Heroku (Node 18)
4. ✅ Deploys frontend to Firebase (Node 22)
5. ✅ Clears all caches to force new build
6. ✅ Injects build ID into console for verification
7. ✅ Displays new JS bundle hash

---

### **Option 2: Manual Deployment (Step-by-Step)**

If you need to deploy manually, follow these steps **exactly**:

#### **Step 1: Stage and Commit**
```bash
cd ~/Documents/vs-code/musician-email-outreach/updated-musicain-email-outeach-googlebase-main
git add -A
```

#### **Step 2: Generate Build Hash**
```bash
HASH=$(date +"%Y%m%d%H%M%S")
echo "Build hash: $HASH"
```

#### **Step 3: Commit with Hash**
```bash
git commit -m "🚀 Deploy build $HASH"
git push origin main
```

#### **Step 4: Deploy Backend**
```bash
nvm use 18
git subtree split --prefix backend -b deploy-backend
git push heroku deploy-backend:main --force
git branch -D deploy-backend
```

#### **Step 5: Deploy Frontend**
```bash
nvm use 22
cd frontend

# Inject build ID for tracking
echo "console.log('🔖 Build ID: $HASH', 'background: #4CAF50; color: white; padding: 4px 8px; border-radius: 4px;')" >> src/index.js

# Clear caches
rm -rf build node_modules/.cache package-lock.json

# Build and deploy
npm install
npm run build
firebase deploy --only hosting
```

#### **Step 6: Verify New Bundle Hash**
```bash
ls -lh build/static/js | grep main
```

**Expected Output:**
```
-rw-r--r--  1 user  staff   641K Oct 24 23:15 main.ABC123XYZ.js
```

**⚠️ If the filename is the same as before, the deployment FAILED.**

---

## ✅ POST-DEPLOYMENT VERIFICATION

### **Mandatory Checks (In Order)**

#### 1. **Verify Build ID in Browser Console**
```
1. Open https://next-remedy-musician-outreach.web.app
2. Press F12 to open DevTools
3. Go to Console tab
4. Look for: "🔖 Build ID: [TIMESTAMP]"
5. Confirm timestamp matches your deployment
```

**Example:**
```
🔖 Build ID: 20251024231500 
```

#### 2. **Verify JS Bundle Hash Changed**
```
1. Open DevTools → Network tab
2. Filter by "JS"
3. Find: main.[HASH].js
4. Confirm [HASH] is DIFFERENT from previous deployment
```

**Example:**
```
✅ OLD: main.9e76a36e.js
✅ NEW: main.a1b2c3d4.js  ← DIFFERENT = Successful deployment
```

#### 3. **Check Heroku Backend Logs**
```bash
heroku logs --tail --app musician-email-backend | grep "Started"
```

**Expected Output:**
```
2025-10-24T23:15:00Z app[web.1]: Server started on port 5000
```

#### 4. **Test Core Functionality**
- ✅ Dashboard loads without errors
- ✅ Email Campaigns page displays data
- ✅ All buttons work (Details, Delete, Pay Now)
- ✅ No console errors (red text)

---

## 🚨 WHAT TO DO IF DEPLOYMENT FAILS

### **Scenario 1: Build Hash Unchanged**

**Problem:** `ls -lh build/static/js | grep main` shows same filename

**Solution:**
```bash
# Force cache clear and rebuild
cd frontend
rm -rf build node_modules/.cache node_modules package-lock.json
npm install
npm run build
ls -lh build/static/js | grep main  # Verify new hash
firebase deploy --only hosting
```

---

### **Scenario 2: Build ID Not in Console**

**Problem:** Browser console doesn't show new build ID

**Cause:** Browser cache or CDN cache

**Solution:**
```bash
# Clear browser cache
Cmd + Shift + Delete (Mac) / Ctrl + Shift + Delete (Windows)
→ Select "All time"
→ Check "Cached images and files"
→ Click "Clear data"

# Hard refresh
Cmd + Shift + R (Mac) / Ctrl + F5 (Windows)
```

---

### **Scenario 3: Git Commits Not Pushed**

**Problem:** `git status` shows "ahead of origin"

**Solution:**
```bash
git push origin main
# Then redeploy frontend
```

---

### **Scenario 4: Heroku Backend Not Updated**

**Problem:** Backend logs show old code behavior

**Solution:**
```bash
# Force redeploy backend
git subtree split --prefix backend -b deploy-backend
git push heroku deploy-backend:main --force
git branch -D deploy-backend

# Verify
heroku logs --tail --app musician-email-backend
```

---

## 📊 DEPLOYMENT CHECKLIST

Use this checklist for **every** deployment:

```
PRE-DEPLOYMENT:
☐ All files saved in Cursor/IDE
☐ No uncommitted changes (`git status`)
☐ Tests pass locally (if applicable)

DEPLOYMENT:
☐ Run `./deploy.sh` OR follow manual steps
☐ Generate unique build hash (timestamp)
☐ Commit with hash in message
☐ Push to GitHub
☐ Deploy backend (Node 18)
☐ Deploy frontend (Node 22)
☐ Verify new JS bundle hash

POST-DEPLOYMENT:
☐ Build ID visible in browser console
☐ JS bundle hash changed
☐ Backend logs show restart
☐ Dashboard loads without errors
☐ Email Campaigns page works
☐ All buttons functional
☐ No console errors

DOCUMENTATION:
☐ Update version in CHANGELOG (if major)
☐ Update build hash in deployment log
☐ Commit deployment report
```

---

## 🎯 DEPLOYMENT HISTORY

Track all deployments here:

| Date | Build Hash | Status | Notes |
|------|------------|--------|-------|
| 2025-10-24 | 20251024231500 | ✅ Success | Deployment pipeline fix |
| | | | |

---

## 🔗 USEFUL LINKS

- **Frontend:** https://next-remedy-musician-outreach.web.app
- **Backend:** https://api.venues.nextremedy.net
- **GitHub:** https://github.com/NextRemedy/updated-musicain-email-outeach-googlebase
- **Heroku Dashboard:** https://dashboard.heroku.com/apps/musician-email-backend
- **Firebase Console:** https://console.firebase.google.com/project/next-remedy-musician-outreach

---

## 💡 TIPS

### **Quick Verification**
```bash
# Check if deployment is live
curl -I https://next-remedy-musician-outreach.web.app | grep -i cache

# Check backend health
curl https://api.venues.nextremedy.net/api/health
```

### **Rollback to Previous Version**
```bash
# Frontend rollback
cd frontend
firebase hosting:clone next-remedy-musician-outreach:PREVIOUS_VERSION next-remedy-musician-outreach:live

# Backend rollback
heroku releases:rollback --app musician-email-backend
```

### **Monitor Deployment**
```bash
# Watch Heroku logs
heroku logs --tail --app musician-email-backend

# Watch Firebase hosting
firebase hosting:channel:list
```

---

## 🆘 SUPPORT

If deployment fails after following this guide:

1. **Check Recent Changes:** `git log --oneline -5`
2. **Verify Git Status:** `git status`
3. **Check Heroku Logs:** `heroku logs --tail --app musician-email-backend`
4. **Check Firebase Console:** Hosting deployment history
5. **Ask for Help:** Provide build hash, error logs, and console screenshots

---

**Last Reviewed:** October 24, 2025  
**Next Review:** November 1, 2025  
**Owner:** NextRemedy Development Team

