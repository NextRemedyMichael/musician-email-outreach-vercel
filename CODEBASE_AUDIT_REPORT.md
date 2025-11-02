# 🔍 BIDIRECTIONAL CODEBASE AUDIT
## MEO (Musician Email Outreach) vs AFC (Automated Fan Creator)

**Generated**: 10/24/2025, 5:56:23 AM
**Total Files Analyzed**: 195


## 📊 EXECUTIVE SUMMARY

| Metric | MEO | AFC | Difference |
| --- | --- | --- | --- |
| **Total Files** | 115 | 80 | 35 |
| **Total Lines** | 28,851 | 15,003 | 13,848 |
| **Backend Files** | 61 | 36 | 25 |
| **Backend Lines** | 19,384 | 8,118 | 11,266 |
| **Frontend Files** | 54 | 44 | 10 |
| **Frontend Lines** | 9,467 | 6,885 | 2,582 |


## 📁 FILE OVERLAP ANALYSIS

| Category | Count | Percentage |
| --- | --- | --- |
| Common Backend Files | 12 | 19.7% |
| Common Frontend Files | 23 | 42.6% |
| MEO-Only Backend | 49 | 80.3% |
| MEO-Only Frontend | 31 | 57.4% |
| AFC-Only Backend | 24 | 66.7% |
| AFC-Only Frontend | 21 | 47.7% |


## 🔄 COMMON BACKEND FILES — LINE COUNT COMPARISON

| File | MEO Lines | AFC Lines | Difference | % Diff |
| --- | --- | --- | --- | --- |
| server.js | 1002 | 298 | 704 | 70.3% |
| controllers/emailCampaignsController.js | 350 | 647 | -297 | -45.9% |
| services/apifyService.js | 207 | 55 | 152 | 73.4% |
| routes/accounts.js | 161 | 216 | -55 | -25.5% |
| routes/analytics.js | 408 | 380 | 28 | 6.9% |
| utils/quotaCounter.js | 329 | 350 | -21 | -6.0% |
| services/gmailClient.js | 77 | 61 | 16 | 20.8% |
| core/spintax-v2/config.js | 178 | 178 | 0 | 0.0% |
| core/spintax-v2/engine.js | 391 | 391 | 0 | 0.0% |
| core/spintax-v2/synonymMap.js | 254 | 254 | 0 | 0.0% |
| core/spintax-v2/validator.js | 405 | 405 | 0 | 0.0% |
| services/analyticsService.js | 460 | 460 | 0 | 0.0% |


## 🔄 COMMON FRONTEND FILES — LINE COUNT COMPARISON

| File | MEO Lines | AFC Lines | Difference | % Diff |
| --- | --- | --- | --- | --- |
| src/components/PaymentPage.js | 745 | 335 | 410 | 55.0% |
| src/hooks/useCampaignData.js | 622 | 435 | 187 | 30.1% |
| src/components/Tasks.js | 161 | 28 | 133 | 82.6% |
| src/components/Profile.js | 215 | 95 | 120 | 55.8% |
| src/components/SubscribePage.js | 350 | 438 | -88 | -20.1% |
| src/App.js | 85 | 155 | -70 | -45.2% |
| src/components/Dashboard.js | 352 | 285 | 67 | 19.0% |
| src/components/ManageAccounts.js | 310 | 250 | 60 | 19.4% |
| src/components/PrivacyPolicy.js | 136 | 78 | 58 | 42.6% |
| src/components/TermsOfService.js | 108 | 72 | 36 | 33.3% |
| src/components/AuthCallback.js | 63 | 97 | -34 | -35.1% |
| src/components/Analytics.js | 386 | 353 | 33 | 8.5% |
| src/components/LandingPage.js | 115 | 89 | 26 | 22.6% |
| src/hooks/useAnalytics.js | 200 | 216 | -16 | -7.4% |
| src/index.js | 19 | 32 | -13 | -40.6% |
| src/components/Settings.js | 133 | 136 | -3 | -2.2% |
| src/config/api.js | 6 | 3 | 3 | 50.0% |
| src/components/Help.js | 78 | 77 | 1 | 1.3% |
| src/components/Sidebar.js | 101 | 100 | 1 | 1.0% |
| src/core/spintax-v2/config.js | 193 | 193 | 0 | 0.0% |


## 📌 MEO-ONLY FILES (Potential Redundancy)

