# Phase 4A: Email Campaigns Extraction Map

**Source File**: `backend/routes/emailCampaigns.js` (4,635 lines)  
**Analysis Date**: October 23, 2025  
**Editing Mode**: Manual-only (MANDATORY — exceeds 3,000-line threshold)

---

## 📊 File Structure Analysis

### Current State

**Total Lines**: 4,635  
**Route Handlers**: 29 endpoints  
**Helper Functions**: 19 functions  
**Dependencies**: 15+ external modules

---

## 🎯 Extraction Strategy

### Target Files (4 services + 1 orchestrator)

1. **`backend/services/emailSendingService.js`** (~800 lines)
2. **`backend/services/gmailManagementService.js`** (~600 lines)
3. **`backend/services/recipientProcessingService.js`** (~400 lines)
4. **`backend/controllers/campaignLifecycleController.js`** (~700 lines)
5. **`backend/routes/emailCampaigns.v4.js`** (~500 lines, orchestrator)

**Total Extracted**: ~3,000 lines  
**Remaining in Original**: ~1,635 lines (for reference, will eventually be replaced by v4)

---

## 📋 Function Mapping & Grouping

### Group 1: Email Sending Service (~800 lines)

**Purpose**: Core email sending logic, spintax, and quota management

**Functions to Extract**:
- `sendEmail` (lines ~233-453) — Core email sending with Gmail API
- `calculateRemainingQuotaFromSendLog` (lines ~34-50) — Quota calculation
- `calculateDailyEmailsSent` (lines ~53-74) — Daily quota tracking
- `logSendSuccess` (lines ~936-942) — Send log success handler
- `logSendFailure` (lines ~944-950) — Send log failure handler

**Dependencies**:
- `@googleapis/gmail`
- `gmailClient` service
- `quotaCounter` utility
- `auditLogger` utility
- Spintax v2 engine

**Estimated Lines**: ~800

**Test Coverage**: Email sending, quota tracking, spintax variations

---

### Group 2: Gmail Management Service (~600 lines)

**Purpose**: Gmail account selection, validation, and token management

**Functions to Extract**:
- `getUserGmailAccountWithQuota` (lines ~2862-2905) — Get account with quota
- Gmail account validation logic (scattered)
- Token refresh logic
- Account selection algorithms

**Routes to Extract** (logic only, not endpoints):
- `/quota/:email` (lines ~1257-1309) — Get quota for specific email
- `/validate-quota/:gmailAccount` (lines ~4444-4472) — Validate quota
- `/quota-status` (lines ~1978-1998) — Get quota status

**Dependencies**:
- `google-auth-library`
- `gmailClient` service
- `quotaCounter` utility
- Firebase Admin (for tokens)

**Estimated Lines**: ~600

**Test Coverage**: Account selection, quota validation, token refresh

---

### Group 3: Recipient Processing Service (~400 lines)

**Purpose**: Recipient validation, tracking, and progress calculation

**Functions to Extract**:
- Recipient validation logic
- Pending recipient management
- Sent recipient tracking
- Progress percentage calculation
- Recipient list processing

**Related Logic**:
- Progress update calculations (from `updateCampaignStatusAndProgress`)
- Recipient array management
- Email validation

**Dependencies**:
- `campaignProgressWrapper` utility
- `campaignSummary` utility
- Firestore (for recipient updates)

**Estimated Lines**: ~400

**Test Coverage**: Recipient validation, progress tracking, list management

---

### Group 4: Campaign Lifecycle Controller (~700 lines)

**Purpose**: Campaign state transitions, auto-resume, and lifecycle management

**Functions to Extract**:
- `checkAndRunCampaignInternal` (lines ~2907-3167) — Main lifecycle function
- `runCampaignWithRecipients` (lines ~479-511) — Execute campaign
- `startEmailSendingProcess` (lines ~513-934) — Email sending loop
- `updateCampaignStatusAndProgress` (lines ~454-477) — Status updates
- Auto-resume logic
- Pause detection and handling
- Completion detection

