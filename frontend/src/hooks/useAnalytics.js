/**
 * ANALYTICS REACT QUERY HOOKS (Phase 6A)
 * 
 * Purpose: Client-side hooks for accessing pre-aggregated analytics data
 * 
 * Features:
 * - Campaign-level analytics
 * - User-level analytics
 * - Dashboard summary
 * - Automatic refresh (5-minute intervals)
 * - Client-side caching via React Query
 * 
 * Usage:
 * import { useCampaignAnalytics, useDashboardAnalytics } from '../hooks/useAnalytics';
 * 
 * const { data, isLoading, error } = useCampaignAnalytics(campaignId);
 */

import { useQuery } from '@tanstack/react-query';
import axiosInstance from '../utils/axios'; // ✅ Fixed: Use the proper axios instance

// Note: The axiosInstance from utils/axios already handles authentication
// via an interceptor that adds the Bearer token before each request.
// We don't need to manually add the token here.

/**
 * Hook: Get analytics for a specific campaign
 * 
 * @param {string} campaignId - Campaign ID
 * @returns {Object} React Query result
 */
export const useCampaignAnalytics = (campaignId) => {
  return useQuery({
    queryKey: ['analytics', 'campaign', campaignId],
    queryFn: async () => {
      const response = await axiosInstance.get(`/api/analytics/campaign/${campaignId}`);
      return response.data;
    },
    enabled: !!campaignId, // Only run if campaignId exists
    staleTime: 10 * 60 * 1000, // 10 minutes (Priority 1: increased from 5min)
    cacheTime: 30 * 60 * 1000, // 30 minutes (Priority 1: increased from 10min)
    refetchInterval: false, // ❌ DISABLED: No auto-polling (Priority 1 quick win)
    refetchOnWindowFocus: true, // Refresh when user returns to tab
    retry: 2, // Retry failed requests twice
    onError: (error) => {
      console.error(`❌ [Analytics] Error fetching campaign analytics:`, error);
    }
  });
};

/**
 * Hook: Get analytics for current user (all campaigns)
 * 
 * @param {string} userId - User ID
 * @returns {Object} React Query result
 */
export const useUserAnalytics = (userId) => {
  return useQuery({
    queryKey: ['analytics', 'user', userId],
    queryFn: async () => {
      const response = await axiosInstance.get(`/api/analytics/user/${userId}`);
      return response.data;
    },
    enabled: !!userId, // Only run if userId exists
    staleTime: 10 * 60 * 1000, // 10 minutes (Priority 1: standardized)
    cacheTime: 30 * 60 * 60 * 1000, // 30 minutes (Priority 1: standardized)
    refetchInterval: false, // ❌ DISABLED: No auto-polling (Priority 1 quick win)
    refetchOnWindowFocus: true, // ✅ ENABLED: Refresh when user returns to tab
    retry: 2,
    onError: (error) => {
      console.error(`❌ [Analytics] Error fetching user analytics:`, error);
    }
  });
};

/**
 * Hook: Get dashboard summary for current user
 * 
 * Includes:
 * - Overview (total campaigns, emails sent, active campaigns)
 * - Recent campaigns (last 10)
 * - Quota usage (today)
 * 
 * @returns {Object} React Query result
 */
export const useDashboardAnalytics = () => {
  return useQuery({
    queryKey: ['analytics', 'dashboard'],
    queryFn: async () => {
      const response = await axiosInstance.get('/api/analytics/dashboard');
      return response.data;
    },
    staleTime: 10 * 60 * 1000, // 10 minutes (Priority 1: increased from 5min)
    cacheTime: 30 * 60 * 1000, // 30 minutes (Priority 1: increased from 10min)
    refetchInterval: false, // ❌ DISABLED: No auto-polling (Priority 1 quick win)
    refetchOnWindowFocus: true, // Refresh when user returns to tab
    retry: 2,
    onError: (error) => {
      console.error(`❌ [Analytics] Error fetching dashboard analytics:`, error);
    }
  });
};

/**
 * Hook: Get global platform analytics
 * 
 * @returns {Object} React Query result
 */
export const useGlobalAnalytics = () => {
  return useQuery({
    queryKey: ['analytics', 'global'],
    queryFn: async () => {
      const response = await axiosInstance.get('/api/analytics/global');
      return response.data;
    },
    staleTime: 10 * 60 * 1000, // 10 minutes (Priority 1: standardized)
    cacheTime: 30 * 60 * 1000, // 30 minutes (Priority 1: standardized)
    refetchInterval: false, // ❌ DISABLED: No auto-polling (Priority 1 quick win)
    refetchOnWindowFocus: true, // ✅ ENABLED: Refresh when user returns to tab
    retry: 2,
    onError: (error) => {
      console.error(`❌ [Analytics] Error fetching global analytics:`, error);
    }
  });
};

/**
 * Hook: Manually trigger aggregation for a campaign
 * 
 * Note: This is for testing/backfilling only
 * Normally aggregation happens via scheduled jobs
 * 
 * @param {string} campaignId - Campaign ID
 * @returns {Function} Mutation function
 */
export const useManualAggregation = () => {
  return async (campaignId) => {
    try {
      const response = await axiosInstance.post(`/api/analytics/aggregate/${campaignId}`);
      console.log(`✅ [Analytics] Manual aggregation triggered for ${campaignId}`);
      return response.data;
    } catch (error) {
      console.error(`❌ [Analytics] Error triggering manual aggregation:`, error);
      throw error;
    }
  };
};

/**
 * Query keys for invalidation
 * 
 * Usage:
 * import { queryClient } from '../config/queryClient';
 * import { ANALYTICS_QUERY_KEYS } from '../hooks/useAnalytics';
 * 
 * queryClient.invalidateQueries(ANALYTICS_QUERY_KEYS.campaign(campaignId));
 */
export const ANALYTICS_QUERY_KEYS = {
  all: ['analytics'],
  campaign: (campaignId) => ['analytics', 'campaign', campaignId],
  user: (userId) => ['analytics', 'user', userId],
  dashboard: () => ['analytics', 'dashboard'],
  global: () => ['analytics', 'global']
};

/**
 * Helper: Invalidate all analytics queries
 * 
 * Call this after major data changes (e.g., campaign completed)
 * 
 * @param {QueryClient} queryClient - React Query client
 */
export const invalidateAllAnalytics = (queryClient) => {
  queryClient.invalidateQueries(ANALYTICS_QUERY_KEYS.all);
  console.log('🔄 [Analytics] All analytics queries invalidated');
};

/**
 * Helper: Invalidate campaign analytics
 * 
 * @param {QueryClient} queryClient - React Query client
 * @param {string} campaignId - Campaign ID
 */
export const invalidateCampaignAnalytics = (queryClient, campaignId) => {
  queryClient.invalidateQueries(ANALYTICS_QUERY_KEYS.campaign(campaignId));
  console.log(`🔄 [Analytics] Campaign ${campaignId} analytics invalidated`);
};

export default {
  useCampaignAnalytics,
  useUserAnalytics,
  useDashboardAnalytics,
  useGlobalAnalytics,
  useManualAggregation,
  ANALYTICS_QUERY_KEYS,
  invalidateAllAnalytics,
  invalidateCampaignAnalytics
};

