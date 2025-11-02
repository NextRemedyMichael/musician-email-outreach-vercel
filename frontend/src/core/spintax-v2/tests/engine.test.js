/**
 * Spintax v2 Engine Tests
 * Test suite for core engine functionality
 */

const {
  detectSpintax,
  convertToSpintax,
  processSpintax,
  generateSpintaxVariations,
  convertAndGenerate
} = require('../engine.js');

describe('Spintax v2 Engine', () => {
  describe('detectSpintax', () => {
    test('detects Spintax syntax', () => {
      const result = detectSpintax('Hi, I want to {book|schedule} a venue');
      expect(result.hasSpintax).toBe(true);
      expect(result.syntaxCount).toBe(1);
      expect(result.matches).toHaveLength(1);
    });

    test('detects multiple Spintax groups', () => {
      const result = detectSpintax('{Hi|Hello}, I want to {book|schedule}');
      expect(result.hasSpintax).toBe(true);
      expect(result.syntaxCount).toBe(2);
    });

    test('returns false for plain text', () => {
      const result = detectSpintax('Hi, I want to book a venue');
      expect(result.hasSpintax).toBe(false);
      expect(result.syntaxCount).toBe(0);
    });

    test('handles empty input', () => {
      const result = detectSpintax('');
      expect(result.hasSpintax).toBe(false);
      expect(result.syntaxCount).toBe(0);
    });
  });

  describe('convertToSpintax', () => {
    test('converts plain text to Spintax', () => {
      const result = convertToSpintax('Hi, I want to book a venue');
      expect(result).toContain('{');
      expect(result).toContain('|');
      expect(result).toContain('}');
    });

    test('preserves existing Spintax syntax', () => {
      const input = '{Hi|Hello}, I want to {book|schedule}';
      const result = convertToSpintax(input);
      expect(result).toContain('{Hi|Hello}');
    });

    test('handles empty input', () => {
      const result = convertToSpintax('');
      expect(result).toBe('');
    });
  });

  describe('processSpintax', () => {
    test('resolves Spintax to single option', () => {
      const result = processSpintax('{book|schedule}');
      expect(['book', 'schedule']).toContain(result);
      expect(result).not.toContain('{');
      expect(result).not.toContain('|');
    });

    test('resolves multiple Spintax groups', () => {
      const result = processSpintax('{Hi|Hello}, I {book|schedule}');
      expect(result).not.toContain('{');
      expect(result).not.toContain('|');
      expect(result).not.toContain('}');
    });

    test('handles text with no Spintax', () => {
      const input = 'Plain text';
      const result = processSpintax(input);
      expect(result).toBe(input);
    });

    test('handles empty input', () => {
      const result = processSpintax('');
      expect(result).toBe('');
    });
  });

  describe('generateSpintaxVariations', () => {
    test('generates requested number of variations', () => {
      const input = '{Hi|Hello|Hey}, I want to {book|schedule|arrange}';
      const result = generateSpintaxVariations(input, 5);
      expect(result).toBeInstanceOf(Array);
      expect(result.length).toBeGreaterThan(0);
      expect(result.length).toBeLessThanOrEqual(5);
    });

    test('all variations are unique', () => {
      const input = '{Hi|Hello|Hey|Greetings}, I want to {book|schedule|arrange|set up}';
      const result = generateSpintaxVariations(input, 5);
      const unique = new Set(result);
      expect(unique.size).toBe(result.length);
    });

    test('all variations are fully resolved', () => {
      const input = '{Hi|Hello}, I {book|schedule}';
      const result = generateSpintaxVariations(input, 3);
      result.forEach(variation => {
        expect(variation).not.toContain('{');
        expect(variation).not.toContain('|');
        expect(variation).not.toContain('}');
      });
    });

    test('handles empty input', () => {
      const result = generateSpintaxVariations('', 5);
      expect(result).toEqual([]);
    });
  });

  describe('convertAndGenerate', () => {
    test('successfully converts and generates variations', () => {
      const result = convertAndGenerate('Hi, I want to book a venue', 5);
      expect(result.success).toBe(true);
      expect(result.variations).toBeInstanceOf(Array);
      expect(result.variations.length).toBeGreaterThan(0);
      expect(result.spintaxText).toBeDefined();
      expect(result.metadata).toBeDefined();
    });

    test('detects existing Spintax', () => {
      const result = convertAndGenerate('{Hi|Hello}, I {book|schedule}', 3);
      expect(result.success).toBe(true);
      expect(result.metadata.inputType).toBe('spintax');
    });

    test('detects plain text', () => {
      const result = convertAndGenerate('Hi, I want to book', 3);
      expect(result.success).toBe(true);
      expect(result.metadata.inputType).toBe('plain');
    });

    test('handles empty input', () => {
      const result = convertAndGenerate('', 5);
      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    test('includes metadata', () => {
      const result = convertAndGenerate('Hi, I want to book', 5);
      expect(result.metadata).toHaveProperty('generatedCount');
      expect(result.metadata).toHaveProperty('requestedCount');
      expect(result.metadata).toHaveProperty('uniquenessRatio');
      expect(result.metadata).toHaveProperty('timestamp');
    });
  });
});

