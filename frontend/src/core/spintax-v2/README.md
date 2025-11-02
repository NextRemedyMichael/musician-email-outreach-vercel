# Spintax v2 - Clean Architecture System

## Overview

Spintax v2 is a complete rewrite of the Spintax processing system with a focus on:

- **Single Source of Truth**: One shared module used by both frontend and backend
- **Pre-Resolution**: All Spintax resolved before campaign creation
- **Full Validation**: Comprehensive checks for data integrity
- **No Runtime Processing**: Gmail send logic only selects from pre-resolved variations
- **Complete Isolation**: v2 is independent from legacy v1 code

## Architecture

```
/core/spintax-v2/
├── README.md           # This file
├── config.js          # Centralized configuration
├── synonymMap.js      # Word/phrase dictionary (shared)
├── engine.js          # Core processing engine
├── validator.js       # Validation utilities
└── tests/
    ├── engine.test.js
    ├── validator.test.js
    └── integration.test.js
```

## Usage

### Frontend (React/ES6)

```javascript
import { convertAndGenerate, validateForCampaign } from '../core/spintax-v2/engine';
import { SPINTAX_CONFIG } from '../core/spintax-v2/config';

const result = convertAndGenerate(plainText, SPINTAX_CONFIG.DEFAULT_VARIATION_COUNT);
const validation = validateForCampaign(result.variations);
```

### Backend (Node.js)

```javascript
const { convertAndGenerate, validateForCampaign } = require('../core/spintax-v2/engine');
const { SPINTAX_CONFIG } = require('../core/spintax-v2/config');

const result = convertAndGenerate(plainText, SPINTAX_CONFIG.DEFAULT_VARIATION_COUNT);
const validation = validateForCampaign(result.variations);
```

## Key Features

### 1. Configuration-Driven

All behavior controlled via `config.js`:
- Variation count (default: 5, range: 3-10)
- Feature flags (subject spinning, debug mode)
- Validation thresholds
- UI preferences

### 2. Comprehensive Validation

- **Resolved Check**: Ensures no `{|}` syntax in final variations
- **Uniqueness Check**: Validates variation diversity
- **Campaign Readiness**: Full validation before DB save

### 3. Rich Metadata

Every generation includes:
- Input type (plain text vs existing Spintax)
- Syntax detection count
- Generated vs requested count
- Uniqueness ratio
- Timestamp

### 4. Backward Compatibility

- Feature flag: `USE_SPINTAX_V2=false` (default)
- v1 remains untouched during rollout
- Gradual migration path

## Flow

```
User Input → detectSpintax() → convertToSpintax() (if needed)
          → generateSpintaxVariations() → validateForCampaign()
          → Store Resolved Variations → Send Email (pick random)
```

## Migration from v1

### Phase 1: Deploy (Current)
- v2 exists alongside v1
- Feature flag OFF by default
- No breaking changes

### Phase 2: Beta Testing
- UI toggle: "Use Spintax v2 (Beta)"
- Users opt-in to test
- Monitor for issues

### Phase 3: Default On
- Set `USE_SPINTAX_V2=true`
- v1 remains as fallback

### Phase 4: Complete
- Delete v1 files
- Remove feature flag
- v2 becomes only system

## Testing

Run tests:
```bash
npm test -- core/spintax-v2/tests/
```

## API Reference

See inline JSDoc comments in each module for detailed API documentation.

## License

Internal use only - part of musician-email-outreach system.