**Routes to Extract** (logic only):
- `/check-and-run/:campaignId` (lines ~3169-3202) — Auto-trigger endpoint
- `/resume-paused` (lines ~2350-2425) — Resume paused campaigns
- `/run/:campaignId` (lines ~988-1066) — Manual campaign run

**Dependencies**:
- `campaignService`
- `campaignSummary` utility
- `auditLogger` utility
- `campaignProgressWrapper` utility

**Estimated Lines**: ~700

**Test Coverage**: State transitions, auto-resume, completion detection

---

### Group 5: Campaign Listeners & Subscriptions (~200 lines)

**Purpose**: Firestore listeners and subscription checking

**Functions**:
- `checkSubscription` middleware (lines ~185-231)
- `setupCampaignListener` (lines ~4286-4399)
- `initializeCampaignListeners` (lines ~4401-4437)
- `ensureCampaignListener` (lines ~4439-4442)

**Destination**: Keep in main route file or extract to `campaignListenerService.js`

**Estimated Lines**: ~200

---

## 🚀 Extraction Order & Dependencies

### Phase 1: Foundation Services (Independent)

1. **Email Sending Service** (Day 2)
   - No dependencies on other extracted modules
   - Can be tested independently
   - Core functionality

2. **Gmail Management Service** (Day 2)
   - No dependencies on other extracted modules
   - Can be tested independently
   - Required for email sending

### Phase 2: Processing & State Services (Dependent)

3. **Recipient Processing Service** (Day 3)
   - Depends on: Campaign progress wrapper (existing)
   - Can be tested independently

4. **Campaign Lifecycle Controller** (Day 3)
   - Depends on: All above services
   - Core orchestration logic

### Phase 3: Integration (Parallel Endpoint)

5. **emailCampaigns.v4.js Route** (Day 4)
   - Imports all extracted services
   - Parallel endpoint for testing
   - Identical API contract to v1

---

## 🔌 API Endpoint Classification

### Keep in Route File (Orchestration Only)

**CRUD Operations**:
- `GET /` — List campaigns
- `GET /:campaignId` — Get single campaign
- `POST /` — Create campaign
- `DELETE /:id` — Delete campaign
- `PATCH /:campaignId` — Update campaign
- `PUT /:campaignId/mark-paid` — Mark as paid

**Execution Endpoints**:
- `POST /run/:campaignId` — Run campaign
- `POST /check-and-run/:campaignId` — Auto-trigger
- `POST /resume-paused` — Resume paused campaigns

**Tracking & Monitoring**:
- `GET /:campaignId/logs` — Get campaign logs
- `GET /:campaignId/send-log` — Get send log
- `GET /track/:campaignId` — Track campaign
- `GET /pending` — Get pending campaigns

**Utility Endpoints**:
- `GET /quota/:email` — Get quota
- `GET /quota-status` — Get quota status
- `POST /preview-spintax` — Preview spintax

### Extract or Remove (Debug/Testing)

**Debug Endpoints** (consider removing or extracting):
- `GET /debug/:campaignId` — Debug campaign
- `GET /debug-sendlog/:campaignId` — Debug send log
- `GET /debug-quota/:gmailAccount` — Debug quota
- `GET /debug/campaign-state/:campaignId` — Debug state
- `POST /test-run/:campaignId` — Test run (duplicate?)
- `POST /test/lifecycle/:campaignId` — Test lifecycle
- `POST /test-email-send/:campaignId` — Test email send
- `POST /validate/:campaignId` — Validate campaign

**Admin Endpoints** (consider extracting):
- `GET /summaries` — Get summaries
- `GET /cache-stats` — Get cache stats
- `POST /reconcile-failed-updates/:campaignId?` — Reconcile updates

---

## 🔍 Shared Dependencies

### Keep as Imports (Don't Extract)

