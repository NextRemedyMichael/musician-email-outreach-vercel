#!/usr/bin/env node

/**
 * Script to automatically resume paused email campaigns
 * This can be run as a cron job to check for campaigns that should be resumed
 * when Gmail quotas have reset.
 * 
 * Usage:
 * node scripts/resume-campaigns.js
 * 
 * Or set up as a cron job to run daily:
 * 0 1 * * * /usr/bin/node /path/to/backend/scripts/resume-campaigns.js
 */

const axios = require('axios');

const API_BASE_URL = process.env.API_BASE_URL || 'http://localhost:5000';
const CRON_SECRET = process.env.CRON_SECRET;

async function resumePausedCampaigns() {
  try {
    console.log('🔄 Starting campaign resume process...');
    
    const headers = {};
    if (CRON_SECRET) {
      headers['x-cron-secret'] = CRON_SECRET;
    }
    
    const response = await axios.post(
      `${API_BASE_URL}/api/cron/resume-campaigns`,
      {},
      { headers }
    );
    
    console.log('✅ Resume process completed:', response.data);
    
    if (response.data.resumed > 0) {
      console.log(`🎉 Successfully resumed ${response.data.resumed} campaigns`);
    } else {
      console.log('📝 No campaigns needed to be resumed');
    }
    
  } catch (error) {
    console.error('❌ Error resuming campaigns:', error.response?.data || error.message);
    process.exit(1);
  }
}

// Run the script
resumePausedCampaigns();