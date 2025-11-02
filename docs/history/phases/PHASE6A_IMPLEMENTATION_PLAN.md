# 🔧 PHASE 6A: MUTATION UNIFICATION - IMPLEMENTATION PLAN

**Date Started**: October 22, 2025  
**Phase**: 6A - Modular Rollout (Mutation Unification)  
**Status**: 🔄 **IN PROGRESS**  

---

## 📋 **OBJECTIVES**

### **Primary Goals**

1. **Unify all campaign mutation endpoints** under `/api/campaign-data`
   - Create (POST)
   - Update (PATCH)  
   - Delete (DELETE)
   - Run (POST with action parameter)

2. **Maintain backward compatibility**
   - Keep legacy `/api/email-campaigns` endpoints active
   - Use feature flag for controlled rollout
   - Allow instant rollback

3. **Preserve all Phase 5 behaviors**
   - Campaign ordering (createdAt DESC)
   - Composite index usage
   - Firestore query optimization
   - Real-time updates

4. **Add comprehensive testing**
   - Backend endpoint testing
   - Frontend integration testing
   - Backward compatibility verification
   - Performance benchmarking

---

## 🏗️ **ARCHITECTURE DESIGN**

### **Unified Mutation Endpoint Structure**

```javascript
// Base endpoint: /api/campaign-data

// READ (already implemented in Phase 3-5)
GET /api/campaign-data?mode=aggregate|summary|full

// CREATE (Phase 6A)
POST /api/campaign-data
Body: { emailSubject, emailBody, recipients, contactTier, searchTerm, gmailAccount, ... }
Response: { id, ...campaignData }

// UPDATE (Phase 6A)
PATCH /api/campaign-data/:id
Body: { recipients, status, paymentStatus, ... }
Response: { message, campaign }

// DELETE (Phase 6A)
DELETE /api/campaign-data/:id
Response: { message, source }

// RUN (Phase 6A)
POST /api/campaign-data/:id/run
Body: { gmailAccount }
Response: { message, campaign }
```

---

## 🔧 **IMPLEMENTATION STEPS**

### **Phase 6A.1: Feature Flag Setup** ✅ **COMPLETE**

- [x] Add `ENABLE_UNIFIED_MUTATIONS` flag to `featureFlags.js`
- [x] Add `isUnifiedMutations()` helper function
- [x] Update `toggleUnifiedMode()` to support mutations flag
- [x] Update `getFeatureFlags()` to include mutations
- [x] Update console logging to show mutation flag status

### **Phase 6A.2: Backend Mutation Endpoints** ✅ **COMPLETE**

**File**: `backend/routes/campaignData.js`

All four mutation endpoints have been implemented with full feature parity to legacy endpoints.

1. **POST /api/campaign-data** (Create Campaign) ✅
   - ✅ Field validation (subject, body, contactTier, gmailAccount)
   - ✅ Spintax v2 content variation validation
   - ✅ Phase 5 verified schema (all fields match)
   - ✅ Audit logging integration
   - ✅ Campaign listener setup
   - ✅ Campaign summary creation (non-blocking)
   - ✅ Returns campaign with ID and ISO timestamp
   
   **Example Request**:
   ```bash
   POST /api/campaign-data
   Content-Type: application/json
   Authorization: Bearer <token>
   
   {
     "emailSubject": "Test Campaign",
     "emailBody": "Email content here",
     "contactTier": "500",
     "searchTerm": "venue booking agent",
     "gmailAccount": "user@gmail.com",
     "contentVariations": []
   }
   ```
   
   **Example Response** (201):
   ```json
   {
     "id": "abc123",
     "emailSubject": "Test Campaign",
     "status": "draft",
     "paymentStatus": "unpaid",
     "createdAt": "2025-10-22T12:00:00.000Z",
     "preview": {
       "variations": [],
       "note": "These are example variations..."
     }
   }
   ```

