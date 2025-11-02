/**
 * Spintax v2 Validation Utilities
 * Ensure data integrity and quality
 * 
 * This module provides comprehensive validation for Spintax variations:
 * - Verify variations are fully resolved (no {} syntax)
 * - Check uniqueness and diversity
 * - Validate campaign readiness
 * 
 * @module spintax-v2/validator
 * @version 2.0.0
 */

// ES6 imports (must be at top for CRA)
import { SPINTAX_CONFIG } from './config.js';

/**
 * Validate that variations are fully resolved (no {|} syntax)
 * 
 * @param {string[]} variations - Array of variations to validate
 * @returns {Object} Validation results
 * @returns {boolean} returns.valid - Whether all variations are fully resolved
 * @returns {number} returns.unresolvedCount - Number of unresolved variations
 * @returns {Array} returns.unresolvedItems - Details of unresolved items
 * @returns {string} returns.message - Human-readable validation message
 * 
 * @example
 * validateResolved(["Hi, I want to book", "Hello, I want to schedule"])
 * // Returns: { valid: true, unresolvedCount: 0, unresolvedItems: [], message: "All variations valid" }
 */
export const validateResolved = (variations) => {
  if (!Array.isArray(variations)) {
    return {
      valid: false,
      unresolvedCount: 1,
      unresolvedItems: [{ index: -1, reason: 'not an array', value: typeof variations }],
      message: 'Variations must be an array'
    };
  }
  
  const unresolvedItems = [];
  
  variations.forEach((variation, index) => {
    if (typeof variation !== 'string') {
      unresolvedItems.push({ 
        index, 
        reason: 'not a string', 
        value: typeof variation 
      });
    } else if (variation.includes('{') || variation.includes('|') || variation.includes('}')) {
      unresolvedItems.push({ 
        index, 
        reason: 'contains Spintax syntax', 
        value: variation.substring(0, 50) + (variation.length > 50 ? '...' : '')
      });
    } else if (variation.trim().length === 0) {
      unresolvedItems.push({ 
        index, 
        reason: 'empty or whitespace only', 
        value: '(empty)' 
      });
    }
  });
  
  return {
    valid: unresolvedItems.length === 0,
    unresolvedCount: unresolvedItems.length,
    unresolvedItems,
    message: unresolvedItems.length > 0 
      ? `${unresolvedItems.length} variation(s) not fully resolved`
      : 'All variations valid'
  };
};

/**
 * Validate uniqueness of variations
 * 
 * @param {string[]} variations - Array of variations to validate
 * @returns {Object} Uniqueness validation results
 * @returns {boolean} returns.valid - Whether all variations are unique
 * @returns {number} returns.uniqueCount - Number of unique variations
 * @returns {number} returns.totalCount - Total number of variations
 * @returns {number} returns.duplicateCount - Number of duplicate variations
 * @returns {number} returns.uniquenessRatio - Ratio of unique to total (0.0 - 1.0)
 * @returns {string[]} returns.duplicates - Array of duplicate values
 * @returns {string} returns.message - Human-readable validation message
 * 
 * @example
 * validateUniqueness(["Hi", "Hello", "Hi"])
 * // Returns: { valid: false, uniqueCount: 2, totalCount: 3, duplicateCount: 1, ... }
 */