| File | Lines | Type | Notes |
| --- | --- | --- | --- |
| routes/emailCampaigns.js | 4636 | Frontend | 🔴 Large |
| routes/campaignData.js | 1187 | Frontend | 🔴 Large |
| src/components/EmailCampaigns.js | 976 | Frontend | 🔴 Large |
| controllers/campaignLifecycleController.js | 805 | Frontend | 🔴 Large |
| routes/emailCampaigns.v4.js | 629 | Frontend | 🔴 Large |
| routes/paymentPage.js | 554 | Frontend | 🔴 Large |
| services/recipientProcessingService.js | 411 | Frontend | 🟡 Medium |
| routes/auth.js | 387 | Frontend | 🟡 Medium |
| utils/campaignSummary.js | 381 | Frontend | 🟡 Medium |
| src/utils/regressionGuard.js | 365 | Frontend | 🟡 Medium |
| services/emailSendingService.js | 326 | Frontend | 🟡 Medium |
| services/gmailManagementService.js | 311 | Frontend | 🟡 Medium |
| scripts/queueTools.js | 307 | Frontend | 🟡 Medium |
| services/campaignDataService.js | 290 | Frontend | 🟢 Small |
| src/components/campaigns/CreateCampaignModal.js | 286 | Frontend | 🟢 Small |
| src/components/CampaignAuditLogs.js | 272 | Frontend | 🟢 Small |
| src/components/campaigns/campaignTableColumns.js | 264 | Frontend | 🟢 Small |
| services/queue/jobHandlers.js | 258 | Frontend | 🟢 Small |
| services/queue/analyticsQueue.js | 251 | Frontend | 🟢 Small |
| core/spintax-v2/tests/validator.test.js | 245 | Frontend | 🟢 Small |
| src/core/spintax-v2/tests/validator.test.js | 245 | Frontend | 🟢 Small |
| routes/queue.js | 242 | Frontend | 🟢 Small |
| scripts/warmAnalyticsCache.js | 241 | Frontend | 🟢 Small |
| utils/cache.js | 231 | Frontend | 🟢 Small |
| services/campaignService.js | 230 | Frontend | 🟢 Small |
| utils/auditLogger.js | 221 | Frontend | 🟢 Small |
| src/utils/spintax-v1-legacy.js | 213 | Frontend | 🟢 Small |
| services/firestoreService.js | 207 | Frontend | 🟢 Small |
| routes/health.js | 198 | Frontend | 🟢 Small |
| utils/cacheManager.js | 196 | Frontend | 🟢 Small |


## 📌 AFC-ONLY FILES (Potential Missing Features)

| File | Lines | Type | Notes |
| --- | --- | --- | --- |
| src/components/CreateCampaign.js | 1114 | Frontend | 🔴 Large |
| controllers/paymentController.js | 602 | Frontend | 🔴 Large |
| routes/emailCampaignRoutes.js | 519 | Frontend | 🔴 Large |
| controllers/emailCampaignsController.v2.js | 499 | Frontend | 🟡 Medium |
| utils/quotaService.js | 499 | Frontend | 🟡 Medium |
| controllers/gmailController.js | 315 | Frontend | 🟡 Medium |
| routes/dashboard.js | 295 | Frontend | 🟢 Small |
| routes/accounts-v2.js | 250 | Frontend | 🟢 Small |
| services/gmailClientV2.js | 220 | Frontend | 🟢 Small |
| routes/auth-v2.js | 215 | Frontend | 🟢 Small |
| src/components/Login.js | 205 | Frontend | 🟢 Small |
| scripts/verify-quota-counter.js | 168 | Frontend | 🟢 Small |
| services/gmailPayloadBuilder.js | 157 | Frontend | 🟢 Small |
| scripts/test-regression-fixes.js | 144 | Frontend | 🟢 Small |
| routes/campaignRoutes.js | 137 | Frontend | 🟢 Small |
| src/context/AuthContext.js | 130 | Frontend | 🟢 Small |
| src/components/AuthCallbackV2.js | 125 | Frontend | 🟢 Small |
| src/components/History.js | 117 | Frontend | 🟢 Small |
| src/components/Signup.js | 107 | Frontend | 🟢 Small |


## 🗑️ REDUNDANCY ANALYSIS

### Estimated Redundant Lines

| Category | Lines | Percentage of MEO |
| --- | --- | --- |
| MEO-Only Files (potentially redundant) | 19,179 | 66.5% |
| Line Count Differences in Common Files | 2,632 | 9.1% |
| **Estimated Total Redundancy** | 20,495 | 71.0% |
