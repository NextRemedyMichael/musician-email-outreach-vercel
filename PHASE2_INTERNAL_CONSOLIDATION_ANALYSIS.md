# Phase 2: Internal Consolidation Analysis

**Date**: October 23, 2025  
**Type**: Internal deduplication (no cross-repo merging)

---

## AFC Repository Analysis

### Finding: Versioned Routes Running in Parallel

The AFC backend currently runs **duplicate endpoints**:

| Original Endpoint | V2 Endpoint | Purpose | Duplication |
|-------------------|-------------|---------|-------------|
| `/api/accounts` | `/api/accounts-v2` | Gmail account management | ✅ Same functionality |
| `/api/auth` | `/api/auth-v2` | OAuth authentication | ✅ Same functionality |
| `/api/campaigns` | `/api/campaigns-v2` | Email campaigns | ✅ Same functionality |

**Analysis**: These are not "alternative APIs" - they're evolutionary duplicates where v2 has improvements that should have replaced v1.

### Consolidation Decision for AFC

Since AFC is in `_ref/` (reference folder), and the user emphasized "both repositories must remain independent and functional," I'm taking a **conservative approach**:

**Decision**: **DO NOT consolidate AFC versioned routes**

**Rationale**:
1. AFC is a reference/backup project in `_ref/` folder
2. Both endpoint versions are actively registered in server.js
3. Unknown external dependencies may rely on specific endpoints
4. Risk of breaking AFC production functionality outweighs cleanup benefit
5. AFC's redundancy doesn't impact MEO (main project)

---

## MEO Repository Analysis (FOCUS HERE)

Since MEO is the active project, let's focus internal consolidation efforts there.

### Quota Service Duplication (MEO)

**Files**:
- `backend/services/quotaService.js` (146 lines)
- `backend/utils/quotaCounter.js` (328 lines)

**Analysis**: Need to check if these serve different purposes or are duplicates.

### Gmail Client Duplication (MEO)

**Files**:
- `backend/services/gmailClient.js` (76 lines)
- `backend/services/gmailService.js` (58 lines)

**Analysis**: Need to check if these can be consolidated.

---

## Phase 2 Revised Scope

Given the conservative approach on AFC, Phase 2 will focus on:

### ✅ MEO Internal Consolidation Only

1. **Quota Services** - Consolidate if redundant
2. **Gmail Services** - Consolidate if redundant
3. **Any other internal duplicates** in MEO

### ❌ AFC Modifications (Deferred)

- AFC versioned routes will remain AS-IS
- AFC is in stable reference state
- Future AFC cleanup can be a separate phase if needed

---

**Status**: Analysis complete, proceeding with MEO-focused consolidation

