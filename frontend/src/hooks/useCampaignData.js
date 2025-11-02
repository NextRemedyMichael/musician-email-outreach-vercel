/**
 * UNIFIED CAMPAIGN DATA HOOK
 * 
 * Purpose: Single React Query hook for all campaign data across pages
 * 
 * Features:
 * - Adaptive polling based on mode and campaign states
 * - Consistent data structure across all pages
 * - Event-driven cache invalidation
 * - Preserves all Status/Progress/Quota tracking
 * 
 * Safety: Parallel to existing hooks, feature-flagged, read-only
 */

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import axiosInstance from '../utils/axios';

/**
 * Get user ID from token for cache keying
 */
const getUserId = () => {
  try {
    const token = localStorage.getItem('token');
    if (!token) return null;
    
    const payload = JSON.parse(atob(token.split('.')[1]));
    return payload.uid || payload.id || null;
  } catch (error) {
    console.warn('⚠️ [CampaignData] Failed to parse user ID from token:', error);
    return null;
  }
};

/**
 * Load initial campaign data from localStorage for instant display
 * Matches AFC's instant initial load pattern
 * 
 * @param {string} mode - Campaign data mode
 * @param {string} userId - User ID for cache isolation
 * @returns {Object|undefined} Cached campaign data or undefined
 */
const getInitialData = (mode, userId) => {
  try {
    const cacheKey = `meoCampaigns_${userId}_${mode}`;
    const cached = localStorage.getItem(cacheKey);
    if (cached) {
      const parsed = JSON.parse(cached);
      console.log(`📦 [MEO Cache] Loaded ${parsed.campaigns?.length || 0} campaigns from localStorage (mode: ${mode})`);
      return parsed;
    }
  } catch (error) {
    console.warn('⚠️ [MEO Cache] Failed to load cache:', error);
    // Remove corrupted cache
    try {
      const cacheKey = `meoCampaigns_${userId}_${mode}`;
      localStorage.removeItem(cacheKey);
    } catch (e) {
      // Ignore cleanup errors
    }
  }
  return undefined;
};

/**
 * Query keys for consistent cache management
 */
export const CAMPAIGN_DATA_KEYS = {
  all: ['campaignData'],
  list: (mode) => ['campaignData', mode],
  detail: (mode, id) => ['campaignData', mode, id],
};

/**
 * Fetch campaign data from unified endpoint
 * 
 * @param {string} mode - 'full', 'summary', 'lightweight', or 'aggregate'
 * @returns {Promise<Object>} Campaign data
 */
const fetchCampaignData = async (mode) => {
  console.log(`🔍 [useCampaignData] Fetching campaign data (mode: ${mode})...`);
  
  // ✅ AFC PATTERN: Use dedicated /summary endpoint for lightweight polling
  if (mode === 'lightweight') {
    const response = await axiosInstance.get('/api/campaign-data/summary');
    console.log(`📊 [useCampaignData] Received ${response.data.length} summaries (AFC lightweight mode)`);
    
    // Transform to match expected data structure
    const data = {
      campaigns: response.data,
      total: response.data.length,
      _meta: {
        mode: 'lightweight',
        timestamp: new Date().toISOString()
      }
    };
    
    // ✅ AFC PATTERN: Save to localStorage for next mount (instant initial load)
    try {
      const userId = getUserId();
      if (userId) {
        const cacheKey = `meoCampaigns_${userId}_${mode}`;
        localStorage.setItem(cacheKey, JSON.stringify(data));
        console.log(`💾 [MEO Cache] Saved ${data.campaigns.length} campaigns to localStorage`);
      }
    } catch (error) {
      console.warn('⚠️ [MEO Cache] Failed to write cache:', error);
      // Non-critical - continue without caching
    }
    
    return data;
  }
  
  // Default: use unified endpoint with mode parameter
  const response = await axiosInstance.get('/api/campaign-data', {
    params: { mode }
  });
  
  console.log(`📊 [useCampaignData] Received data (mode: ${mode}):`, {
    campaigns: response.data.campaigns?.length || 0,
    total: response.data.total,
    meta: response.data._meta
  });
  
  return response.data;
};

/**
 * Main unified hook for campaign data
 * 
 * @param {string} mode - 'full' (Email Campaigns), 'summary' (Analytics), or 'aggregate' (Dashboard)
 * @param {Object} options - Additional React Query options
 * @returns {Object} React Query result with campaigns/stats
 */
