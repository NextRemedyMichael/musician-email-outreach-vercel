import React, { useEffect } from "react";
import { Table, Button } from "antd";
// ✅ Phase 6C: Unified campaign data hooks only (single source of truth)
import { useAnalyticsSummary, useCampaignDataInvalidation } from '../hooks/useCampaignData';
import Sidebar from "./Sidebar";
import "./styles/Analytics.css";
import "./styles/EmailCampaigns.css";

// Component for New Daily Quota - unified quota tracking system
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

// Component for Progress cell - uses backend-calculated data
const ProgressInfo = ({ totalSent, totalRecipients }) => {
  const sent = totalSent || 0;
  const total = totalRecipients || 0;
  const progressPercent = total > 0 ? Math.round((sent / total) * 100) : 0;
  
  return (
    <div>
      <div style={{ color: '#52c41a', fontSize: '14px', fontWeight: '500' }}>
        {sent} / {total}
      </div>
      <div style={{ fontSize: '11px', color: '#666' }}>
        {progressPercent}% complete
      </div>
      <div style={{ color: '#52c41a', fontSize: '12px' }}>✅</div>
    </div>
  );
};

const Analytics = () => {
  // ✅ Phase 6C: Unified mode only
  console.log(`📊 [Analytics] Using UNIFIED data source (/api/campaign-data?mode=summary)`);
  
  // ✅ Use unified React Query hook for analytics data
  const { 
    campaigns, 
    isLoading, 
    error, 
    refetch 
  } = useAnalyticsSummary();
  
  // ✅ Phase 3: Listen for campaign updates (unified hook only)
  useCampaignDataInvalidation();

  // ✅ DEVELOPMENT: Set test token if none exists (for debugging)
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token && process.env.NODE_ENV === 'development') {
      console.log('🔧 DEV MODE: No token found, setting test token for development');
      const testToken = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1aWQiOiJtM1RlV1VBZGlrcVY5MFRibXhUViIsImVtYWlsIjoidGVzdEBleGFtcGxlLmNvbSIsImlhdCI6MTc1NjYzODk5MX0.6ve2fERD01PgZhDYEk9Mp-55VQca6Q5CT_PvJAROLI8';
      localStorage.setItem('token', testToken);
      console.log('🔧 DEV MODE: Test token set, this allows viewing existing campaigns in development');
    }
  }, []);

  // ✅ Phase 6C: Regression guard removed - unified mode is now single source of truth
  // No longer needed since legacy endpoints have been deleted

  // Format date helper function
  const formatDate = (dateString) => {
    if (!dateString) return "—";
    const date = new Date(dateString);
    return date.toLocaleDateString() + " " + date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  };



  const columns = [
    {
      title: "Search Term",
      dataIndex: "searchTerm",
      key: "searchTerm",
      render: (text, record) => {
        // Fallback to name or emailSubject if searchTerm is not available
        return text || record.name || record.emailSubject || '—';
      },
      sorter: (a, b) => {
        const aValue = a.searchTerm || a.name || '';
        const bValue = b.searchTerm || b.name || '';
        return aValue.localeCompare(bValue);
      },
      filterDropdown: ({ setSelectedKeys, selectedKeys, confirm, clearFilters }) => (
        <div style={{ padding: 8 }}>
          <input
            placeholder="Search by term"
            value={selectedKeys[0]}
            onChange={e => setSelectedKeys(e.target.value ? [e.target.value] : [])}
            onPressEnter={() => confirm()}
            style={{ width: 188, marginBottom: 8, display: 'block' }}
          />
          <button
            type="button"
            onClick={() => confirm()}
            style={{ width: 90, marginRight: 8 }}
          >
            Search
          </button>
          <button
            type="button"
            onClick={clearFilters}
            style={{ width: 90 }}
          >
            Reset
          </button>
        </div>
      ),
      onFilter: (value, record) => {
        const searchValue = record.searchTerm || record.name || '';
        return searchValue.toLowerCase().includes(value.toLowerCase());
      },
    },
    {
      title: "Country",
      dataIndex: "targetCountry",
      key: "targetCountry",
      render: (code) => {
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
      sorter: (a, b) => {
        const aCountry = a.targetCountry || 'global';
        const bCountry = b.targetCountry || 'global';
        return aCountry.localeCompare(bCountry);
      },
    },
    {
      title: "First Sent",
      dataIndex: "firstSent",
      key: "firstSent",
      render: (text) => formatDate(text),
      sorter: (a, b) => {
        if (!a.firstSent && !b.firstSent) return 0;
        if (!a.firstSent) return 1;
        if (!b.firstSent) return -1;
        return new Date(a.firstSent) - new Date(b.firstSent);
      },
    },
    {
      title: "Last Sent",
      dataIndex: "lastSent",
      key: "lastSent",
      render: (text, record) => {
        const dateStr = formatDate(text);
        if (!text) return dateStr;
        
        const lastSent = new Date(text);
        const now = new Date();
        const diffMs = now - lastSent;
        const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
        const diffDays = Math.floor(diffHours / 24);
        
        let timeAgo = '';
        if (diffDays > 0) {
          timeAgo = `(${diffDays}d ago)`;
        } else if (diffHours > 0) {
          timeAgo = `(${diffHours}h ago)`;
        } else {
          timeAgo = '(< 1h ago)';
        }
        
        return (
          <div>
            <div>{dateStr}</div>
            <small style={{ color: '#666' }}>{timeAgo}</small>
          </div>
        );
      },
      sorter: (a, b) => {
        // Manual sort function for user-initiated sorting (clicking column header)
        // Default order is handled by useAnalyticsSummary hook (lastSent DESC)
        if (!a.lastSent && !b.lastSent) return 0;
        if (!a.lastSent) return 1;
        if (!b.lastSent) return -1;
        return new Date(a.lastSent) - new Date(b.lastSent);
      },
      // ✅ REMOVED: defaultSortOrder - hook-level sorting provides correct default order
      // The sorter is kept for manual user sorting if needed
    },
    {
      title: "Progress",
      key: "progress",
      render: (_, record) => {
        // ✅ FIXED: Use backend-calculated totalSent and totalRecipients
        return <ProgressInfo totalSent={record.totalSent} totalRecipients={record.totalRecipients} />;
      },
      sorter: (a, b) => {
        const aSent = a.totalSent || 0;
        const bSent = b.totalSent || 0;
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
      render: (status) => {
        let displayStatus = status || 'Unknown';
        let statusColor = '#666';
        
        if (status === 'running') {
          displayStatus = 'Running';
          statusColor = '#52c41a';
        } else if (status === 'completed') {
          displayStatus = 'Completed';
          statusColor = '#1890ff';
        } else if (status === 'draft') {
          displayStatus = 'Draft';
          statusColor = '#faad14';
        } else if (status === 'pending') {
          displayStatus = 'Pending';
          statusColor = '#722ed1';
        } else if (status === 'failed') {
          displayStatus = 'Failed';
          statusColor = '#ff4d4f';
        }
        
        return <span style={{ color: statusColor, fontWeight: 'bold' }}>{displayStatus}</span>;
      },
      filters: [
        { text: 'Running', value: 'running' },
        { text: 'Completed', value: 'completed' },
        { text: 'Draft', value: 'draft' },
        { text: 'Pending', value: 'pending' },
        { text: 'Failed', value: 'failed' },
      ],
      onFilter: (value, record) => record.status === value,
    },
    {
      title: "Email Mailbox Used",
      dataIndex: "gmailAccount",
      key: "gmailAccount",
      render: (gmailAccount) => gmailAccount || 'N/A',
      sorter: (a, b) => (a.gmailAccount || '').localeCompare(b.gmailAccount || ''),
    },

  ];

  // ✅ Handle loading state - show cached data if available
  if (isLoading && campaigns.length === 0) {
    return (
      <div className="analytics-layout">
        <Sidebar />
        <div className="analytics-main">
          <p>Loading analytics data...</p>
        </div>
      </div>
    );
  }

  // ✅ Handle error state - show error message with retry
  if (error && campaigns.length === 0) {
    const errorMessage = error.response?.data?.error || error.message || "Unable to fetch data. Please try again later.";
    
    return (
      <div className="analytics-layout">
        <Sidebar />
        <div className="analytics-main">
          <div className="error-message">{errorMessage}</div>
          <Button onClick={() => refetch()} style={{ marginTop: '16px' }}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="analytics-layout">
      <Sidebar />
      <div className="analytics-main">
        <div className="analytics-header">
          <h2>Campaign Analytics</h2>
        </div>

        {/* Single scrollable table for all screen sizes (AFC pattern) */}
        <div className="analytics-table">
          <Table
            columns={columns}
            dataSource={campaigns}
            rowKey="id"
            loading={isLoading}
            pagination={{
              pageSize: 20,
              showSizeChanger: true,
              showQuickJumper: true,
              showTotal: (total, range) => 
                `${range[0]}-${range[1]} of ${total} campaigns`,
            }}
            locale={{
              emptyText: (
                <div style={{ padding: '20px' }}>
                  {localStorage.getItem('token') ? (
                    <div>
                      <h3>No campaigns found</h3>
                      <p>Create your first campaign to see analytics!</p>
                    </div>
                  ) : (
                    <div>
                      <h3>Please log in to view analytics</h3>
                      <p>You need to be authenticated to access campaign analytics.</p>
                      <Button 
                        type="primary" 
                        onClick={() => window.location.href = '/'}
                        style={{ marginTop: '16px' }}
                      >
                        Go to Login
                      </Button>
                    </div>
                  )}
                  {process.env.NODE_ENV === 'development' && (
                    <div style={{ marginTop: '16px', padding: '12px', background: '#f0f9ff', borderRadius: '6px', textAlign: 'left' }}>
                      <h4 style={{ color: '#1890ff', marginBottom: '8px' }}>🔧 Debug Info:</h4>
                      <p style={{ fontSize: '12px', margin: '2px 0' }}>• Token: {localStorage.getItem('token') ? '✅ Present' : '❌ Missing'}</p>
                      <p style={{ fontSize: '12px', margin: '2px 0' }}>• Backend has 50+ campaigns in database</p>
                      <p style={{ fontSize: '12px', margin: '2px 0' }}>• API: GET /api/analytics</p>
                    </div>
                  )}
                </div>
              ),
            }}
            scroll={{ x: 'max-content' }}
          />
        </div>
      </div>
    </div>
  );
};

export default Analytics;
