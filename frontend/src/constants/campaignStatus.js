/**
 * ✅ CAMPAIGN STATUS CONSTANTS - Frontend
 * 
 * Centralized constants to eliminate magic strings and ensure consistency
 * across frontend components.
 */

export const CAMPAIGN_STATUS = {
  DRAFT: 'draft',
  PENDING: 'pending',
  RUNNING: 'running',
  COMPLETED: 'completed'
};

export const PAYMENT_STATUS = {
  UNPAID: 'unpaid',
  PAID: 'paid'
};

export const CONTACT_TIERS = {
  TIER_500: '500',
  TIER_1000: '1000'
};

export const CAMPAIGN_LIMITS = {
  DAILY_EMAIL_QUOTA: 40,
  EMAIL_INTERVAL_BASE_MINUTES: 12,
  EMAIL_INTERVAL_VARIATION_MINUTES: 1
};

// Helper functions for validation
export const isValidCampaignStatus = (status) => {
  return Object.values(CAMPAIGN_STATUS).includes(status);
};

export const isValidPaymentStatus = (status) => {
  return Object.values(PAYMENT_STATUS).includes(status);
};

export const isValidContactTier = (tier) => {
  return Object.values(CONTACT_TIERS).includes(tier);
};