export const useCampaignData = (mode = 'full', options = {}) => {
  const userId = getUserId();
  
  const query = useQuery({
    queryKey: CAMPAIGN_DATA_KEYS.list(mode),
    queryFn: () => fetchCampaignData(mode),
    
    // ✅ AFC PATTERN: Load from localStorage for instant initial display
    initialData: mode === 'lightweight' ? getInitialData(mode, userId) : undefined,
    
    // Only fetch if user is authenticated
    enabled: !!userId && (options.enabled !== false),
    
    // ✅ AFC PATTERN: Adaptive polling based on mode and data
    refetchInterval: (data) => {
      if (mode === 'lightweight') {
        // ✅ AFC PATTERN: Lightweight mode polls every 30s (matches AFC)
        // This replaces the expensive /api/campaign-data?mode=full polling
        console.log('⚡ [useCampaignData] Lightweight polling active (30s interval, AFC pattern)');
        return 30000; // 30 seconds - constant polling like AFC
      } else if (mode === 'full') {
        // Email Campaigns: Only fetch on explicit user action (View Details, etc.)
        // Lightweight polling provides all table data, full mode is on-demand only
        return false; // ✅ Disabled - lightweight mode handles polling
      } else if (mode === 'summary') {
        // Analytics: fixed 60s polling
        return 60000; // 60 seconds
      } else if (mode === 'aggregate') {
        // Dashboard: adaptive 30s/60s based on active campaigns
        const hasActiveCampaigns = data?.activeCampaigns > 0;
        return hasActiveCampaigns ? 30000 : 60000; // 30s if active, 60s otherwise
      }
      return false;
    },
    
    // Don't refetch in background (save resources)
    refetchIntervalInBackground: false,
    
    // Cache settings
    staleTime: 30 * 1000, // 30 seconds - data considered fresh
    cacheTime: 5 * 60 * 1000, // 5 minutes - keep in memory
    
    // Always show cached data first (instant UI)
    keepPreviousData: true,
    
    // ✅ FIX: Always refetch on mount (matches AFC) - ensures post-payment updates are instant
    // Changed from `true` to `'always'` to force refetch regardless of staleness
    // This fixes the 5-30 second delay when navigating from payment page to email-campaigns
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
    
    // Logging
    onSuccess: (data) => {
      console.log(`✅ [useCampaignData] Query success (mode: ${mode})`);
    },
    onError: (error) => {
      console.error(`❌ [useCampaignData] Query error (mode: ${mode}):`, error);
    },
    
    // Allow custom options to override defaults
    ...options,
  });
  
  return query;
};

/**
 * ✅ AFC PATTERN: Lightweight Campaigns List (30-second polling)
 * 
 * Purpose: Replaces heavy /api/campaign-data?mode=full polling with lightweight /api/campaign-data/summary
 * 
 * Performance:
 * - API Response: ~50-90ms (10-20x faster than full mode)
 * - Firestore Reads: ≤10 per request (vs 97× in full mode)
 * - Polling Interval: 30s (constant, matches AFC)
 * 
 * Usage: Use this for the main Email Campaigns table view
 * Use useCampaignsList('full') only when user clicks "View Details"
 * 
 * Returns: { campaigns: [], isLoading, error, refetch, ... }
 */
export const useCampaignsListLightweight = (options = {}) => {
  const query = useCampaignData('lightweight', options);
  
  // ✅ AFC PATTERN: Sort by createdAt DESC (newest first) - ensures new campaigns appear at the top
  // This matches AFC's behavior where new campaigns are immediately visible at the top of the list
  const sortedCampaigns = [...(query.data?.campaigns || [])].sort((a, b) => {
    const aTime = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const bTime = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return bTime - aTime; // Descending order (newest first)
  });
  
  return {
    ...query,
    campaigns: sortedCampaigns,
    total: query.data?.total || 0,
    meta: query.data?._meta,
  };
};

/**
 * Derived selector for Email Campaigns page (FULL MODE - HEAVY)
 * 
 * ⚠️ WARNING: This fetches ALL campaign data including recipients, sendLog details, etc.
 * Only use this for:
 * - Initial page load (to populate detailed view)
 * - Explicit user actions (View Details click)
 * 
 * DO NOT use for polling - use useCampaignsListLightweight() instead
 * 
 * Returns: { campaigns: [], isLoading, error, refetch, ... }
 */