- `gmailClient` service (already extracted)
- `authenticateToken` middleware (already extracted)
- `campaignService` (already extracted)
- `auditLogger` utility (already extracted)
- `quotaCounter` utility (already extracted)
- `campaignSummary` utility (already extracted)
- `campaignProgressWrapper` utility (already extracted)
- Spintax v2 engine (already extracted)

### Extract to New Services

- Email sending logic → `emailSendingService.js`
- Gmail management logic → `gmailManagementService.js`
- Recipient processing → `recipientProcessingService.js`
- Lifecycle management → `campaignLifecycleController.js`

---

## 📐 Extraction Blueprint

### `emailSendingService.js` Structure

```javascript
// backend/services/emailSendingService.js

const { google } = require("googleapis");
const { getAuthenticatedGmailClient } = require("./gmailClient");
const { convertAndGenerate } = require("../core/spintax-v2/engine");
const { incrementQuotaCounter, getDailyQuotaHybrid } = require("../utils/quotaCounter");
const { addAuditLog, LOG_TYPES, SOURCES } = require("../utils/auditLogger");

// Export all email sending functions
module.exports = {
  sendEmail,
  calculateRemainingQuotaFromSendLog,
  calculateDailyEmailsSent,
  logSendSuccess,
  logSendFailure,
};
```

### `gmailManagementService.js` Structure

```javascript
// backend/services/gmailManagementService.js

const admin = require("firebase-admin");
const { getDailyQuotaHybrid } = require("../utils/quotaCounter");
const { getAuthenticatedGmailClient } = require("./gmailClient");

module.exports = {
  getUserGmailAccountWithQuota,
  validateGmailAccount,
  getQuotaForEmail,
  refreshGmailToken,
};
```

### `recipientProcessingService.js` Structure

```javascript
// backend/services/recipientProcessingService.js

const admin = require("firebase-admin");
const { safeUpdateCampaignProgress } = require("../utils/campaignProgressWrapper");

module.exports = {
  validateRecipients,
  updateRecipientStatus,
  calculateProgress,
  getPendingRecipients,
  markRecipientSent,
};
```

### `campaignLifecycleController.js` Structure

```javascript
// backend/controllers/campaignLifecycleController.js

const admin = require("firebase-admin");
const { sendEmail, calculateRemainingQuotaFromSendLog } = require("../services/emailSendingService");
const { getUserGmailAccountWithQuota } = require("../services/gmailManagementService");
const { updateRecipientStatus, calculateProgress } = require("../services/recipientProcessingService");
const { getCampaignFromBothCollections, checkCampaignReadyToRun } = require("../services/campaignService");
const { updateCampaignSummary } = require("../utils/campaignSummary");
const { addAuditLog, LOG_TYPES, SOURCES } = require("../utils/auditLogger");

module.exports = {
  checkAndRunCampaignInternal,
  runCampaignWithRecipients,
  startEmailSendingProcess,
  updateCampaignStatusAndProgress,
  resumePausedCampaigns,
};
```

### `emailCampaigns.v4.js` Structure

```javascript
// backend/routes/emailCampaigns.v4.js

const express = require("express");
const router = express.Router();
const { sendEmail } = require("../services/emailSendingService");
const { getUserGmailAccountWithQuota } = require("../services/gmailManagementService");
const { validateRecipients, calculateProgress } = require("../services/recipientProcessingService");
const { 
  checkAndRunCampaignInternal, 
  runCampaignWithRecipients 
} = require("../controllers/campaignLifecycleController");

// Route handlers that call extracted services
// Keep same API contract as v1

module.exports = router;
```

---

## ⚠️ Critical Considerations

### Data Integrity

- **Firestore transactions**: Ensure atomic updates preserved
- **Quota counters**: Must remain consistent across services
- **Progress tracking**: Triple-write pattern must work across modules
- **Audit logging**: All operations must be logged

### Performance

- **No additional database calls**: Extraction should not add overhead
- **Maintain caching**: Existing cache mechanisms must work
- **Parallel execution**: Multi-campaign support must continue working

### Backward Compatibility

