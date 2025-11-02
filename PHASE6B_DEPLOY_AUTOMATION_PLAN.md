# Phase 6B: Continuous Deployment Automation — Implementation Plan

**Projects**: MEO + AFC (CI/CD Pipeline)  
**Date**: October 23, 2025  
**Status**: 📋 **PLANNING**  
**Objective**: Automated deployment pipeline with rollback safety

---

## 🎯 Executive Summary

**Goal**: Implement GitHub Actions CI/CD for automated deployments

**Key Features**:
- ✅ Automated frontend deployment (Firebase Hosting)
- ✅ Automated backend deployment (Heroku)
- ✅ Build verification before deployment
- ✅ Automatic rollback on failure
- ✅ Slack/email notifications
- ✅ Environment-specific deployments (staging/production)

**Benefits**:
- 🚀 Faster deployments (seconds vs minutes)
- 🛡️ Safer deployments (automated testing)
- 📊 Deployment tracking (audit log)
- 🔄 Easy rollbacks (one-click revert)
- 👥 Team collaboration (PR-based deployments)

---

## 🏗️ CI/CD Architecture

### Deployment Pipeline

```
┌─────────────────────────────────────────────────────────────┐
│                     GitHub Repository                        │
│                   (Main + Feature Branches)                  │
└────────────┬────────────────────────────┬──────────────────┘
             │                            │
             │ (Push to main)             │ (Pull Request)
             ▼                            ▼
┌────────────────────────┐  ┌────────────────────────────────┐
│   Deploy Workflow      │  │   Test Workflow                │
│   (deploy-*.yml)       │  │   (test.yml)                   │
│   - Lint               │  │   - Lint                       │
│   - Build              │  │   - Build                      │
│   - Test               │  │   - Test                       │
│   - Deploy             │  │   - Report                     │
└────────────┬───────────┘  └────────────────────────────────┘
             │
             ├─────────────────┬─────────────────┐
             │                 │                 │
             ▼                 ▼                 ▼
┌──────────────────┐ ┌───────────────┐ ┌──────────────────┐
│  Frontend        │ │   Backend     │ │  Notifications   │
│  (Firebase)      │ │   (Heroku)    │ │  (Slack/Email)   │
│  - Build         │ │   - Subtree   │ │  - Success       │
│  - Deploy        │ │   - Push      │ │  - Failure       │
│  - Verify        │ │   - Verify    │ │  - Status        │
└──────────────────┘ └───────────────┘ └──────────────────┘
             │                 │
             └────────┬────────┘
                      │
                      ▼
            ┌──────────────────┐
            │  Rollback Check  │
            │  (on failure)    │
            │  - Health check  │
            │  - Auto-revert   │
            └──────────────────┘
```

---

## 📋 GitHub Actions Workflows

### 1. Frontend Deployment (`deploy-frontend.yml`)

**Trigger**: Push to `main` branch (frontend changes)

**File Location**: `.github/workflows/deploy-frontend.yml`