export const useCampaignsList = (options = {}) => {
  const query = useCampaignData('full', options);
  
  // Sort campaigns by createdAt DESC (newest first) to ensure consistent ordering
  // This matches the legacy behavior and ensures new campaigns appear at the top
  const sortedCampaigns = [...(query.data?.campaigns || [])].sort((a, b) => {
    const aTime = a.createdAt ? new Date(a.createdAt).getTime() : Date.now() + 86400000;
    const bTime = b.createdAt ? new Date(b.createdAt).getTime() : Date.now() + 86400000;
    return bTime - aTime; // Descending order (newest first)
  });
  
  return {
    ...query,
    campaigns: sortedCampaigns,
    total: query.data?.total || 0,
    meta: query.data?._meta,
  };
};

/**
 * Derived selector for Analytics page
 * Returns: { campaigns: [], isLoading, error, refetch, ... }
 */
export const useAnalyticsSummary = (options = {}) => {
  const query = useCampaignData('summary', options);
  
  // ✅ ANALYTICS PATTERN: Sort by lastSent DESC (most recent email activity first)
  // Campaigns with no lastSent appear at the bottom
  // This ensures the most recently active campaigns are always visible at the top
  const sortedCampaigns = [...(query.data?.campaigns || [])].sort((a, b) => {
    // Get lastSent timestamps (handle various formats)
    const getLastSentTime = (campaign) => {
      if (!campaign.lastSent) return 0; // No emails sent - appears at bottom
      
      // Handle Firestore Timestamp formats
      if (campaign.lastSent.seconds) {
        return campaign.lastSent.seconds * 1000;
      }
      if (campaign.lastSent._seconds) {
        return campaign.lastSent._seconds * 1000;
      }
      if (campaign.lastSent.toDate) {
        return campaign.lastSent.toDate().getTime();
      }
      
      // Handle ISO string or Date object
      return new Date(campaign.lastSent).getTime();
    };
    
    const aTime = getLastSentTime(a);
    const bTime = getLastSentTime(b);
    
    return bTime - aTime; // Descending order (most recent first)
  });
  
  return {
    ...query,
    campaigns: sortedCampaigns,
    total: query.data?.total || 0,
    meta: query.data?._meta,
  };
};

/**
 * Derived selector for Dashboard page
 * Returns: { stats: { totalCampaigns, totalEmailsSent, activeCampaigns }, isLoading, error, refetch, ... }
 */
export const useDashboardAggregate = (options = {}) => {
  const query = useCampaignData('aggregate', options);
  
  return {
    ...query,
    stats: {
      totalCampaigns: query.data?.totalCampaigns || 0,
      totalEmailsSent: query.data?.totalEmailsSent || 0,
      activeCampaigns: query.data?.activeCampaigns || 0,
    },
    meta: query.data?._meta,
  };
};

/**
 * Hook to listen for campaign updates and invalidate cache
 * Use this in components that need to respond to campaign changes
 */
export const useCampaignDataInvalidation = () => {
  const queryClient = useQueryClient();
  
  useEffect(() => {
    const handleCampaignUpdate = (event) => {
      const source = event?.detail?.source || 'unknown';
      console.log(`📡 [CampaignData] Invalidating cache from: ${source}`);
      
      // Invalidate all campaign data queries
      queryClient.invalidateQueries({ queryKey: CAMPAIGN_DATA_KEYS.all });
    };
    
    // Listen for campaign update events
    window.addEventListener('refreshCampaigns', handleCampaignUpdate);
    window.addEventListener('campaign-webhook-update', handleCampaignUpdate);
    
    return () => {
      window.removeEventListener('refreshCampaigns', handleCampaignUpdate);
      window.removeEventListener('campaign-webhook-update', handleCampaignUpdate);
    };
  }, [queryClient]);
};

/**
 * Manual invalidation helper
 * Call this after campaign mutations (create, delete, run, etc.)
 */
export const invalidateCampaignData = (queryClient) => {
  queryClient.invalidateQueries({ queryKey: CAMPAIGN_DATA_KEYS.all });
};

/**
 * Helper to get cached campaign data without triggering a fetch
 * Useful for optimistic updates or prefetching
 */
export const getCachedCampaignData = (queryClient, mode) => {
  return queryClient.getQueryData(CAMPAIGN_DATA_KEYS.list(mode));
};