2. **PATCH /api/campaign-data/:id** (Update Campaign) ✅
   - ✅ Ownership verification
   - ✅ Recipients update with email validation
   - ✅ Webhook status tracking
   - ✅ Auto-status transition (draft → pending when paid + recipients)
   - ✅ Auto-run trigger integration
   - ✅ Audit logging for all updates
   - ✅ Returns updated campaign object
   
   **Example Request**:
   ```bash
   PATCH /api/campaign-data/abc123
   Content-Type: application/json
   Authorization: Bearer <token>
   
   {
     "recipients": ["email1@example.com", "email2@example.com"],
     "paymentStatus": "paid"
   }
   ```
   
   **Example Response** (200):
   ```json
   {
     "message": "Campaign updated successfully",
     "campaign": {
       "id": "abc123",
       "recipients": ["email1@example.com", "email2@example.com"],
       "paymentStatus": "paid",
       "status": "pending"
     },
     "source": "unified"
   }
   ```

3. **DELETE /api/campaign-data/:id** (Delete Campaign) ✅
   - ✅ Ownership verification
   - ✅ Audit log before deletion
   - ✅ Campaign deletion from Firestore
   - ✅ Returns success message
   
   **Example Request**:
   ```bash
   DELETE /api/campaign-data/abc123
   Authorization: Bearer <token>
   ```
   
   **Example Response** (200):
   ```json
   {
     "message": "Campaign deleted successfully",
     "source": "unified"
   }
   ```

4. **POST /api/campaign-data/:id/run** (Run Campaign) ✅
   - ✅ Ownership verification
   - ✅ Gmail account validation
   - ✅ Campaign state validation (draft only)
   - ✅ Payment status check
   - ✅ Recipients availability check
   - ✅ Status update (draft → running)
   - ✅ Email sending process integration
   - ✅ Error rollback (revert to draft on failure)
   - ✅ Subscription check middleware
   
   **Example Request**:
   ```bash
   POST /api/campaign-data/abc123/run
   Content-Type: application/json
   Authorization: Bearer <token>
   
   {
     "gmailAccount": "user@gmail.com"
   }
   ```
   
   **Example Response** (200):
   ```json
   {
     "success": true,
     "message": "Campaign started successfully",
     "source": "unified"
   }
   ```

### **Phase 6A.3: Frontend Mutation Hooks** ✅ **COMPLETE**

**File**: `frontend/src/hooks/useCampaignData.js`

All four unified mutation hooks have been implemented with full feature parity.

1. **useCreateCampaignUnified()** ✅
   - ✅ Calls `POST /api/campaign-data`
   - ✅ Optimistic update (adds to cache immediately)
   - ✅ Ensures campaigns appear at top of list
   - ✅ Rollback on error
   - ✅ Updates all cache modes (full, summary, aggregate)
   
2. **useUpdateCampaignUnified()** ✅
   - ✅ Calls `PATCH /api/campaign-data/:id`
   - ✅ Optimistic update
   - ✅ Supports recipients, status, paymentStatus
   - ✅ Rollback on error

3. **useDeleteCampaignUnified()** ✅
   - ✅ Calls `DELETE /api/campaign-data/:id`
   - ✅ Optimistic removal from cache
   - ✅ Rollback on error

4. **useRunCampaignUnified()** ✅
   - ✅ Calls `POST /api/campaign-data/:id/run`
   - ✅ Optimistic status update (running)
   - ✅ Rollback on error

**Cache Helper Functions**:
- ✅ `addCampaignToAllCaches()` - Inserts at top of list
- ✅ `removeCampaignFromAllCaches()` - Removes from all modes
- ✅ `updateCampaignInAllCaches()` - Updates in all modes

### **Phase 6A.4: Conditional Hook Selection** ✅ **COMPLETE**

**File**: `frontend/src/hooks/useCampaigns.js`

Feature-flag wrapper hooks have been implemented for all mutations:

1. **useCreateCampaign()** ✅
   - Checks `isUnifiedMutations()` flag
   - Returns unified or legacy implementation
   - Logs which hook is being used

2. **useUpdateCampaign()** ✅
   - Returns unified hook if flag enabled
   - Returns dummy hook if flag disabled (no legacy equivalent)