export const validateUniqueness = (variations) => {
  if (!Array.isArray(variations)) {
    return {
      valid: false,
      uniqueCount: 0,
      totalCount: 0,
      duplicateCount: 0,
      uniquenessRatio: 0,
      duplicates: [],
      message: 'Variations must be an array'
    };
  }
  
  const unique = new Set(variations);
  const duplicateCount = variations.length - unique.size;
  
  // Find actual duplicate values
  const seen = new Set();
  const duplicates = [];
  
  for (const variation of variations) {
    if (seen.has(variation) && !duplicates.includes(variation)) {
      duplicates.push(variation);
    }
    seen.add(variation);
  }
  
  const uniquenessRatio = variations.length > 0 ? unique.size / variations.length : 0;
  
  const config = SPINTAX_CONFIG || {};
  const threshold = config.MIN_UNIQUENESS_THRESHOLD || 0.8;
  const meetsThreshold = uniquenessRatio >= threshold;
  
  return {
    valid: duplicateCount === 0,
    uniqueCount: unique.size,
    totalCount: variations.length,
    duplicateCount,
    uniquenessRatio,
    duplicates,
    meetsThreshold,
    threshold,
    message: duplicateCount > 0 
      ? `${duplicateCount} duplicate variation(s) found (${Math.round(uniquenessRatio * 100)}% unique)`
      : 'All variations unique'
  };
};

/**
 * Validate variation count meets minimum requirements
 * 
 * @param {string[]} variations - Array of variations to validate
 * @returns {Object} Count validation results
 */
export const validateCount = (variations) => {
  if (!Array.isArray(variations)) {
    return {
      valid: false,
      count: 0,
      message: 'Variations must be an array'
    };
  }
  
  const config = SPINTAX_CONFIG || {};
  const minCount = config.MIN_VARIATION_COUNT || 3;
  const maxCount = config.MAX_VARIATION_COUNT || 10;
  
  const count = variations.length;
  const meetsMin = count >= minCount;
  const meetsMax = count <= maxCount;
  const valid = meetsMin && meetsMax;
  
  let message = 'Variation count valid';
  if (!meetsMin) {
    message = `Not enough variations (${count} < ${minCount} minimum)`;
  } else if (!meetsMax) {
    message = `Too many variations (${count} > ${maxCount} maximum)`;
  }
  
  return {
    valid,
    count,
    minCount,
    maxCount,
    meetsMin,
    meetsMax,
    message
  };
};

/**
 * Validate variation content quality
 * 
 * @param {string[]} variations - Array of variations to validate
 * @returns {Object} Quality validation results
 */
export const validateQuality = (variations) => {
  if (!Array.isArray(variations)) {
    return {
      valid: false,
      issues: ['Not an array'],
      message: 'Variations must be an array'
    };
  }
  
  const issues = [];
  
  // Check for empty variations
  const emptyCount = variations.filter(v => !v || v.trim().length === 0).length;
  if (emptyCount > 0) {
    issues.push(`${emptyCount} empty variation(s)`);
  }
  
  // Check for very short variations (less than 5 characters)
  const shortCount = variations.filter(v => v && v.trim().length < 5).length;
  if (shortCount > 0) {
    issues.push(`${shortCount} very short variation(s) (< 5 chars)`);
  }
  
  // Check for very long variations (more than 5000 characters)
  const longCount = variations.filter(v => v && v.length > 5000).length;
  if (longCount > 0) {
    issues.push(`${longCount} very long variation(s) (> 5000 chars)`);
  }
  
  // Check for variations that are too similar (more than 95% identical)
  const similarPairs = [];
  for (let i = 0; i < variations.length; i++) {
    for (let j = i + 1; j < variations.length; j++) {
      const similarity = calculateSimilarity(variations[i], variations[j]);
      if (similarity > 0.95) {
        similarPairs.push({ i, j, similarity });
      }
    }
  }
  
  if (similarPairs.length > 0) {
    issues.push(`${similarPairs.length} pair(s) of very similar variations (> 95% identical)`);
  }
  
  return {
    valid: issues.length === 0,
    issues,
    emptyCount,
    shortCount,
    longCount,
    similarPairCount: similarPairs.length,
    message: issues.length > 0 ? issues.join('; ') : 'All variations have good quality'
  };
};

/**
 * Calculate similarity between two strings (simple implementation)
 * @private
 */