/**
 * Helper to set cached campaign data
 * Useful for optimistic updates
 */
export const setCachedCampaignData = (queryClient, mode, data) => {
  queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list(mode), data);
};

/**
 * ============================================
 * PHASE 6A: UNIFIED MUTATION HOOKS
 * ============================================
 * 
 * These hooks call the unified /api/campaign-data endpoints
 * for mutations (create, update, delete, run).
 * 
 * Feature-flagged via ENABLE_UNIFIED_MUTATIONS
 */

/**
 * Helper: Add campaign to cached data (all modes)
 * Ensures new campaigns appear at the top of the list
 */
const addCampaignToAllCaches = (queryClient, campaign) => {
  ['full', 'summary', 'aggregate'].forEach(mode => {
    const cacheKey = CAMPAIGN_DATA_KEYS.list(mode);
    const cachedData = queryClient.getQueryData(cacheKey);
    
    if (cachedData) {
      const updatedCampaigns = [campaign, ...(cachedData.campaigns || [])];
      
      queryClient.setQueryData(cacheKey, {
        ...cachedData,
        campaigns: updatedCampaigns,
        total: (cachedData.total || 0) + 1,
      });
      
      console.log(`✅ [CampaignData] Added campaign to ${mode} cache`);
    }
  });
};

/**
 * Helper: Remove campaign from cached data (all modes)
 */
const removeCampaignFromAllCaches = (queryClient, campaignId) => {
  ['full', 'summary', 'aggregate'].forEach(mode => {
    const cacheKey = CAMPAIGN_DATA_KEYS.list(mode);
    const cachedData = queryClient.getQueryData(cacheKey);
    
    if (cachedData) {
      const updatedCampaigns = (cachedData.campaigns || []).filter(c => c.id !== campaignId);
      
      queryClient.setQueryData(cacheKey, {
        ...cachedData,
        campaigns: updatedCampaigns,
        total: Math.max((cachedData.total || 1) - 1, 0),
      });
      
      console.log(`✅ [CampaignData] Removed campaign from ${mode} cache`);
    }
  });
};

/**
 * Helper: Update campaign in cached data (all modes)
 */
const updateCampaignInAllCaches = (queryClient, campaignId, updater) => {
  ['full', 'summary', 'aggregate'].forEach(mode => {
    const cacheKey = CAMPAIGN_DATA_KEYS.list(mode);
    const cachedData = queryClient.getQueryData(cacheKey);
    
    if (cachedData) {
      const updatedCampaigns = (cachedData.campaigns || []).map(c => 
        c.id === campaignId ? updater(c) : c
      );
      
      queryClient.setQueryData(cacheKey, {
        ...cachedData,
        campaigns: updatedCampaigns,
      });
      
      console.log(`✅ [CampaignData] Updated campaign in ${mode} cache`);
    }
  });
};

/**
 * UNIFIED MUTATION: Create Campaign
 * 
 * @returns {UseMutationResult} React Query mutation result
 * 
 * Features:
 * - Optimistic update (adds to cache immediately)
 * - Ensures campaign appears at top of list
 * - Rollback on error
 * - Invalidates all queries on success
 */