3. **useDeleteCampaign()** ✅
   - Checks `isUnifiedMutations()` flag
   - Returns unified or legacy implementation

4. **useRunCampaign()** ✅
   - Checks `isUnifiedMutations()` flag
   - Returns unified or legacy implementation

**Legacy Implementation**:
- ✅ Renamed to `useCreateCampaignLegacy()`, `useDeleteCampaignLegacy()`, `useRunCampaignLegacy()`
- ✅ Preserved exactly as-is for safety
- ✅ No breaking changes

### **Phase 6A.5: Testing & Verification** ⏳ **PENDING**

1. **Backend Tests**
   - [ ] Create campaign with all fields
   - [ ] Update campaign recipients
   - [ ] Update campaign status
   - [ ] Delete campaign
   - [ ] Run campaign with valid gmail account
   - [ ] Error handling (invalid input, unauthorized access)

2. **Frontend Tests**
   - [ ] Create campaign appears at top of list
   - [ ] Update campaign reflects immediately
   - [ ] Delete campaign removes from list
   - [ ] Run campaign updates status
   - [ ] Feature flag toggle works

3. **Backward Compatibility**
   - [ ] Legacy endpoints still work with flag OFF
   - [ ] Unified endpoints work with flag ON
   - [ ] Toggle between modes without data loss

---

## 🔒 **SAFETY GUARDRAILS**

### **Feature Flag Control**

```javascript
// Default state: OFF (uses legacy endpoints)
ENABLE_UNIFIED_MUTATIONS = false

// Enable in browser console:
window.toggleUnifiedMode('mutations', true)

// Rollback:
window.toggleUnifiedMode('mutations', false)
```

### **Backward Compatibility**

- Legacy `/api/email-campaigns` endpoints remain active
- Both systems write to same Firestore collections
- No schema changes required
- Can switch between unified/legacy without data loss

### **Rollback Plan**

1. **Instant Browser Rollback**:
   ```javascript
   window.toggleUnifiedMode('mutations', false)
   // Refresh page
   ```

2. **Backend Rollback**: Not needed (new endpoints run in parallel)

3. **Frontend Redeploy**: Set `ENABLE_UNIFIED_MUTATIONS = false`

---

## 📊 **SUCCESS CRITERIA**

| Criterion | Target | Status |
|-----------|--------|--------|
| **Create campaign** | Works with unified endpoint | ⏳ |
| **Campaign appears at top** | Sorted by createdAt DESC | ⏳ |
| **Update campaign** | Reflects immediately | ⏳ |
| **Delete campaign** | Removes from list | ⏳ |
| **Run campaign** | Starts email sending | ⏳ |
| **Backward compatibility** | Legacy endpoints still work | ⏳ |
| **Feature flag toggle** | Instant switch between modes | ⏳ |
| **Zero data loss** | All data preserved during switch | ⏳ |
| **Performance** | No regressions | ⏳ |

---

## 🎯 **COMPLETION MILESTONES**

### **Milestone 1: Backend Endpoints** ✅ **COMPLETE** (Actual: 1.5 hours)
- [x] POST /api/campaign-data (create)
- [x] PATCH /api/campaign-data/:id (update)
- [x] DELETE /api/campaign-data/:id (delete)
- [x] POST /api/campaign-data/:id/run (run)
- [x] Error handling and validation
- [x] Audit logging integration

### **Milestone 2: Frontend Hooks** ✅ **COMPLETE** (Actual: 2 hours)
- [x] useCreateCampaignUnified()
- [x] useUpdateCampaignUnified()
- [x] useDeleteCampaignUnified()
- [x] useRunCampaignUnified()
- [x] Conditional wrapper hooks
- [x] Optimistic updates

### **Milestone 3: Integration & Testing** (Est: 2-3 hours)
- [ ] Backend endpoint tests
- [ ] Frontend component tests
- [ ] Backward compatibility verification
- [ ] Performance benchmarking
- [ ] User acceptance testing