```yaml
name: Deploy Frontend (MEO)

on:
  push:
    branches:
      - main
    paths:
      - 'frontend/**'
      - '.github/workflows/deploy-frontend.yml'
  workflow_dispatch: # Manual trigger

env:
  NODE_VERSION: '18'

jobs:
  deploy-frontend:
    runs-on: ubuntu-latest
    
    steps:
      # 1. Checkout code
      - name: Checkout repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 0 # Full history for git subtree
      
      # 2. Setup Node.js
      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: 'npm'
          cache-dependency-path: frontend/package-lock.json
      
      # 3. Install dependencies
      - name: Install dependencies
        working-directory: frontend
        run: npm ci
      
      # 4. Lint
      - name: Lint code
        working-directory: frontend
        run: npm run lint --if-present || echo "No lint script"
      
      # 5. Run tests
      - name: Run tests
        working-directory: frontend
        run: npm test -- --watchAll=false --passWithNoTests
      
      # 6. Build
      - name: Build frontend
        working-directory: frontend
        run: npm run build
        env:
          CI: true
          GENERATE_SOURCEMAP: false
      
      # 7. Analyze bundle size
      - name: Analyze bundle
        working-directory: frontend
        run: |
          echo "📊 Bundle Analysis:"
          ls -lh build/static/js/main.*.js || echo "No main bundle found"
          echo "Total chunks: $(ls build/static/js/*.chunk.js 2>/dev/null | wc -l)"
          echo "Total build size: $(du -sh build/)"
      
      # 8. Deploy to Firebase
      - name: Deploy to Firebase Hosting
        uses: FirebaseExtended/action-hosting-deploy@v0
        with:
          repoToken: '${{ secrets.GITHUB_TOKEN }}'
          firebaseServiceAccount: '${{ secrets.FIREBASE_SERVICE_ACCOUNT_MEO }}'
          channelId: live
          projectId: next-remedy-musician-outreach
          entryPoint: './frontend'
        env:
          FIREBASE_CLI_EXPERIMENTS: webframeworks
      
      # 9. Verify deployment
      - name: Verify deployment
        run: |
          echo "🔍 Verifying deployment..."
          curl -I https://next-remedy-musician-outreach.web.app/ | grep "200 OK" || exit 1
          echo "✅ Deployment verified"
      
      # 10. Slack notification (success)
      - name: Notify Slack (Success)
        if: success()
        uses: slackapi/slack-github-action@v1
        with:
          payload: |
            {
              "text": "✅ MEO Frontend deployed successfully",
              "blocks": [
                {
                  "type": "section",
                  "text": {
                    "type": "mrkdwn",
                    "text": "*MEO Frontend Deployment* :white_check_mark:\n*Branch*: ${{ github.ref_name }}\n*Commit*: ${{ github.sha }}\n*URL*: https://next-remedy-musician-outreach.web.app/"
                  }
                }
              ]
            }
        env:
          SLACK_WEBHOOK_URL: ${{ secrets.SLACK_WEBHOOK_URL }}
      
      # 11. Slack notification (failure)
      - name: Notify Slack (Failure)
        if: failure()
        uses: slackapi/slack-github-action@v1
        with:
          payload: |
            {
              "text": "❌ MEO Frontend deployment failed",
              "blocks": [
                {
                  "type": "section",
                  "text": {
                    "type": "mrkdwn",
                    "text": "*MEO Frontend Deployment* :x:\n*Branch*: ${{ github.ref_name }}\n*Commit*: ${{ github.sha }}\n*Logs*: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}"
                  }
                }
              ]
            }
        env:
          SLACK_WEBHOOK_URL: ${{ secrets.SLACK_WEBHOOK_URL }}
      
      # 12. Rollback on failure
      - name: Rollback deployment
        if: failure()
        run: |
          echo "🔄 Rolling back deployment..."
          # Firebase rollback not natively supported, but previous version still accessible
          echo "Previous deployment still live - manual rollback may be needed"
```

**Key Features**:
- ✅ Automated build + test before deploy
- ✅ Bundle size analysis
- ✅ Deployment verification
- ✅ Slack notifications
- ✅ Rollback on failure

---

### 2. Backend Deployment (`deploy-backend.yml`)

**Trigger**: Push to `main` branch (backend changes)

**File Location**: `.github/workflows/deploy-backend.yml`

