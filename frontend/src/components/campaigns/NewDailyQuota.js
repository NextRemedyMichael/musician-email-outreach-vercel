/**
 * NewDailyQuota Component
 * 
 * Extracted from EmailCampaigns.js as part of Phase 3B frontend refactor
 * Displays daily email quota status with color-coded indicators
 */

import React from 'react';

const NewDailyQuota = ({ dailyEmailsSent, gmailAccount }) => {
  console.log("🔍 NewDailyQuota received props:", { dailyEmailsSent, gmailAccount });
  
  // ✅ ENHANCED VALIDATION: Check data types and values
  const emailsSentToday = typeof dailyEmailsSent === 'number' ? dailyEmailsSent : 0;
  const maxQuota = 40;
  const remaining = Math.max(0, maxQuota - emailsSentToday);
  const percentage = Math.round((emailsSentToday / maxQuota) * 100);
  
  // ✅ VERIFICATION: Log calculated values
  console.log("🔍 NewDailyQuota calculations:", {
    emailsSentToday,
    maxQuota,
    remaining,
    percentage: `${percentage}%`,
    isValidData: typeof dailyEmailsSent === 'number'
  });

  let quotaColor = "#52c41a";
  if (percentage >= 80) quotaColor = "#faad14";
  if (percentage >= 100) quotaColor = "#ff4d4f";

  return (
    <div style={{ minHeight: '40px', padding: '2px' }}>
      <div style={{ color: quotaColor, fontWeight: "bold" }}>
        {emailsSentToday} / {maxQuota}
      </div>
      <div style={{ fontSize: "11px", color: "#666" }}>
        {remaining} remaining today
      </div>
      {gmailAccount && gmailAccount !== 'N/A' && (
        <div style={{ fontSize: "10px", color: "#999" }}>
          {gmailAccount}
        </div>
      )}
      {(!dailyEmailsSent && dailyEmailsSent !== 0) && (
        <div style={{ fontSize: "10px", color: "#ff4d4f" }}>
          No quota data (undefined)
        </div>
      )}
      {(dailyEmailsSent === 0) && (
        <div style={{ fontSize: "10px", color: "#52c41a" }}>
          ✅ Zero emails sent today
        </div>
      )}
    </div>
  );
};

export default NewDailyQuota;

