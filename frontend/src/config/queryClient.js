/**
 * React Query Configuration
 * 
 * Provides client-side caching with smart invalidation for:
 * - Campaign lists (EmailCampaigns page)
 * - Dashboard statistics
 * 
 * Key Features:
 * - Instant UI with stale-while-revalidate pattern
 * - Automatic background refetching for running campaigns
 * - Event-driven cache invalidation
 * - Preserves Status/Progress real-time updates
 */

import { QueryClient } from '@tanstack/react-query';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Cache campaigns for 30 seconds (balance between freshness and performance)
      staleTime: 30 * 1000, // 30 seconds
      
      // Keep unused data in cache for 5 minutes
      cacheTime: 5 * 60 * 1000, // 5 minutes
      
      // Show stale data immediately while refetching in background
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      
      // Retry failed requests (important for network issues)
      retry: 1,
      retryDelay: (attemptIndex) => Math.min(1000 * 2 ** attemptIndex, 30000),
      
      // Don't refetch on mount if data is still fresh
      refetchOnMount: 'always', // Important for status/progress updates
      
      // Enable suspense mode (optional, can be removed if causes issues)
      suspense: false,
      
      // Keep previous data while fetching new data (smoother UX)
      keepPreviousData: true,
    },
    mutations: {
      // Retry mutations once on failure
      retry: 1,
      
      // Automatically invalidate related queries on mutation success
      onError: (error) => {
        console.error('Mutation error:', error);
      },
    },
  },
});

// Query keys for consistent cache management
export const QUERY_KEYS = {
  campaigns: ['campaigns'],
  campaignsWithParams: (page, limit) => ['campaigns', { page, limit }],
  pendingCampaigns: ['campaigns', 'pending'],
  dashboard: ['dashboard'],
  dashboardStats: ['dashboard', 'stats'],
  gmailAccounts: ['gmail-accounts'],
  // ✅ Analytics query keys
  analytics: (userId) => ['analytics', userId || 'anonymous'],
  analyticsData: ['analytics', 'data'],
};

// Helper to invalidate campaign-related queries
export const invalidateCampaignQueries = () => {
  queryClient.invalidateQueries({ queryKey: QUERY_KEYS.campaigns });
  queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
  queryClient.invalidateQueries({ queryKey: ['analytics'] }); // ✅ Also invalidate analytics
};

// Helper to invalidate dashboard queries
export const invalidateDashboardQueries = () => {
  queryClient.invalidateQueries({ queryKey: QUERY_KEYS.dashboard });
};

// Helper to invalidate analytics queries
export const invalidateAnalyticsQueries = () => {
  queryClient.invalidateQueries({ queryKey: ['analytics'] });
};

// Helper to manually update campaign in cache (optimistic updates)
export const updateCampaignInCache = (campaignId, updater) => {
  queryClient.setQueryData(QUERY_KEYS.campaigns, (oldData) => {
    if (!oldData || !oldData.campaigns) return oldData;
    
    return {
      ...oldData,
      campaigns: oldData.campaigns.map(campaign =>
        campaign.id === campaignId ? updater(campaign) : campaign
      ),
    };
  });
};

// Helper to add new campaign to cache (optimistic updates)
export const addCampaignToCache = (newCampaign) => {
  queryClient.setQueryData(QUERY_KEYS.campaigns, (oldData) => {
    if (!oldData || !oldData.campaigns) {
      return {
        campaigns: [newCampaign],
        total: 1,
        page: 1,
        totalPages: 1,
      };
    }
    
    return {
      ...oldData,
      campaigns: [newCampaign, ...oldData.campaigns],
      total: oldData.total + 1,
    };
  });
};

// Helper to remove campaign from cache
export const removeCampaignFromCache = (campaignId) => {
  queryClient.setQueryData(QUERY_KEYS.campaigns, (oldData) => {
    if (!oldData || !oldData.campaigns) return oldData;
    
    return {
      ...oldData,
      campaigns: oldData.campaigns.filter(campaign => campaign.id !== campaignId),
      total: Math.max(0, oldData.total - 1),
    };
  });
};

