/**
 * Spintax v2 Integration Tests
 * End-to-end tests simulating real campaign creation flow
 */

const { convertAndGenerate } = require('../engine.js');
const { validateForCampaign } = require('../validator.js');

describe('Spintax v2 Integration', () => {
  describe('Campaign Creation Flow', () => {
    test('complete flow: plain text to validated variations', () => {
      // Step 1: User types plain text
      const userInput = 'Hi, I want to book a venue for my show';

      // Step 2: Convert and generate variations
      const result = convertAndGenerate(userInput, 5);

      expect(result.success).toBe(true);
      expect(result.variations).toBeInstanceOf(Array);
      expect(result.variations.length).toBeGreaterThan(0);

      // Step 3: Validate variations for campaign
      const validation = validateForCampaign(result.variations);

      expect(validation.valid).toBe(true);
      expect(validation.errors).toHaveLength(0);

      // Step 4: Verify all variations are clean
      result.variations.forEach(variation => {
        expect(variation).not.toContain('{');
        expect(variation).not.toContain('|');
        expect(variation).not.toContain('}');
        expect(variation.length).toBeGreaterThan(0);
      });
    });

    test('handles existing Spintax syntax', () => {
      const userInput = '{Hi|Hello|Hey}, I want to {book|schedule} a {venue|club}';

      const result = convertAndGenerate(userInput, 5);

      expect(result.success).toBe(true);
      expect(result.metadata.inputType).toBe('spintax');

      const validation = validateForCampaign(result.variations);
      expect(validation.valid).toBe(true);
    });

    test('generates unique variations with complex text', () => {
      const userInput = `Hi,

I hope you're well. I wanted to check if you have any availability to book a show at your venue. We're a band looking to perform in your area.

Let me know if you're interested.

Thanks!`;

      const result = convertAndGenerate(userInput, 5);

      expect(result.success).toBe(true);
      expect(result.variations.length).toBeGreaterThan(0);

      // Check uniqueness
      const unique = new Set(result.variations);
      expect(unique.size).toBe(result.variations.length);

      // Validate
      const validation = validateForCampaign(result.variations);
      expect(validation.resolved.valid).toBe(true);
    });

    test('preserves line breaks and formatting', () => {
      const userInput = `Hi,

I want to book a venue.

Thanks!`;

      const result = convertAndGenerate(userInput, 3);

      expect(result.success).toBe(true);

      // Check that line breaks are preserved
      result.variations.forEach(variation => {
        expect(variation).toContain('\n');
      });
    });
  });

  describe('Error Handling', () => {
    test('handles empty input gracefully', () => {
      const result = convertAndGenerate('', 5);

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.variations).toEqual([]);
    });

    test('handles null input', () => {
      const result = convertAndGenerate(null, 5);

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    test('handles undefined input', () => {
      const result = convertAndGenerate(undefined, 5);

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });
  });

  describe('Real-World Scenarios', () => {
    test('music venue booking email', () => {
      const email = 'Hi, I want to book your venue for a show next month. Do you have any availability?';

      const result = convertAndGenerate(email, 5);
      const validation = validateForCampaign(result.variations);

      expect(result.success).toBe(true);
      expect(validation.valid).toBe(true);
      expect(result.variations.length).toBe(5);
    });

    test('follow-up email', () => {
      const email = 'Hi, just checking in to see if you received my previous email about booking a show. Thanks!';

      const result = convertAndGenerate(email, 5);
      const validation = validateForCampaign(result.variations);

      expect(result.success).toBe(true);
      expect(validation.valid).toBe(true);
    });

    test('detailed booking inquiry', () => {
      const email = `Hi,

I hope this message finds you well. I'm reaching out on behalf of our band, and we're looking to book a show at your venue.

We're planning a tour for next month and would love to perform at your space. Do you have any availability during that time?

Looking forward to hearing from you.

Thanks!`;

      const result = convertAndGenerate(email, 5);
      const validation = validateForCampaign(result.variations);

      expect(result.success).toBe(true);
      expect(validation.valid).toBe(true);
      expect(result.variations.length).toBeGreaterThan(0);
    });
  });

  describe('Performance', () => {
    test('generates variations quickly', () => {
      const startTime = Date.now();

      const result = convertAndGenerate('Hi, I want to book a venue', 5);

      const duration = Date.now() - startTime;

      expect(result.success).toBe(true);
      expect(duration).toBeLessThan(1000); // Should complete in less than 1 second
    });

    test('handles large text efficiently', () => {
      const largeText = `Hi, I want to book a venue. `.repeat(50);

      const startTime = Date.now();
      const result = convertAndGenerate(largeText, 5);
      const duration = Date.now() - startTime;

      expect(result.success).toBe(true);
      expect(duration).toBeLessThan(2000); // Should complete in less than 2 seconds
    });
  });
});

