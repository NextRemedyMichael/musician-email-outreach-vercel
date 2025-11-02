/**
 * Spintax v2 Validator Tests
 * Test suite for validation utilities
 */

const {
  validateResolved,
  validateUniqueness,
  validateCount,
  validateQuality,
  validateForCampaign,
  isValid
} = require('../validator.js');

describe('Spintax v2 Validator', () => {
  describe('validateResolved', () => {
    test('passes for fully resolved variations', () => {
      const variations = [
        'Hi, I want to book a venue',
        'Hello, I want to schedule a club',
        'Hey, I want to arrange a location'
      ];
      const result = validateResolved(variations);
      expect(result.valid).toBe(true);
      expect(result.unresolvedCount).toBe(0);
    });

    test('fails for variations with Spintax syntax', () => {
      const variations = [
        'Hi, I want to book',
        '{Hello|Hey}, I want to schedule'
      ];
      const result = validateResolved(variations);
      expect(result.valid).toBe(false);
      expect(result.unresolvedCount).toBeGreaterThan(0);
    });

    test('fails for non-string variations', () => {
      const variations = [
        'Valid string',
        123,
        'Another valid string'
      ];
      const result = validateResolved(variations);
      expect(result.valid).toBe(false);
    });

    test('fails for non-array input', () => {
      const result = validateResolved('not an array');
      expect(result.valid).toBe(false);
      expect(result.message).toContain('array');
    });

    test('fails for empty strings', () => {
      const variations = [
        'Valid string',
        '',
        'Another valid string'
      ];
      const result = validateResolved(variations);
      expect(result.valid).toBe(false);
    });
  });

  describe('validateUniqueness', () => {
    test('passes for all unique variations', () => {
      const variations = [
        'Hi, I want to book',
        'Hello, I want to schedule',
        'Hey, I want to arrange'
      ];
      const result = validateUniqueness(variations);
      expect(result.valid).toBe(true);
      expect(result.duplicateCount).toBe(0);
      expect(result.uniquenessRatio).toBe(1.0);
    });

    test('fails for duplicate variations', () => {
      const variations = [
        'Hi, I want to book',
        'Hello, I want to schedule',
        'Hi, I want to book'
      ];
      const result = validateUniqueness(variations);
      expect(result.valid).toBe(false);
      expect(result.duplicateCount).toBe(1);
      expect(result.duplicates).toContain('Hi, I want to book');
    });

    test('calculates uniqueness ratio correctly', () => {
      const variations = [
        'Variation 1',
        'Variation 2',
        'Variation 1'
      ];
      const result = validateUniqueness(variations);
      expect(result.uniquenessRatio).toBeCloseTo(0.667, 2);
    });

    test('fails for non-array input', () => {
      const result = validateUniqueness('not an array');
      expect(result.valid).toBe(false);
    });
  });

  describe('validateCount', () => {
    test('passes for valid count', () => {
      const variations = ['V1', 'V2', 'V3', 'V4', 'V5'];
      const result = validateCount(variations);
      expect(result.valid).toBe(true);
      expect(result.count).toBe(5);
    });

    test('fails for too few variations', () => {
      const variations = ['V1', 'V2'];
      const result = validateCount(variations);
      expect(result.valid).toBe(false);
      expect(result.meetsMin).toBe(false);
    });

    test('fails for too many variations', () => {
      const variations = Array(15).fill('V');
      const result = validateCount(variations);
      expect(result.valid).toBe(false);
      expect(result.meetsMax).toBe(false);
    });
  });

  describe('validateQuality', () => {
    test('passes for good quality variations', () => {
      const variations = [
        'This is a good quality variation',
        'This is another good quality variation',
        'And one more good variation'
      ];
      const result = validateQuality(variations);
      expect(result.valid).toBe(true);
      expect(result.issues).toHaveLength(0);
    });

    test('detects empty variations', () => {
      const variations = [
        'Good variation',
        '',
        'Another good variation'
      ];
      const result = validateQuality(variations);
      expect(result.valid).toBe(false);
      expect(result.emptyCount).toBe(1);
    });

    test('detects very short variations', () => {
      const variations = [
        'Good variation',
        'Hi',
        'Another good variation'
      ];
      const result = validateQuality(variations);
      expect(result.valid).toBe(false);
      expect(result.shortCount).toBe(1);
    });
  });

  describe('validateForCampaign', () => {
    test('passes comprehensive validation for good variations', () => {
      const variations = [
        'Hi, I want to book a venue',
        'Hello, I want to schedule a club',
        'Hey, I want to arrange a location',
        'Greetings, I want to set up a space',
        'Hi, I would like to book a spot'
      ];
      const result = validateForCampaign(variations);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
      expect(result.summary).toContain('✅');
    });

    test('fails for unresolved variations', () => {
      const variations = [
        'Hi, I want to {book|schedule}',
        'Hello, I want to arrange',
        'Hey, I want to set up'
      ];
      const result = validateForCampaign(variations);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    test('warns about duplicates', () => {
      const variations = [
        'Hi, I want to book',
        'Hello, I want to schedule',
        'Hi, I want to book',
        'Hey, I want to arrange',
        'Greetings, I want to set up'
      ];
      const result = validateForCampaign(variations);
      expect(result.valid).toBe(false);
    });

    test('provides detailed metadata', () => {
      const variations = [
        'Variation 1',
        'Variation 2',
        'Variation 3'
      ];
      const result = validateForCampaign(variations);
      expect(result).toHaveProperty('resolved');
      expect(result).toHaveProperty('uniqueness');
      expect(result).toHaveProperty('count');
      expect(result).toHaveProperty('quality');
      expect(result).toHaveProperty('timestamp');
    });
  });

  describe('isValid', () => {
    test('returns true for valid variations', () => {
      const variations = [
        'Valid variation 1',
        'Valid variation 2',
        'Valid variation 3'
      ];
      expect(isValid(variations)).toBe(true);
    });

    test('returns false for invalid variations', () => {
      const variations = [
        'Valid variation',
        '{Invalid|Spintax}'
      ];
      expect(isValid(variations)).toBe(false);
    });

    test('returns false for empty array', () => {
      expect(isValid([])).toBe(false);
    });

    test('returns false for non-array input', () => {
      expect(isValid('not an array')).toBe(false);
    });
  });
});

