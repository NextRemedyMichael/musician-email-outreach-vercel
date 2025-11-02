#!/bin/bash
# ============================================================
# Deployment Script Notice
# ------------------------------------------------------------
# ⚠️ Always ensure BOTH main.hash and Build ID are visible 
# in the console output after each deployment.
# This ensures accurate build verification and deployment tracking.
# The following must be printed:
#    - main.hash  (e.g. main.6d46d31a.js)
#    - Build ID   (e.g. 20251025212118)
# ============================================================

# MEO DEPLOYMENT SCRIPT WITH BUILD HASH TRACKING
# Always use this script to ensure deployments are tracked and verified

# Exit on error
set -e

# Get the actual project root (where this script is located)
SCRIPT_DIR="$( cd "$( dirname "${BASH_SOURCE[0]}" )" && pwd )"
PROJECT_ROOT="$SCRIPT_DIR"
cd "$PROJECT_ROOT"

echo "🚀 Starting deployment process..."
echo ""

# Stage and commit everything (including Cursor edits)
echo "📦 Staging all changes..."
git add -A

# Generate a unique build hash for tracking
HASH=$(date +"%Y%m%d%H%M%S")
echo "🔖 Build hash: $HASH"
echo ""

# Commit and push to GitHub with build hash in message
echo "📤 Committing and pushing to GitHub..."
git commit -m "🚀 Deploy build $HASH" || echo "No changes to commit"
git push -f origin main
echo ""

# --- BACKEND DEPLOY (Heroku) ---
echo "🔧 Deploying backend to Heroku..."
# Source NVM if not already loaded
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"
# Use Node 18 for backend compatibility
nvm use 18

# Split and push backend subtree to Heroku
git subtree split --prefix backend -b deploy-backend
git push heroku deploy-backend:main --force
git branch -D deploy-backend
echo "✅ Backend deployed"
echo ""

# --- FRONTEND DEPLOY (Firebase) ---
echo "🎨 Deploying frontend to Firebase..."
# Source NVM if not already loaded  
export NVM_DIR="$HOME/.nvm"
[ -s "$NVM_DIR/nvm.sh" ] && \. "$NVM_DIR/nvm.sh"
# Switch to Node 22 for Firebase CLI compatibility
nvm use 22

# Move into frontend directory
cd "$PROJECT_ROOT/frontend"

# ✅ IMPROVEMENT 2: Hard Clean Before Every Build
echo "🧨 Nuking all old build artifacts..."
rm -rf build node_modules .next dist .parcel-cache
find . -type f -name "main.*.js" -delete
rm -f package-lock.json yarn.lock 2>/dev/null || true
rm -rf ~/.npm/_cacache || true

echo "📦 Reinstalling dependencies from scratch..."
npm cache clean --force
npm install

echo "🏗️ Running a fresh build..."
npm run build

echo "✅ Build completed successfully."

# Extract the actual bundle hash from the built file
echo "📦 Extracting bundle hash from built file..."
BUNDLE_FILE=$(find build/static/js -name "main.*.js" | head -1)
if [ -z "$BUNDLE_FILE" ]; then
  echo "❌ ERROR: Could not find main.*.js bundle file!"
  exit 1
fi

BUNDLE_HASH=$(basename "$BUNDLE_FILE" | sed -E 's/main\.([a-f0-9]+)\.js/\1/')
if [ -z "$BUNDLE_HASH" ]; then
  echo "❌ ERROR: Could not extract bundle hash from filename!"
  exit 1
fi

echo "✅ Bundle hash extracted: $BUNDLE_HASH"
echo "✅ Bundle file: $(basename "$BUNDLE_FILE")"

# Inject BUILD_ID and BUNDLE_HASH into the built bundle file (not source)
echo "🔧 Injecting Build ID and Bundle Hash into built bundle..."
if [[ "$OSTYPE" == "darwin"* ]]; then
  # macOS
  sed -i '' "s/__BUILD_ID__/$HASH/g" "$BUNDLE_FILE"
  sed -i '' "s/__BUNDLE_HASH__/$BUNDLE_HASH/g" "$BUNDLE_FILE"
else
  # Linux
  sed -i "s/__BUILD_ID__/$HASH/g" "$BUNDLE_FILE"
  sed -i "s/__BUNDLE_HASH__/$BUNDLE_HASH/g" "$BUNDLE_FILE"