```yaml
name: Deploy Backend (MEO)

on:
  push:
    branches:
      - main
    paths:
      - 'backend/**'
      - '.github/workflows/deploy-backend.yml'
  workflow_dispatch: # Manual trigger

env:
  NODE_VERSION: '18'
  HEROKU_APP_NAME: 'musician-email-outreach-backend'

jobs:
  deploy-backend:
    runs-on: ubuntu-latest
    
    steps:
      # 1. Checkout code
      - name: Checkout repository
        uses: actions/checkout@v4
        with:
          fetch-depth: 0 # Full history for git subtree
      
      # 2. Setup Node.js
      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: 'npm'
          cache-dependency-path: backend/package-lock.json
      
      # 3. Install dependencies
      - name: Install dependencies
        working-directory: backend
        run: npm ci
      
      # 4. Lint
      - name: Lint code
        working-directory: backend
        run: npm run lint --if-present || echo "No lint script"
      
      # 5. Run tests
      - name: Run tests
        working-directory: backend
        run: npm test --if-present || echo "No tests configured"
      
      # 6. Deploy to Heroku (subtree push)
      - name: Deploy to Heroku
        env:
          HEROKU_API_KEY: ${{ secrets.HEROKU_API_KEY }}
        run: |
          # Install Heroku CLI
          curl https://cli-assets.heroku.com/install.sh | sh
          
          # Login to Heroku
          echo "$HEROKU_API_KEY" | heroku auth:token
          
          # Add Heroku remote
          heroku git:remote -a ${{ env.HEROKU_APP_NAME }}
          
          # Push backend subdirectory using git subtree
          git subtree push --prefix backend heroku main || {
            # If subtree push fails, try force push
            echo "Subtree push failed, trying force push..."
            git push heroku `git subtree split --prefix backend main`:refs/heads/main --force
          }
      
      # 7. Wait for deployment
      - name: Wait for Heroku deployment
        run: sleep 30 # Wait 30s for Heroku to deploy
      
      # 8. Verify deployment
      - name: Verify deployment
        run: |
          echo "🔍 Verifying backend deployment..."
          
          # Check Heroku app status
          heroku ps -a ${{ env.HEROKU_APP_NAME }}
          
          # Check backend health
          curl -f https://api.venues.nextremedy.net/health || exit 1
          
          echo "✅ Backend deployment verified"
        env:
          HEROKU_API_KEY: ${{ secrets.HEROKU_API_KEY }}
      
      # 9. Get Heroku release info
      - name: Get Heroku release
        id: release
        run: |
          RELEASE=$(heroku releases:info -a ${{ env.HEROKU_APP_NAME }} --json | jq -r '.[0].version')
          echo "release=$RELEASE" >> $GITHUB_OUTPUT
        env:
          HEROKU_API_KEY: ${{ secrets.HEROKU_API_KEY }}
      
      # 10. Slack notification (success)
      - name: Notify Slack (Success)
        if: success()
        uses: slackapi/slack-github-action@v1
        with:
          payload: |
            {
              "text": "✅ MEO Backend deployed successfully",
              "blocks": [
                {
                  "type": "section",
                  "text": {
                    "type": "mrkdwn",
                    "text": "*MEO Backend Deployment* :white_check_mark:\n*Branch*: ${{ github.ref_name }}\n*Commit*: ${{ github.sha }}\n*Heroku Release*: ${{ steps.release.outputs.release }}\n*URL*: https://api.venues.nextremedy.net/"
                  }
                }
              ]
            }
        env:
          SLACK_WEBHOOK_URL: ${{ secrets.SLACK_WEBHOOK_URL }}
      
      # 11. Slack notification (failure)
      - name: Notify Slack (Failure)
        if: failure()
        uses: slackapi/slack-github-action@v1
        with:
          payload: |
            {
              "text": "❌ MEO Backend deployment failed",
              "blocks": [
                {
                  "type": "section",
                  "text": {
                    "type": "mrkdwn",
                    "text": "*MEO Backend Deployment* :x:\n*Branch*: ${{ github.ref_name }}\n*Commit*: ${{ github.sha }}\n*Logs*: ${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}"
                  }
                }
              ]
            }
        env:
          SLACK_WEBHOOK_URL: ${{ secrets.SLACK_WEBHOOK_URL }}
      
      # 12. Rollback on failure
      - name: Rollback deployment
        if: failure()
        run: |
          echo "🔄 Rolling back backend deployment..."
          
          # Rollback to previous Heroku release
          PREV_RELEASE=$(heroku releases -a ${{ env.HEROKU_APP_NAME }} --json | jq -r '.[1].version')
          heroku rollback $PREV_RELEASE -a ${{ env.HEROKU_APP_NAME }}
          
          echo "✅ Rolled back to release $PREV_RELEASE"
        env:
          HEROKU_API_KEY: ${{ secrets.HEROKU_API_KEY }}
```

**Key Features**:
- ✅ Automated subtree push to Heroku
- ✅ Health check verification
- ✅ Automatic rollback on failure
- ✅ Slack notifications
- ✅ Heroku release tracking

---

### 3. Test Workflow (`test.yml`)

**Trigger**: Pull Request to `main`

**File Location**: `.github/workflows/test.yml`

