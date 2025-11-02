/**
 * OPTIMISTIC UPDATE HELPERS FOR CAMPAIGN DATA
 * 
 * Provides instant UI updates by directly modifying the React Query cache
 * before backend confirmation. This creates the perception of instant responses.
 * 
 * Used for:
 * - Post-payment instant status updates
 * - Other operations requiring immediate UI feedback
 */

import { useQueryClient } from '@tanstack/react-query';
import { CAMPAIGN_DATA_KEYS } from './useCampaignData';

/**
 * Update a specific campaign in all mode caches
 * 
 * @param {QueryClient} queryClient - React Query client
 * @param {string} campaignId - Campaign ID to update
 * @param {function} updater - Function that receives current campaign and returns updated campaign
 */
export const updateCampaignInAllCaches = (queryClient, campaignId, updater) => {
  const modes = ['full', 'summary', 'aggregate'];
  
  modes.forEach(mode => {
    queryClient.setQueryData(CAMPAIGN_DATA_KEYS.list(mode), (oldData) => {
      if (!oldData) return oldData;
      
      // Handle different data structures
      if (Array.isArray(oldData)) {
        // Direct array
        return oldData.map(campaign =>
          campaign.id === campaignId ? updater(campaign) : campaign
        );
      } else if (oldData.campaigns && Array.isArray(oldData.campaigns)) {
        // Object with campaigns array
        return {
          ...oldData,
          campaigns: oldData.campaigns.map(campaign =>
            campaign.id === campaignId ? updater(campaign) : campaign
          ),
        };
      } else if (mode === 'aggregate') {
        // Aggregate mode returns stats object, not campaigns
        return oldData;
      }
      
      return oldData;
    });
  });
  
  console.log(`⚡ [OptimisticUpdate] Campaign ${campaignId} updated in all caches`);
};

/**
 * Hook to expose optimistic update function
 * Usage: const { updateCampaign } = useOptimisticCampaignUpdate();
 */
export const useOptimisticCampaignUpdate = () => {
  const queryClient = useQueryClient();
  
  return {
    updateCampaign: (campaignId, updater) => {
      updateCampaignInAllCaches(queryClient, campaignId, updater);
    }
  };
};

/**
 * Initialize global helper for use outside React components
 * Call this once in EmailCampaigns.js or App.js
 */
export const initGlobalOptimisticUpdate = (queryClient) => {
  window.updateCampaignInCache = (campaignId, updater) => {
    updateCampaignInAllCaches(queryClient, campaignId, updater);
  };
  
  console.log('⚡ [OptimisticUpdate] Global helper initialized');
};