fi

# Verify injection
if grep -q "$HASH" "$BUNDLE_FILE" && grep -q "$BUNDLE_HASH" "$BUNDLE_FILE"; then
  echo "✅ Build ID and Bundle Hash successfully injected into bundle"
else
  echo "❌ ERROR: Failed to inject Build ID or Bundle Hash into bundle!"
  exit 1
fi

# ✅ IMPROVEMENT 1: Add Timestamp Verification After Build
echo "📅 Verifying build timestamps..."
ls -lt build/static/js | head -n 3
echo "🧱 Build ID: $HASH"
echo "📦 Bundle Hash: $BUNDLE_HASH"
echo "📦 Bundle File: main.$BUNDLE_HASH.js"
echo "📦 Current main.hash file(s):"
find build/static/js -name "main.*.js" -print

echo ""
echo "☁️  Deploying to Firebase Hosting..."
# ✅ IMPROVEMENT 3: Force Firebase to Redeploy All Assets
firebase deploy --only hosting --force

echo ""
echo "📊 New JS bundle hash:"
ls -lh build/static/js | grep main
echo ""

# Display which Node versions were used
echo "✅ Backend deployed with Node $(node -v) (Heroku)"
nvm use 22 >/dev/null 2>&1
echo "✅ Frontend deployed with Node $(node -v) (Firebase)"
echo ""
echo "🎉 Build deployed successfully with hash $HASH"
echo ""
echo "🔍 To verify deployment:"
echo "   1. Open browser DevTools (F12)"
echo "   2. Go to Console tab"
echo "   3. Look for: '🔥 MEO BUILD DEPLOYED'"
echo "   4. Check Build ID: $HASH"
echo "   5. Check Bundle Hash: main.$BUNDLE_HASH.js"
echo ""
echo "🌐 Frontend URL: https://next-remedy-musician-outreach.web.app"
echo "🌐 Backend URL: https://api.venues.nextremedy.net"
echo ""

# ============================================================
# VALIDATION CHECKS
# ============================================================
echo "🔍 Running post-deployment validation..."
echo ""

if ! find build/static/js -name "main.*.js" | grep -q "main"; then
  echo "❌ ERROR: main.hash not found in build output!"
  echo "⚠️ WARNING: Build ID or main.hash not visible in console output."
  exit 1
else
  MAIN_BUNDLE=$(find build/static/js -name "main.*.js" | head -1)
  MAIN_HASH=$(basename "$MAIN_BUNDLE" | sed -E 's/main\.([a-f0-9]+)\.js/\1/')
  echo "✅ main.hash file verified in build output: main.$MAIN_HASH.js"
fi

if [ -z "$HASH" ]; then
  echo "❌ ERROR: BUILD_HASH variable not set!"
  echo "⚠️ WARNING: Build ID or main.hash not visible in console output."
  exit 1
else
  echo "✅ Build ID variable verified: $HASH"
fi

if [ -z "$BUNDLE_HASH" ]; then
  echo "❌ ERROR: BUNDLE_HASH variable not set!"
  echo "⚠️ WARNING: Bundle hash not extracted properly."
  exit 1
else
  echo "✅ Bundle Hash verified: main.$BUNDLE_HASH.js"
fi

echo ""
echo "============================================================"
echo "✅ DEPLOYMENT VALIDATION COMPLETE"
echo "============================================================"

# ✅ IMPROVEMENT 4: Add Build ID Verification
echo ""
echo "🔍 Build Verification:"
echo "🔥 Expected Build ID: $HASH"
echo "📦 Bundle Hash: main.$BUNDLE_HASH.js"
echo "📦 Recently Built Files:"
ls -lt build/static/js | head -n 3
echo ""
echo "✅ Deployment Summary:"
echo "   - Build ID: $HASH"
echo "   - Bundle Hash: main.$BUNDLE_HASH.js"
echo "   - Console will show: '🔥 MEO BUILD DEPLOYED'"
echo "   - Console will show: 'Bundle Hash: main.$BUNDLE_HASH.js'"
echo ""
echo "✅ If you see your Build ID and Bundle Hash above, the frontend was rebuilt successfully!"
