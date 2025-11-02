/**
 * ✅ CAMPAIGN STATUS CONSTANTS
 * 
 * Centralized constants to eliminate magic strings and ensure consistency
 * across frontend and backend components.
 */

const CAMPAIGN_STATUS = {
  DRAFT: 'draft',
  PENDING: 'pending',
  RUNNING: 'running',
  COMPLETED: 'completed'
};

const PAYMENT_STATUS = {
  UNPAID: 'unpaid',
  PAID: 'paid'
};

const CONTACT_TIERS = {
  TIER_500: '500',
  TIER_1000: '1000'
};

const CAMPAIGN_LIMITS = {
  DAILY_EMAIL_QUOTA: 40,
  EMAIL_INTERVAL_BASE_MINUTES: 12,
  EMAIL_INTERVAL_VARIATION_MINUTES: 1
};

// Helper functions for validation
const isValidCampaignStatus = (status) => {
  return Object.values(CAMPAIGN_STATUS).includes(status);
};

const isValidPaymentStatus = (status) => {
  return Object.values(PAYMENT_STATUS).includes(status);
};

const isValidContactTier = (tier) => {
  return Object.values(CONTACT_TIERS).includes(tier);
};

module.exports = {
  CAMPAIGN_STATUS,
  PAYMENT_STATUS,
  CONTACT_TIERS,
  CAMPAIGN_LIMITS,
  isValidCampaignStatus,
  isValidPaymentStatus,
  isValidContactTier
};