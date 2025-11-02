/**
 * Campaign Table Columns Configuration
 * 
 * Extracted from EmailCampaigns.js as part of Phase 3B frontend refactor
 * Defines table columns for the campaigns table
 */

import React from 'react';
import { Button, Space } from 'antd';
import NewDailyQuota from './NewDailyQuota';

/**
 * Generate campaign table columns
 * @param {Object} handlers - Object containing handler functions
 * @param {Function} handlers.handleRunCampaign - Campaign run handler
 * @param {Function} handlers.handleDeleteCampaign - Campaign delete handler
 * @param {Function} handlers.showCampaignDetails - Show details modal handler
 * @param {Function} handlers.navigate - React Router navigate function
 * @returns {Array} Ant Design Table columns configuration
 */
export const getCampaignTableColumns = (handlers) => {
  const {
    handleRunCampaign,
    handleDeleteCampaign,
    showCampaignDetails,
    navigate
  } = handlers;

  return [
    {
      title: "Search Term",
      dataIndex: "searchTerm",
      key: "searchTerm",
      render: (text) => text || '—',
    },
    {
      title: "Campaign Name",
      key: "campaignName",
      render: (_, record) => {
        // Use same fallback logic as analytics.js
        const campaignName = record.name || record.emailSubject || record.hashtag || 'Untitled Campaign';
        
        return (
          <div>
            <div>
              {campaignName}
            </div>
          </div>
        );
      },
    },
    {
      title: "Country",
      dataIndex: "targetCountry",
      key: "targetCountry",
      render: (code) => {
        // ✅ FIXED: Show "Global" instead of "—" when no country is specified
        // This matches the behavior in Analytics and Campaign Details
        if (!code || code === '' || code.toLowerCase() === 'global') {
          return 'Global';
        }
        
        // Map common country codes to readable names
        const countryMap = {
          'us': 'United States',
          'gb': 'United Kingdom',
          'uk': 'United Kingdom',
          'ca': 'Canada',
          'au': 'Australia',
          'nz': 'New Zealand',
          'ie': 'Ireland',
          'de': 'Germany',
          'fr': 'France',
          'es': 'Spain',
          'it': 'Italy',
          'nl': 'Netherlands',
          'be': 'Belgium',
          'ch': 'Switzerland',
          'at': 'Austria',
          'se': 'Sweden',
          'no': 'Norway',
          'dk': 'Denmark',
          'fi': 'Finland',
          'pt': 'Portugal',
          'pl': 'Poland',
          'cz': 'Czech Republic',
          'gr': 'Greece',
          'jp': 'Japan',
          'cn': 'China',
          'kr': 'South Korea',
          'in': 'India',
          'br': 'Brazil',
          'mx': 'Mexico',
          'ar': 'Argentina',
          'za': 'South Africa',
          'eg': 'Egypt',
          'ng': 'Nigeria',
          'ke': 'Kenya'
        };
        
        // Return mapped name or uppercase code as fallback
        return countryMap[code.toLowerCase()] || code.toUpperCase();
      },
    },
    {
      title: "Recipients",
      dataIndex: "recipients",
      key: "recipients",
      render: (recipients, record) => {
        const count = Array.isArray(recipients) ? recipients.length : 0;
        
        // If recipients exist, just show the count
        if (count > 0) {
          return count;
        }
        
        // If no recipients, show neutral waiting message
        return (
          <span style={{ color: '#faad14' }}>
            ⏳ Waiting for recipients...
          </span>
        );
      },
    },
    {
      title: "Progress",
      key: "progress",
      render: (_, record) => {
        // ✅ FIXED: Use backend-calculated totalSent and totalRecipients
        const totalSent = record.totalSent || record.sentCount || 0;
        const totalRecipients = record.totalRecipients || 0;
        
        if (totalRecipients === 0) {
          return (
            <div>
              <div style={{ color: '#52c41a', fontSize: '14px', fontWeight: '500' }}>0 / 0</div>
              <div style={{ fontSize: '11px', color: '#666' }}>No recipients</div>
            </div>
          );
        }
        
        const percentage = Math.round((totalSent / totalRecipients) * 100);
        
        return (
          <div>
            <div style={{ color: '#52c41a', fontSize: '14px', fontWeight: '500' }}>
              {totalSent} / {totalRecipients}
            </div>
            <div style={{ fontSize: '11px', color: '#666' }}>
              {percentage}% complete ✅
            </div>
          </div>
        );
      },
      sorter: (a, b) => {
        const aSent = a.totalSent || a.sentCount || 0;
        const bSent = b.totalSent || b.sentCount || 0;
        return aSent - bSent;
      },
    },
    {
      title: "New Daily Quota",
      key: "newDailyQuota",
      render: (_, record) => {
        return <NewDailyQuota 
          dailyEmailsSent={record.dailyEmailsSent} 
          gmailAccount={record.gmailAccount} 
        />;
      },
      sorter: (a, b) => {
        const aSent = a.dailyEmailsSent || 0;
        const bSent = b.dailyEmailsSent || 0;
        return aSent - bSent;
      },
    },
    {
      title: "Status",
      dataIndex: "status",
      key: "status",
      render: (status, record) => {
        if (status === "running" && record.paused) {
          const pendingCount = record.pendingRecipients?.length || 0;
          const sentCount = record.sentCount || record.emailsSent || 0;
          const totalCount = record.totalRecipients || record.recipients?.length || 0;
          const progress = record.progress || `${sentCount}/${totalCount}`;
          return (
            <div>
              <span style={{ color: '#ff4d4f' }}>⏸️ Paused</span>
              <div style={{ fontSize: '12px', color: '#666' }}>
                {record.pauseReason || 'Daily quota exceeded'}
              </div>
              <div style={{ fontSize: '12px', color: '#666' }}>
                {progress} sent ({pendingCount} pending)
              </div>
            </div>
          );
        } else if (status === "running" && !record.paused) {
          const pendingCount = record.pendingRecipients?.length || 0;
          const sentCount = record.sentCount || record.emailsSent || 0;
          const totalCount = record.totalRecipients || record.recipients?.length || 0;
          const progress = record.progress || `${sentCount}/${totalCount}`;
          return (
            <div>
              <span style={{ color: '#1890ff' }}>🤖 Auto-continuing</span>
              <div style={{ fontSize: '12px', color: '#666' }}>
                {progress} sent ({pendingCount} pending)
              </div>
            </div>
          );
        } else if (status === "completed") {
          return <span style={{ color: '#52c41a' }}>✅ Completed</span>;
        } else if (status === "pending") {
          const recipientCount = record.recipients?.length || 0;
          if (recipientCount > 0) {
            return <span style={{ color: '#1890ff' }}>🚀 Pending</span>;
          } else {
            return <span style={{ color: '#faad14' }}>⏳ Awaiting Recipients</span>;
          }
        } else if (status === "draft") {
          return <span style={{ color: '#faad14' }}>📝 Draft</span>;
        }
        return status;
      },
    },
    {
      title: "Payment Status",
      dataIndex: "paymentStatus",
      key: "paymentStatus",
      render: (paymentStatus) => {
        // Normalize "pending" to "unpaid" for display
        const normalizedStatus = (paymentStatus || 'pending').toLowerCase();
        const isUnpaid = normalizedStatus === 'unpaid' || normalizedStatus === 'pending';
        
        return (
          <span className={`payment-status-${isUnpaid ? 'unpaid' : 'paid'}`}>
            {isUnpaid ? 'Unpaid' : 'Paid'}
          </span>
        );
      },
    },
    {
      title: "Date",
      dataIndex: "createdAt",
      key: "createdAt",
      render: (timestamp) => {
        if (!timestamp) return '—';
        
        try {
          let date;
          
          // Handle different timestamp formats from Firestore
          if (timestamp.seconds) {
            // Firestore Timestamp with seconds property
            date = new Date(timestamp.seconds * 1000);
          } else if (timestamp._seconds) {
            // Firestore Timestamp with _seconds property
            date = new Date(timestamp._seconds * 1000);
          } else if (timestamp.toDate) {
            // Firestore SDK Timestamp with toDate method
            date = timestamp.toDate();
          } else {
            // Standard Date or ISO string
            date = new Date(timestamp);
          }
          
          // Format as localized date string (e.g., "10/27/2025" or "27/10/2025" depending on locale)
          return date.toLocaleDateString();
        } catch (error) {
          console.warn('Error formatting date:', error);
          return '—';
        }
      },
      sorter: (a, b) => {
        const getTimestamp = (ts) => {
          if (!ts) return 0;
          if (ts.seconds) return ts.seconds * 1000;
          if (ts._seconds) return ts._seconds * 1000;
          if (ts.toDate) return ts.toDate().getTime();
          return new Date(ts).getTime();
        };
        return getTimestamp(a.createdAt) - getTimestamp(b.createdAt);
      },
    },
    {
      title: "Actions",
      key: "actions",
      render: (_, record) => (
        <Space>
          {record.status === "running" && record.paused ? (
            <span style={{ color: '#ff4d4f', fontStyle: 'italic' }}>
              ⏸️ Paused - Will resume automatically
            </span>
          ) : record.status === "running" && !record.paused ? (
            <span style={{ color: '#1890ff', fontStyle: 'italic' }}>
              🤖 Auto-continuing daily
            </span>
          ) : record.status === "completed" ? (
            <span style={{ color: '#52c41a', fontStyle: 'italic' }}>
              ✅ Completed
            </span>
          ) : (
            <Button
              type="primary"
              onClick={() => {
                console.log("🚀 Run Campaign clicked for record:", {
                  id: record.id,
                  status: record.status,
                  paymentStatus: record.paymentStatus,
                  recipients: record.recipients,
                  recipientsType: typeof record.recipients,
                  recipientsIsArray: Array.isArray(record.recipients),
                  recipientsLength: record.recipients?.length || 0
                });
                handleRunCampaign(record.id);
              }}
              disabled={
                record.status !== "draft" || 
                record.paymentStatus !== "paid" || 
                (record.recipients?.length || 0) === 0
              }
              title={
                record.status !== "draft" ? `Only draft campaigns can be run manually (current: ${record.status})` :
                record.paymentStatus !== "paid" ? `Payment required first (current: ${record.paymentStatus})` :
                (record.recipients?.length || 0) === 0 ? "No recipients available - add recipients first" :
                "Run campaign manually (debug mode only)"
              }
            >
              Run Campaign (Debug)
            </Button>
          )}
          {(!record.paymentStatus || record.paymentStatus === "unpaid" || record.paymentStatus === "pending") && record.status !== "pending" && (
            <Button
              onClick={() => {
                const amount = record.amount || (record.contactTier === "1000" ? 25 : 15);
                navigate(`/payment?campaignId=${record.id}&amount=${amount}`);
              }}
            >
              Pay Now
            </Button>
          )}


          <Button
            type="default"
            onClick={() => showCampaignDetails(record)}
          >
            Details
          </Button>
          <Button
            type="primary"
            danger
            onClick={() => handleDeleteCampaign(record.id)}
            disabled={record.status === "running"}
          >
            Delete
          </Button>
        </Space>
      ),
    },
  ];
};

export default getCampaignTableColumns;