export const useCreateCampaignUnified = () => {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: async (campaignData) => {
      console.log('🚀 [Unified] useCreateCampaign: Creating campaign...');
      const response = await axiosInstance.post('/api/campaign-data', campaignData);
      console.log('✅ [Unified] Campaign created:', response.data.id);
      return response.data;
    },
    
    // Optimistic update - add to cache immediately
    onMutate: async (newCampaign) => {
      console.log('⏳ [Unified] useCreateCampaign: Applying optimistic update...');
      
      // Cancel any outgoing refetches
      await queryClient.cancelQueries({ queryKey: CAMPAIGN_DATA_KEYS.all });
      
      // Snapshot previous values for all modes
      const previousData = {
        full: queryClient.getQueryData(CAMPAIGN_DATA_KEYS.list('full')),
        summary: queryClient.getQueryData(CAMPAIGN_DATA_KEYS.list('summary')),
        aggregate: queryClient.getQueryData(CAMPAIGN_DATA_KEYS.list('aggregate')),
      };
      
      // Optimistically update with temporary ID
      const optimisticCampaign = {
        id: `temp-${Date.now()}`,
        ...newCampaign,
        status: 'draft',
        paymentStatus: 'unpaid',
        createdAt: new Date().toISOString(),
        optimisticUpdate: true,
      };
      
      addCampaignToAllCaches(queryClient, optimisticCampaign);
      console.log('✅ [Unified] useCreateCampaign: Optimistic update applied');
      
      // Return context with previous values for rollback
      return { previousData, optimisticCampaign };
    },
    
    // On success, replace optimistic campaign with real data
    onSuccess: (data, variables, context) => {
      console.log('✅ [Unified] useCreateCampaign: Campaign created successfully:', data.id);
      
      // Remove optimistic campaign
      if (context?.optimisticCampaign) {
        removeCampaignFromAllCaches(queryClient, context.optimisticCampaign.id);
      }
      
      // Add real campaign (with proper createdAt for sorting)
      addCampaignToAllCaches(queryClient, data);
      
      // Invalidate to ensure consistency
      queryClient.invalidateQueries({ queryKey: CAMPAIGN_DATA_KEYS.all });
    },
    
    // On error, rollback optimistic update
    onError: (error, variables, context) => {
      console.error('❌ [Unified] useCreateCampaign: Failed to create campaign:', error);
      
      if (context?.previousData) {
        // Restore previous cache state for all modes
        if (context.previousData.full) {
          queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list('full'), context.previousData.full);
        }
        if (context.previousData.summary) {
          queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list('summary'), context.previousData.summary);
        }
        if (context.previousData.aggregate) {
          queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list('aggregate'), context.previousData.aggregate);
        }
      }
    },
  });
};

/**
 * UNIFIED MUTATION: Update Campaign
 * 
 * @returns {UseMutationResult} React Query mutation result
 * 
 * Features:
 * - Updates campaign fields (recipients, status, paymentStatus)
 * - Optimistic update
 * - Rollback on error
 */
export const useUpdateCampaignUnified = () => {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: async ({ campaignId, updates }) => {
      console.log('📝 [Unified] useUpdateCampaign: Updating campaign:', campaignId);
      const response = await axiosInstance.patch(`/api/campaign-data/${campaignId}`, updates);
      console.log('✅ [Unified] Campaign updated:', campaignId);
      return response.data;
    },
    
    // Optimistic update
    onMutate: async ({ campaignId, updates }) => {
      console.log('⏳ [Unified] useUpdateCampaign: Applying optimistic update...');
      
      await queryClient.cancelQueries({ queryKey: CAMPAIGN_DATA_KEYS.all });
      
      // Snapshot previous values
      const previousData = {
        full: queryClient.getQueryData(CAMPAIGN_DATA_KEYS.list('full')),
        summary: queryClient.getQueryData(CAMPAIGN_DATA_KEYS.list('summary')),
        aggregate: queryClient.getQueryData(CAMPAIGN_DATA_KEYS.list('aggregate')),
      };
      
      // Apply optimistic update
      updateCampaignInAllCaches(queryClient, campaignId, (campaign) => ({
        ...campaign,
        ...updates,
      }));
      
      console.log('✅ [Unified] useUpdateCampaign: Optimistic update applied');
      
      return { previousData, campaignId };
    },
    
    onSuccess: (data, { campaignId }) => {
      console.log('✅ [Unified] useUpdateCampaign: Campaign updated successfully:', campaignId);
      
      // Update with real data from server
      if (data.campaign) {
        updateCampaignInAllCaches(queryClient, campaignId, () => data.campaign);
      }
      
      // Invalidate to ensure consistency
      queryClient.invalidateQueries({ queryKey: CAMPAIGN_DATA_KEYS.all });
    },
    
    onError: (error, { campaignId }, context) => {
      console.error('❌ [Unified] useUpdateCampaign: Failed to update campaign:', error);
      
      if (context?.previousData) {
        // Restore previous cache state
        if (context.previousData.full) {
          queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list('full'), context.previousData.full);
        }
        if (context.previousData.summary) {
          queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list('summary'), context.previousData.summary);
        }
        if (context.previousData.aggregate) {
          queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list('aggregate'), context.previousData.aggregate);
        }
      }
    },
  });
};

/**
 * UNIFIED MUTATION: Delete Campaign
 * 
 * @returns {UseMutationResult} React Query mutation result
 * 
 * Features:
 * - Optimistic removal from cache
 * - Rollback on error
 * - Invalidates all queries on success
 */
