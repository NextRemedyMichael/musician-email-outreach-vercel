# 🏷️ Scrub File Tags Summary

**Generated**: October 23, 2025  
**Purpose**: Visual markers for redundant code identified in Bidirectional Repository Audit

---

## 📝 Tagging Convention

All redundant files have been tagged with inline comments at the top:

```javascript
// @SCRUB-MEO — redundant or outdated in Musician Email Outreach
// OR
// @SCRUB-AFC — redundant or outdated in Automated Fan Creator
```

### Tag Format

```javascript
// @SCRUB-{REPO} — redundant or outdated in {Full Repo Name}
// {Brief reason for redundancy}
// Identified in Bidirectional Repository Audit (Oct 2025)
// See: BIDIRECTIONAL_REPO_SCRUB_AUDIT.md, Phase {X}
// Status: {READY FOR DELETION | READY FOR MERGE | REVIEW REQUIRED}
// Lines: {count} | Redundancy: {percentage}%
```

---

## 🔴 MEO Files Tagged with @SCRUB-MEO

### Frontend Hooks (READY FOR DELETION)

| File | Lines | Status | Reason |
|------|-------|--------|--------|
| `frontend/src/hooks/useAnalytics.js` | 224 | ✅ Tagged | Superseded by useCampaignData({ mode: 'analytics' }) |
| `frontend/src/hooks/useDashboard.js` | 153 | ✅ Tagged | Superseded by useCampaignData({ mode: 'aggregate' }) |
| `frontend/src/hooks/useUnifiedCampaigns.js` | 97 | ✅ Tagged | Legacy from Phase 3-6 unification |
| `frontend/src/hooks/useCampaigns.js` | 61 | ✅ Tagged | Old list hook, superseded |

**Total**: 535 lines ready for deletion

### Backend Utils (READY FOR DELETION)

| File | Lines | Status | Reason |
|------|-------|--------|--------|
| `backend/utils/spintax-v1-legacy.js` | 209 | ✅ Tagged | Explicitly deprecated, use spintax-v2 |

**Total**: 209 lines ready for deletion

### Backend Routes/Controllers (REVIEW REQUIRED - NOT YET TAGGED)

| File | Lines | Status | Reason |
|------|-------|--------|--------|
| `backend/routes/emailCampaigns.js` | 4,648 | ⏳ Pending | Monolithic, needs refactoring not deletion |
| `backend/routes/campaignData.js` | 1,186 | ⏳ Pending | Overlaps with services, needs review |
| `backend/utils/campaignSummary.js` | 380 | ⏳ Pending | May overlap with campaignData |
| `backend/utils/cacheManager.js` | 195 | ⏳ Pending | Simple wrapper, review needed |
| `backend/utils/auditLogger.js` | 220 | ⏳ Pending | Could use standard logger |

**Note**: These files require manual review before tagging as they may contain unique logic.

---

## 🟠 AFC Files Tagged with @SCRUB-AFC

### Backend Routes (READY FOR DELETION/MERGE)

| File | Lines | Status | Reason |
|------|-------|--------|--------|
| `backend/routes/debug-v2.js` | 83 | ✅ Tagged | Debug route, security risk |
| `backend/routes/accounts-v2.js` | 249 | ⏳ Pending | Versioned duplicate, needs merge |
| `backend/routes/auth-v2.js` | 214 | ⏳ Pending | Versioned duplicate, needs merge |
| `backend/routes/emailCampaignRoutes.v2.js` | 58 | ⏳ Pending | Versioned duplicate, needs merge |

### Backend Test Files (READY FOR DELETION - NOT YET TAGGED)

**These files should be tagged and deleted immediately**:

| File | Lines | Status | Reason |
|------|-------|--------|--------|
| `backend/test-backend.js` | ~100 | ⏳ Pending | Test file in production code |
| `backend/test-performance-optimization.js` | ~150 | ⏳ Pending | Test file in production code |
| `backend/test-quota-optimization.js` | ~120 | ⏳ Pending | Test file in production code |
| `backend/test-server.js` | ~80 | ⏳ Pending | Test file in production code |
| `backend/env-audit.js` | ~50 | ⏳ Pending | Audit script in source |
| `backend/quick-test.js` | ~50 | ⏳ Pending | Test script in source |
| `backend/validate-env.js` | ~60 | ⏳ Pending | Should be in scripts/ |
| `backend/validate-gmail-v2.js` | ~80 | ⏳ Pending | Should be in scripts/ |

**Total**: ~690 lines ready for deletion

### Backend Config (CRITICAL SECURITY - READY FOR IMMEDIATE DELETION)

**🔴🔴 IMMEDIATE ACTION REQUIRED**:

| File | Lines | Status | Reason |
|------|-------|--------|--------|
| `backend/config/decoded-firebase.json` | N/A | 🚨 CRITICAL | Exposed service account credentials |
| `backend/config/encoded.txt` | N/A | 🚨 CRITICAL | Exposed credentials |
| `backend/config/firebase-one-line.json` | N/A | 🚨 CRITICAL | Exposed credentials |
| `backend/config/firebaseConfig.json` | N/A | 🚨 CRITICAL | May contain raw credentials |