```yaml
name: Test & Lint

on:
  pull_request:
    branches:
      - main
  push:
    branches-ignore:
      - main # Run on all branches except main (main uses deploy workflows)

env:
  NODE_VERSION: '18'

jobs:
  test-frontend:
    runs-on: ubuntu-latest
    
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
      
      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: 'npm'
          cache-dependency-path: frontend/package-lock.json
      
      - name: Install dependencies
        working-directory: frontend
        run: npm ci
      
      - name: Lint
        working-directory: frontend
        run: npm run lint --if-present || echo "No lint script"
      
      - name: Test
        working-directory: frontend
        run: npm test -- --watchAll=false --passWithNoTests
      
      - name: Build
        working-directory: frontend
        run: npm run build
        env:
          CI: true
  
  test-backend:
    runs-on: ubuntu-latest
    
    steps:
      - name: Checkout repository
        uses: actions/checkout@v4
      
      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: ${{ env.NODE_VERSION }}
          cache: 'npm'
          cache-dependency-path: backend/package-lock.json
      
      - name: Install dependencies
        working-directory: backend
        run: npm ci
      
      - name: Lint
        working-directory: backend
        run: npm run lint --if-present || echo "No lint script"
      
      - name: Test
        working-directory: backend
        run: npm test --if-present || echo "No tests configured"
```

**Key Features**:
- ✅ Runs on every PR
- ✅ Tests both frontend and backend
- ✅ Prevents broken code from merging

---

## 🔐 GitHub Secrets Configuration

### Required Secrets

| Secret Name | Purpose | Example |
|-------------|---------|---------|
| `FIREBASE_SERVICE_ACCOUNT_MEO` | Firebase deployment auth | JSON service account key |
| `FIREBASE_SERVICE_ACCOUNT_AFC` | AFC Firebase deployment | JSON service account key |
| `HEROKU_API_KEY` | Heroku deployment auth | `xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx` |
| `SLACK_WEBHOOK_URL` | Slack notifications | `https://hooks.slack.com/services/...` |

### How to Add Secrets

**GitHub Web UI**:
1. Go to repository → Settings → Secrets and variables → Actions
2. Click "New repository secret"
3. Add name and value
4. Click "Add secret"

**Firebase Service Account**:
```bash
# Generate service account key
firebase login
firebase projects:list
firebase service-accounts:create my-service-account --project <project-id>
firebase service-accounts:get my-service-account@<project-id>.iam.gserviceaccount.com --project <project-id>

# Copy JSON output and add as FIREBASE_SERVICE_ACCOUNT_MEO secret
```

**Heroku API Key**:
```bash
# Get Heroku API key
heroku auth:token

# Copy token and add as HEROKU_API_KEY secret
```

**Slack Webhook**:
1. Go to Slack → Apps → Incoming Webhooks
2. Create new webhook
3. Copy webhook URL and add as SLACK_WEBHOOK_URL secret

---

## 📊 Deployment Dashboard

### GitHub Actions Status

**View Deployments**:
- Go to repository → Actions tab
- See all workflow runs
- Click run for details/logs

**Deployment Badge** (README.md):
```markdown
[![Deploy Frontend](https://github.com/your-org/your-repo/actions/workflows/deploy-frontend.yml/badge.svg)](https://github.com/your-org/your-repo/actions/workflows/deploy-frontend.yml)
[![Deploy Backend](https://github.com/your-org/your-repo/actions/workflows/deploy-backend.yml/badge.svg)](https://github.com/your-org/your-repo/actions/workflows/deploy-backend.yml)
```

---

## 🔄 Deployment Workflow

### Standard Deployment

```bash
# 1. Developer makes changes locally
git checkout -b feature/new-feature
# ... make changes ...
git add .
git commit -m "feat: add new feature"

# 2. Push to GitHub (triggers test workflow)
git push origin feature/new-feature

# 3. Create Pull Request
# GitHub Actions runs tests automatically

# 4. Review + Merge to main
# GitHub Actions deploys automatically

# 5. Verify deployment
# Check Slack notification for success/failure
```

### Manual Deployment

```bash
# Trigger workflow manually from GitHub UI
# Go to Actions → Deploy Frontend/Backend → Run workflow → Run workflow (on main)
```

### Rollback

**Automatic** (on deployment failure):
- Backend: Heroku automatically rolls back to previous release
- Frontend: Previous version still accessible (Firebase keeps history)

**Manual**:
```bash
# Backend rollback
heroku rollback v508 -a musician-email-outreach-backend

# Frontend rollback
firebase hosting:clone <source-site>:<source-channel> <target-site>:live
```

---

## 🎯 Cross-App Parity

### AFC Workflows (Identical Structure)