const calculateSimilarity = (str1, str2) => {
  if (!str1 || !str2) return 0;
  if (str1 === str2) return 1;
  
  const len1 = str1.length;
  const len2 = str2.length;
  const maxLen = Math.max(len1, len2);
  
  if (maxLen === 0) return 1;
  
  // Simple character-by-character comparison
  let matches = 0;
  const minLen = Math.min(len1, len2);
  
  for (let i = 0; i < minLen; i++) {
    if (str1[i] === str2[i]) matches++;
  }
  
  return matches / maxLen;
};

/**
 * Comprehensive validation for campaign creation
 * This is the main validation function to use before saving a campaign
 * 
 * @param {string[]} variations - Array of variations to validate
 * @returns {Object} Complete validation results
 * @returns {boolean} returns.valid - Whether all validations passed
 * @returns {Object} returns.resolved - Resolution validation results
 * @returns {Object} returns.uniqueness - Uniqueness validation results
 * @returns {Object} returns.count - Count validation results
 * @returns {Object} returns.quality - Quality validation results
 * @returns {string} returns.summary - Human-readable validation summary
 * @returns {string[]} returns.errors - Array of error messages
 * @returns {string[]} returns.warnings - Array of warning messages
 * 
 * @example
 * const validation = validateForCampaign(variations);
 * if (validation.valid) {
 *   console.log("✅", validation.summary);
 * } else {
 *   console.error("❌", validation.errors);
 * }
 */
export const validateForCampaign = (variations) => {
  const resolved = validateResolved(variations);
  const uniqueness = validateUniqueness(variations);
  const count = validateCount(variations);
  const quality = validateQuality(variations);
  
  // Determine if all critical validations pass
  const allValid = resolved.valid && uniqueness.valid && count.valid;
  
  // Collect errors and warnings
  const errors = [];
  const warnings = [];
  
  if (!resolved.valid) {
    errors.push(resolved.message);
  }
  
  if (!uniqueness.valid) {
    if (uniqueness.meetsThreshold) {
      warnings.push(uniqueness.message);
    } else {
      errors.push(uniqueness.message);
    }
  }
  
  if (!count.valid) {
    errors.push(count.message);
  }
  
  if (!quality.valid) {
    warnings.push(quality.message);
  }
  
  // Generate summary
  let summary;
  if (allValid && quality.valid) {
    summary = `✅ ${variations.length} valid, unique, fully-resolved variations`;
  } else if (allValid) {
    summary = `⚠️ ${variations.length} variations valid but with quality warnings`;
  } else {
    summary = `❌ Validation failed: ${errors.join('; ')}`;
  }
  
  return {
    valid: allValid,
    resolved,
    uniqueness,
    count,
    quality,
    summary,
    errors,
    warnings,
    timestamp: new Date().toISOString()
  };
};

/**
 * Quick validation check (lightweight version)
 * 
 * @param {string[]} variations - Array of variations to validate
 * @returns {boolean} True if variations are valid
 */
export const isValid = (variations) => {
  if (!Array.isArray(variations) || variations.length === 0) {
    return false;
  }
  
  // Quick checks
  for (const variation of variations) {
    if (typeof variation !== 'string') return false;
    if (variation.trim().length === 0) return false;
    if (variation.includes('{') || variation.includes('|') || variation.includes('}')) return false;
  }
  
  return true;
};

/**
 * Assert that variations are valid (throws error if not)
 * Useful for defensive programming
 * 
 * @param {string[]} variations - Array of variations to validate
 * @throws {Error} If variations are invalid
 */
export const assertValid = (variations) => {
  const validation = validateForCampaign(variations);
  
  if (!validation.valid) {
    const error = new Error(`Spintax validation failed: ${validation.summary}`);
    error.validation = validation;
    throw error;
  }
};

// Export for CommonJS (Node.js)
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    validateResolved,
    validateUniqueness,
    validateCount,
    validateQuality,
    validateForCampaign,
    isValid,
    assertValid
  };
}

// Default export for ES6
export default {
  validateResolved,
  validateUniqueness,
  validateCount,
  validateQuality,
  validateForCampaign,
  isValid,
  assertValid
};

