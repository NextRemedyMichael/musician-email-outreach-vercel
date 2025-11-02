/**
 * Campaign Validation Module
 * 
 * Extracted from emailCampaigns.js as part of Phase 3 refactor
 * Contains all validation logic for campaign creation and updates
 */

const { validateForCampaign } = require("../core/spintax-v2/validator");

// Feature flag for subject spinning (matches emailCampaigns.js)
const SPINTAX_SUBJECT_ENABLED = process.env.SPINTAX_SUBJECT_ENABLED === 'true';
const USE_SPINTAX_V2 = true; // Spintax v2 is now default

/**
 * Validate campaign creation data
 * @param {Object} data - Campaign data from request body
 * @returns {Object} - { valid: boolean, errors: array, normalizedData: object }
 */
function validateCampaignCreation(data) {
  const {
    emailSubject,
    emailBody,
    recipients,
    contactTier,
    searchTerm,
    gmailAccount,
    name,
    emailContent,
    contentVariations
  } = data;

  // ✅ CLEAN: Use standard fields only
  const emailSubjectValue = emailSubject || name;
  const emailBodyValue = emailBody || emailContent;

  // Collect all validation errors to show comprehensive feedback
  const validationErrors = [];

  // Email Subject validation with fallback
  if (!emailSubjectValue || emailSubjectValue.trim() === '') {
    validationErrors.push('Email subject is required');
  }

  // Email Body validation with fallback  
  if (!emailBodyValue || emailBodyValue.trim() === '') {
    validationErrors.push('Email content is required');
  }

  // Search Term validation
  if (!searchTerm || searchTerm.trim() === '') {
    validationErrors.push('Search term is required');
  }

  // Contact Tier validation
  if (!contactTier || !["500", "1000"].includes(contactTier)) {
    validationErrors.push('Valid contact tier must be selected (500 or 1000)');
  }

  // Gmail Account validation
  if (!gmailAccount || gmailAccount.trim() === '') {
    validationErrors.push('Gmail account must be selected');
  }

  // Use provided pre-spun variations, or empty if none provided
  let finalContentVariations = contentVariations && Array.isArray(contentVariations) && contentVariations.length > 0 
    ? contentVariations 
    : [];

  // ✅ Spintax v2: Validate variations if v2 is enabled
  if (USE_SPINTAX_V2 && finalContentVariations.length > 0) {
    const validation = validateForCampaign(finalContentVariations);
    
    if (!validation.valid) {
      console.error('🌀 [Spintax v2] Validation failed:', validation.summary);
      console.error('🌀 [Spintax v2] Errors:', validation.errors);
      
      validationErrors.push({
        type: 'spintax_validation',
        message: 'Invalid content variations',
        details: validation.summary,
        errors: validation.errors,
        warnings: validation.warnings
      });
    } else {
      console.log('🌀 [Spintax v2] Validation passed:', validation.summary);
      console.log('🌀 [Spintax v2] Metadata:', {
        resolvedCheck: validation.resolved.valid,
        uniquenessRatio: validation.uniqueness.uniquenessRatio,
        variationCount: validation.count.count
      });
    }
  }

  // Calculate amount based on tier
  const amount = contactTier === "1000" ? 25 : 15;

  // Return validation result
  return {
    valid: validationErrors.length === 0,
    errors: validationErrors,
    normalizedData: {
      emailSubject: emailSubjectValue,
      emailBody: emailBodyValue,
      contentVariations: finalContentVariations,
      searchTerm,
      contactTier,
      gmailAccount,
      amount
    }
  };
}

/**
 * Validate campaign update data
 * @param {Object} data - Update data from request body
 * @returns {Object} - { valid: boolean, errors: array }
 */
function validateCampaignUpdate(data) {
  const validationErrors = [];
  
  // Add specific validation rules for updates
  // (Can be expanded based on what fields are allowed to be updated)
  
  return {
    valid: validationErrors.length === 0,
    errors: validationErrors
  };
}

/**
 * Validate email address format
 * @param {string} email - Email address to validate
 * @returns {boolean}
 */
function isValidEmail(email) {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email);
}

/**
 * Validate Gmail account format
 * @param {string} gmailAccount - Gmail account to validate
 * @returns {boolean}
 */
function isValidGmailAccount(gmailAccount) {
  if (!gmailAccount || typeof gmailAccount !== 'string') {
    return false;
  }
  return gmailAccount.trim().length > 0 && isValidEmail(gmailAccount);
}

/**
 * Validate contact tier value
 * @param {string} tier - Contact tier (500 or 1000)
 * @returns {boolean}
 */
function isValidContactTier(tier) {
  return ["500", "1000"].includes(tier);
}

module.exports = {
  validateCampaignCreation,
  validateCampaignUpdate,
  isValidEmail,
  isValidGmailAccount,
  isValidContactTier,
  SPINTAX_SUBJECT_ENABLED,
  USE_SPINTAX_V2
};