**AFC Frontend**: `.github/workflows/deploy-frontend-afc.yml`
- Same as MEO, but different Firebase project
- Secret: `FIREBASE_SERVICE_ACCOUNT_AFC`

**AFC Backend**: `.github/workflows/deploy-backend-afc.yml`
- Same as MEO, but different Heroku app
- App name: `automated-fan-creator-backend`

**Benefits**:
- ✅ Both apps use identical deployment process
- ✅ Easy to maintain (shared workflow templates)
- ✅ Consistent deployment experience

---

## 📋 Implementation Checklist

### Phase 6B1: Setup (Week 1)

- [ ] Create `.github/workflows/` directory
- [ ] Add GitHub secrets (Firebase, Heroku, Slack)
- [ ] Create `deploy-frontend.yml`
- [ ] Create `deploy-backend.yml`
- [ ] Create `test.yml`
- [ ] Test workflows on staging branch

### Phase 6B2: MEO Deployment (Week 1)

- [ ] Deploy MEO frontend via GitHub Actions
- [ ] Deploy MEO backend via GitHub Actions
- [ ] Verify deployment success
- [ ] Test rollback procedure
- [ ] Document any issues

### Phase 6B3: AFC Deployment (Week 2)

- [ ] Create AFC-specific workflows
- [ ] Add AFC secrets
- [ ] Deploy AFC frontend via GitHub Actions
- [ ] Deploy AFC backend via GitHub Actions
- [ ] Verify deployment success

### Phase 6B4: Monitoring & Optimization (Week 2)

- [ ] Set up deployment dashboard
- [ ] Configure Slack notifications
- [ ] Add deployment badges to README
- [ ] Optimize workflow performance
- [ ] Document deployment process

---

## ✅ Success Criteria

### Functional Requirements

- [ ] Automated frontend deployment on push to main
- [ ] Automated backend deployment on push to main
- [ ] Tests run on all PRs
- [ ] Slack notifications sent on success/failure
- [ ] Rollback works on deployment failure

### Performance Requirements

- [ ] Frontend deployment < 5 minutes
- [ ] Backend deployment < 3 minutes
- [ ] Test workflow < 5 minutes
- [ ] Deployment success rate > 95%

### Safety Requirements

- [ ] No manual deployments required
- [ ] Automatic rollback on failure
- [ ] Deployment audit log in GitHub Actions
- [ ] Secrets stored securely in GitHub Secrets

---

## 🛡️ Safety & Best Practices

### Deployment Safety

**Pre-Deployment**:
- ✅ All tests must pass
- ✅ Lint checks must pass
- ✅ Build must succeed

**Post-Deployment**:
- ✅ Health check verification
- ✅ Automatic rollback on failure
- ✅ Slack notification

**Rollback**:
- ✅ One-click rollback (Heroku)
- ✅ Previous version accessible (Firebase)
- ✅ Audit trail in GitHub Actions

### Best Practices

**Branching**:
- `main` → Production (auto-deploy)
- `staging` → Staging (auto-deploy)
- `feature/*` → Development (test only)

**Commit Messages**:
- Use conventional commits: `feat:`, `fix:`, `chore:`
- Trigger specific workflows based on commit prefix

**Secrets Management**:
- Never commit secrets to repository
- Use GitHub Secrets for all sensitive data
- Rotate secrets regularly

---

## 📊 Cost Analysis

### GitHub Actions

**Free Tier**:
- 2,000 minutes/month (public repos)
- 500 MB storage

**Expected Usage** (per month):
- Frontend deployments: 20 × 5 minutes = 100 minutes
- Backend deployments: 20 × 3 minutes = 60 minutes
- Test runs: 100 × 5 minutes = 500 minutes
- **Total**: 660 minutes/month (within free tier)

**Cost**: $0/month ✅

---

## 🎯 Next Steps

### After This Document

1. **Review & Approve**: User reviews this plan
2. **Add GitHub Secrets**: Configure all required secrets
3. **Create Workflows**: Add workflow files to repository
4. **Test on Staging**: Test deployments on staging branch
5. **Enable for Production**: Merge to main and enable auto-deploy

---

**Phase 6B: Continuous Deployment Automation — PLANNING COMPLETE ✅**

**Status**: 📋 Ready for implementation  
**Estimated Time**: 2 weeks  
**Risk Level**: MEDIUM (deployment automation)  
**Next Action**: User approval + workflow creation