- **API contract**: All endpoints must maintain exact same behavior
- **Response format**: No changes to JSON structure
- **Error handling**: Same error codes and messages
- **Side effects**: All side effects (audit logs, quotas) must happen

---

## 🧪 Testing Strategy

### Unit Tests (Per Service)

1. **Email Sending Service**:
   - Test email composition
   - Test spintax variation selection
   - Test quota calculation
   - Mock Gmail API calls

2. **Gmail Management Service**:
   - Test account selection
   - Test quota validation
   - Test token refresh
   - Mock Firebase calls

3. **Recipient Processing Service**:
   - Test recipient validation
   - Test progress calculation
   - Test status updates
   - Mock Firestore calls

4. **Campaign Lifecycle Controller**:
   - Test state transitions
   - Test auto-resume logic
   - Test completion detection
   - Mock all service calls

### Integration Tests (v1 vs v4)

1. **Create Campaign**: Compare v1 and v4 responses
2. **Run Campaign**: Verify both execute identically
3. **Check Progress**: Ensure quota/progress match
4. **Resume Paused**: Verify auto-resume works
5. **Complete Campaign**: Confirm completion logic identical

---

## 📊 Expected Metrics

### Before Extraction

- **Main File**: 4,635 lines
- **Services**: 0 files
- **Manual-only Files**: 1 (emailCampaigns.js)

### After Extraction

- **Main File (v1)**: 4,635 lines (unchanged, for reference)
- **New Orchestrator (v4)**: ~500 lines
- **Services**: 4 files, ~2,500 lines total
- **Total Code**: ~3,000 lines (modular)
- **Manual-only Files**: 0 (all files <3,000 lines)

### Code Quality Improvements

- **Maintainability**: ⬆️ Much improved (modular)
- **Testability**: ⬆️ Significantly easier (isolated functions)
- **Reusability**: ⬆️ Services usable by other routes
- **Debuggability**: ⬆️ Clearer error traces

---

## 🚀 Execution Timeline

### Day 1: Analysis (Complete)
- [x] Read entire file structure
- [x] Map all functions and dependencies
- [x] Create extraction plan
- [x] Document groupings

### Day 2: Foundation Services
- [ ] Extract `emailSendingService.js` (~800 lines)
- [ ] Extract `gmailManagementService.js` (~600 lines)
- [ ] Test services independently
- [ ] Commit: `phase4a-step2-foundation-services-complete`

### Day 3: Processing & State
- [ ] Extract `recipientProcessingService.js` (~400 lines)
- [ ] Extract `campaignLifecycleController.js` (~700 lines)
- [ ] Test services independently
- [ ] Commit: `phase4a-step3-state-services-complete`

### Day 4: Parallel Endpoint
- [ ] Create `emailCampaigns.v4.js` (~500 lines)
- [ ] Wire up all extracted services
- [ ] Test v4 endpoint independently
- [ ] Commit: `phase4a-step4-v4-endpoint-complete`

### Day 5-7: Integration Testing
- [ ] Compare v1 vs v4 responses
- [ ] Test all endpoints for parity
- [ ] Load testing
- [ ] Fix any issues
- [ ] Commit: `phase4a-step5-testing-complete`

### Day 8-14: Production Migration
- [ ] Deploy v4 endpoint (0% traffic)
- [ ] Route 25% traffic to v4
- [ ] Route 100% traffic to v4
- [ ] Monitor for 1 week
- [ ] Archive v1, cleanup
- [ ] Commit: `phase4a-step6-migration-complete`

---

## ✅ Success Criteria

- [x] Extraction map complete
- [ ] All 4 services extracted and tested
- [ ] v4 endpoint functional and tested
- [ ] 100% API parity achieved
- [ ] Zero regressions detected
- [ ] All tests passing
- [ ] Code review approved
- [ ] Production migration successful
- [ ] Documentation complete

---

**Phase 4A Extraction Map — COMPLETE**

**Next Step**: Begin Day 2 — Extract foundation services (emailSendingService.js, gmailManagementService.js)

**Status**: Ready to proceed with manual-only extraction


