# Environment Variables for Spintax v2

## Backend (.env)

Add these variables to your backend `.env` file:

```bash
# Spintax v2 Feature Flag
# Set to 'true' to enable Spintax v2 (new validation system)
# Set to 'false' to use Spintax v1 (legacy system)
# Default: false (v1)
USE_SPINTAX_V2=false

# Subject Spintax Feature Flag
# Set to 'true' to enable Spintax processing for email subjects
# Set to 'false' to use plain subjects
# Default: false
SPINTAX_SUBJECT_ENABLED=false
```

## Frontend

No environment variables needed for frontend. The Spintax v2 toggle is controlled via UI checkbox in the campaign creation form.

## Enabling Spintax v2

### Option 1: UI Toggle (Recommended for Testing)
1. Open the campaign creation modal
2. Check the "🌀 Spintax v2 (Beta)" checkbox
3. This enables v2 for that session only

### Option 2: Backend Feature Flag (For Production Rollout)
1. Set `USE_SPINTAX_V2=true` in backend `.env`
2. Restart the backend server
3. Backend will use v2 for validation and preview generation

## Verification

After enabling v2, you should see:
- `🌀 [Spintax v2] Using version: v2` in backend logs
- Metadata panel in the Spintax preview modal (frontend)
- Validation summary in console logs
- Enhanced error messages with validation details

## Migration Path

### Phase 1: Beta Testing (Current)
- `USE_SPINTAX_V2=false` (default)
- Users can opt-in via UI toggle
- Both v1 and v2 run in parallel

### Phase 2: Default On
- `USE_SPINTAX_V2=true`
- v2 becomes default
- v1 remains as fallback

### Phase 3: Complete Migration
- Remove v1 files
- Remove feature flag
- v2 becomes only system