**Status**: These files expose Firebase credentials and must be deleted IMMEDIATELY.  
**Action Required**: Delete files → Rotate Firebase service account key → Update gitignore

### Root Test Files (READY FOR DELETION - NOT YET TAGGED)

| File | Lines | Status | Reason |
|------|-------|--------|--------|
| `test-gmail-v2.js` | ~100 | ⏳ Pending | Test in production code |
| `test-oauth-flow.js` | ~80 | ⏳ Pending | Test in production code |
| `test-server.js` | ~50 | ⏳ Pending | Test in production code |

**Total**: ~230 lines ready for deletion

---

## 📊 Tagging Progress

### Phase 1 Files (Safe Deletes)

| Category | Total Files | Tagged | Pending | % Complete |
|----------|-------------|--------|---------|------------|
| **MEO Hooks** | 4 | 4 | 0 | 100% |
| **MEO Utils** | 1 | 1 | 0 | 100% |
| **AFC Debug Routes** | 1 | 1 | 0 | 100% |
| **AFC Test Files** | 11 | 0 | 11 | 0% |
| **AFC Config** | 4 | 0 | 4 | 0% |
| **AFC Root Tests** | 3 | 0 | 3 | 0% |
| **TOTAL** | **24** | **6** | **18** | **25%** |

### Phase 2 Files (Merge/Consolidate)

| Category | Total Files | Tagged | Pending | % Complete |
|----------|-------------|--------|---------|------------|
| **AFC Versioned Routes** | 3 | 0 | 3 | 0% |
| **AFC Versioned Controllers** | 1 | 0 | 1 | 0% |
| **TOTAL** | **4** | **0** | **4** | **0%** |

### Phase 3 Files (Manual Review)

| Category | Total Files | Tagged | Pending | % Complete |
|----------|-------------|--------|---------|------------|
| **MEO Route Refactor** | 1 | 0 | 1 | 0% |
| **MEO Utils Review** | 4 | 0 | 4 | 0% |
| **TOTAL** | **5** | **0** | **5** | **0%** |

**Overall Progress**: 6 / 33 files tagged (**18% complete**)

---

## 🔍 How to Find Tagged Files

### VS Code Search

1. Open Command Palette (Cmd+Shift+P / Ctrl+Shift+P)
2. Type "Search: Find in Files"
3. Search for: `@SCRUB-MEO` or `@SCRUB-AFC`
4. Review results

### Terminal Search

```bash
# Find all tagged MEO files
grep -r "@SCRUB-MEO" . --exclude-dir=node_modules --exclude-dir=build

# Find all tagged AFC files
grep -r "@SCRUB-AFC" _ref/fan-creator-backend-main/ --exclude-dir=node_modules

# Count tagged files
grep -r "@SCRUB-MEO" . --exclude-dir=node_modules --exclude-dir=build | wc -l
```

### Git Search

```bash
# See tagged files that are modified
git diff --name-only | xargs grep -l "@SCRUB-"

# List all files with tags (staged and unstaged)
git ls-files | xargs grep -l "@SCRUB-" 2>/dev/null
```

---

## ⚠️ Important Notes

### DO NOT Delete Tagged Files Yet

1. **Tags are for identification only** - do not delete files until Phase 1 execution
2. **Review each tag** - ensure the rationale is correct
3. **Check for imports** - verify no active code depends on tagged files
4. **Test first** - run tests before and after deletion
5. **Use git branches** - create backup branches before cleanup

### Before Deleting ANY Tagged File

```bash
# 1. Search for imports of the file
grep -r "useAnalytics" frontend/src/ --exclude-dir=node_modules

# 2. Check git history
git log --oneline --follow frontend/src/hooks/useAnalytics.js

# 3. Run tests
npm test

# 4. Create backup branch
git checkout -b pre-cleanup-backup

# 5. Then delete
git rm frontend/src/hooks/useAnalytics.js
```

---

## 🚀 Next Steps

### Immediate (Today)

1. **🔴 CRITICAL**: Tag and delete AFC credential files
   ```bash
   cd _ref/fan-creator-backend-main/backend/config/
   rm decoded-firebase.json encoded.txt firebase-one-line.json
   ```

2. **Review tagged files**: Manually verify each tagged file is truly redundant

### Week 1

3. **Tag remaining Phase 1 files**: AFC test files, root scripts
4. **Verify no active imports**: Check all tagged files
5. **Execute Phase 1 deletions**: Archive docs, delete redundant code

### Week 2-3

6. **Tag Phase 2 files**: Versioned routes and controllers
7. **Begin consolidation**: Merge versioned files

### Week 4+

8. **Tag Phase 3 files**: Files requiring refactoring
9. **Execute refactoring**: Break apart monolithic files

---

## 📋 Tag Checklist Template

When tagging a file, ensure it includes:

- [ ] `@SCRUB-{REPO}` prefix
- [ ] Brief reason for redundancy
- [ ] Reference to audit document
- [ ] Phase number
- [ ] Status (READY FOR DELETION | REVIEW REQUIRED | MERGE NEEDED)
- [ ] Line count
- [ ] Redundancy percentage (if applicable)

---

**Last Updated**: October 23, 2025  
**Tagged Files**: 6 / 33 (18%)  
**Next Review**: After Phase 1 completion

