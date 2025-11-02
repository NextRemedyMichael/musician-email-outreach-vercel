/**
 * Campaign Progress Wrapper - Provides resilient update functions for campaign status and progress
 * This ensures campaign updates succeed even if some update paths fail
 */

/**
 * Safely update campaign progress with triple-write resilience pattern
 * @param {FirebaseFirestore.DocumentReference} campaignRef - Firestore document reference
 * @param {string} campaignId - Campaign ID
 * @param {Object} updateData - Data to update
 * @param {Object} options - Additional options (source, userUid, etc.)
 * @returns {Promise<{success: boolean, method: string}>}
 */
async function safeUpdateCampaignProgress(campaignRef, campaignId, updateData, options = {}) {
  const { source = 'unknown', userUid = null } = options;
  
  console.log(`📊 safeUpdateCampaignProgress: Updating campaign ${campaignId} from ${source}`);
  
  try {
    // Primary method: Direct Firestore update
    await campaignRef.update(updateData);
    console.log(`✅ Campaign ${campaignId} updated successfully via direct Firestore update`);
    return { success: true, method: 'firestore-direct' };
  } catch (error) {
    console.error(`❌ Failed to update campaign ${campaignId}:`, error.message);
    
    // If direct update fails, try using set with merge (more forgiving)
    try {
      await campaignRef.set(updateData, { merge: true });
      console.log(`✅ Campaign ${campaignId} updated successfully via Firestore set-merge`);
      return { success: true, method: 'firestore-set-merge' };
    } catch (retryError) {
      console.error(`❌ All update methods failed for campaign ${campaignId}:`, retryError.message);
      return { success: false, method: 'none' };
    }
  }
}

/**
 * Non-blocking update for campaign progress - fire and forget
 * @param {FirebaseFirestore.DocumentReference} campaignRef - Firestore document reference
 * @param {string} campaignId - Campaign ID
 * @param {Object} updateData - Data to update
 * @param {Object} options - Additional options
 */
async function nonBlockingUpdateCampaignProgress(campaignRef, campaignId, updateData, options = {}) {
  const { source = 'unknown' } = options;
  
  console.log(`🚀 nonBlockingUpdateCampaignProgress: Updating campaign ${campaignId} from ${source} (non-blocking)`);
  
  // Execute update without blocking the caller
  campaignRef.update(updateData)
    .then(() => {
      console.log(`✅ Non-blocking update succeeded for campaign ${campaignId}`);
    })
    .catch((error) => {
      console.error(`⚠️ Non-blocking update failed for campaign ${campaignId}:`, error.message);
      // Try fallback with set-merge
      return campaignRef.set(updateData, { merge: true });
    })
    .catch((retryError) => {
      console.error(`❌ Non-blocking update and retry failed for campaign ${campaignId}:`, retryError.message);
    });
  
  // Return immediately without waiting for completion
  return { success: true, method: 'non-blocking' };
}

module.exports = {
  safeUpdateCampaignProgress,
  nonBlockingUpdateCampaignProgress
};