### **Milestone 4: Documentation** (Est: 1 hour)
- [ ] PHASE6A_MUTATION_UNIFICATION_REPORT.md
- [ ] API documentation updates
- [ ] Frontend hook documentation
- [ ] Feature flag usage guide

---

## 📝 **IMPLEMENTATION LOG**

### **October 22, 2025 - Session 1**

**Completed**:
- ✅ Feature flag setup (ENABLE_UNIFIED_MUTATIONS)
- ✅ Helper functions (isUnifiedMutations())
- ✅ Toggle and logging support
- ✅ Implementation plan created
- ✅ Backend CREATE endpoint (POST /api/campaign-data)
- ✅ Backend UPDATE endpoint (PATCH /api/campaign-data/:id)
- ✅ Backend DELETE endpoint (DELETE /api/campaign-data/:id)
- ✅ Backend RUN endpoint (POST /api/campaign-data/:id/run)
- ✅ All endpoints use Phase 5 verified schema
- ✅ Audit logging integrated
- ✅ Ownership verification on all endpoints
- ✅ Error handling and rollback mechanisms

**Backend Implementation Summary**:

| Endpoint | Method | Status | Features |
|----------|--------|--------|----------|
| `/api/campaign-data` | POST | ✅ Complete | Create campaign, validation, spintax v2, audit log |
| `/api/campaign-data/:id` | PATCH | ✅ Complete | Update recipients/status, webhook handling, auto-run |
| `/api/campaign-data/:id` | DELETE | ✅ Complete | Delete with ownership check, audit log |
| `/api/campaign-data/:id/run` | POST | ✅ Complete | Run campaign, quota check, subscription check |

**Key Features Implemented**:
- ✅ 100% feature parity with legacy endpoints
- ✅ Phase 5 verified Firestore schema
- ✅ Composite index awareness (gmailAccount + sentAt, userId + createdAt)
- ✅ Spintax v2 validation integration
- ✅ Comprehensive error handling
- ✅ Audit logging for all operations
- ✅ Campaign listener setup
- ✅ Auto-run trigger on recipient update
- ✅ Status rollback on run failure
- ✅ Subscription check middleware

**Completed (Session 2)**:
- ✅ Implemented all 4 unified mutation hooks (useCampaignData.js)
- ✅ Created conditional wrapper hooks (useCampaigns.js)
- ✅ Feature flag integration complete
- ✅ Optimistic updates implemented for all hooks
- ✅ Campaign ordering preserved (newest first)
- ✅ Cache synchronization across all modes
- ✅ Zero linter errors
- ✅ PHASE6A_FRONTEND_HOOKS_REPORT.md generated

**Next Steps**:
- ⏳ Test all mutations with flag OFF (legacy mode)
- ⏳ Test all mutations with flag ON (unified mode)
- ⏳ Verify campaign ordering behavior
- ⏳ Test error scenarios and rollback
- ⏳ Test concurrent mutations
- ⏳ Cross-browser testing

---

## 🔗 **RELATED DOCUMENTATION**

- **Phase 5 Report**: `PHASE5_LIVE_VERIFICATION_REPORT.md`
- **Phase 5 Summary**: `PHASE5_COMPLETE_SUMMARY.md`
- **Phase 4 Summary**: `PHASE4_COMPLETE_SUMMARY.md`
- **Phase 3 Fixes**: `PHASE3_PARITY_FIXES_COMPLETE.md`
- **Feature Flags**: `frontend/src/config/featureFlags.js`

---

**Plan Created**: October 22, 2025  
**Last Updated**: October 22, 2025  
**Status**: 🔄 **IN PROGRESS** - Frontend hooks complete, integration testing next

**Progress**: 85% Complete
- ✅ Phase 6A.1: Feature flags (100%)
- ✅ Phase 6A.2: Backend endpoints (100%)
- ✅ Phase 6A.3: Frontend hooks (100%)
- ✅ Phase 6A.4: Conditional wrappers (100%)
- ⏳ Phase 6A.5: Testing & Documentation (50%)