export const useDeleteCampaignUnified = () => {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: async (campaignId) => {
      console.log('🗑️ [Unified] useDeleteCampaign: Deleting campaign:', campaignId);
      const response = await axiosInstance.delete(`/api/campaign-data/${campaignId}`);
      console.log('✅ [Unified] Campaign deleted:', campaignId);
      return response.data;
    },
    
    // Optimistic update - remove from cache immediately
    onMutate: async (campaignId) => {
      console.log('⏳ [Unified] useDeleteCampaign: Applying optimistic removal...');
      
      await queryClient.cancelQueries({ queryKey: CAMPAIGN_DATA_KEYS.all });
      
      // Snapshot previous values
      const previousData = {
        full: queryClient.getQueryData(CAMPAIGN_DATA_KEYS.list('full')),
        summary: queryClient.getQueryData(CAMPAIGN_DATA_KEYS.list('summary')),
        aggregate: queryClient.getQueryData(CAMPAIGN_DATA_KEYS.list('aggregate')),
      };
      
      removeCampaignFromAllCaches(queryClient, campaignId);
      console.log('✅ [Unified] useDeleteCampaign: Optimistic removal applied');
      
      return { previousData, campaignId };
    },
    
    onSuccess: (data, campaignId) => {
      console.log('✅ [Unified] useDeleteCampaign: Campaign deleted successfully:', campaignId);
      
      // Invalidate to ensure consistency
      queryClient.invalidateQueries({ queryKey: CAMPAIGN_DATA_KEYS.all });
    },
    
    onError: (error, campaignId, context) => {
      console.error('❌ [Unified] useDeleteCampaign: Failed to delete campaign:', error);
      
      if (context?.previousData) {
        // Restore previous cache state
        if (context.previousData.full) {
          queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list('full'), context.previousData.full);
        }
        if (context.previousData.summary) {
          queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list('summary'), context.previousData.summary);
        }
        if (context.previousData.aggregate) {
          queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list('aggregate'), context.previousData.aggregate);
        }
      }
    },
  });
};

/**
 * UNIFIED MUTATION: Run Campaign
 * 
 * @returns {UseMutationResult} React Query mutation result
 * 
 * Features:
 * - Updates status to 'running' optimistically
 * - Rollback on error
 * - Invalidates all queries on success
 */
export const useRunCampaignUnified = () => {
  const queryClient = useQueryClient();
  
  return useMutation({
    mutationFn: async ({ campaignId, gmailAccount }) => {
      console.log('▶️ [Unified] useRunCampaign: Running campaign:', campaignId);
      const response = await axiosInstance.post(`/api/campaign-data/${campaignId}/run`, {
        gmailAccount
      });
      console.log('✅ [Unified] Campaign started:', campaignId);
      return response.data;
    },
    
    // Update status to running immediately
    onMutate: async ({ campaignId }) => {
      console.log('⏳ [Unified] useRunCampaign: Updating status to running...');
      
      await queryClient.cancelQueries({ queryKey: CAMPAIGN_DATA_KEYS.all });
      
      // Snapshot previous values
      const previousData = {
        full: queryClient.getQueryData(CAMPAIGN_DATA_KEYS.list('full')),
        summary: queryClient.getQueryData(CAMPAIGN_DATA_KEYS.list('summary')),
        aggregate: queryClient.getQueryData(CAMPAIGN_DATA_KEYS.list('aggregate')),
      };
      
      updateCampaignInAllCaches(queryClient, campaignId, (campaign) => ({
        ...campaign,
        status: 'running',
        paused: false,
      }));
      
      console.log('✅ [Unified] useRunCampaign: Optimistic update applied');
      
      return { previousData };
    },
    
    onSuccess: (data, { campaignId }) => {
      console.log('✅ [Unified] useRunCampaign: Campaign started successfully:', campaignId);
      
      // Invalidate to get fresh Progress/Status data
      queryClient.invalidateQueries({ queryKey: CAMPAIGN_DATA_KEYS.all });
    },
    
    onError: (error, variables, context) => {
      console.error('❌ [Unified] useRunCampaign: Failed to run campaign:', error);
      
      if (context?.previousData) {
        // Restore previous cache state
        if (context.previousData.full) {
          queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list('full'), context.previousData.full);
        }
        if (context.previousData.summary) {
          queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list('summary'), context.previousData.summary);
        }
        if (context.previousData.aggregate) {
          queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list('aggregate'), context.previousData.aggregate);
        }
      }
    },
  });
};

