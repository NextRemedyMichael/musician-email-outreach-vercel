import React, { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import axiosInstance from "../utils/axios"; // Use axios instance with auth
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from "recharts";
import { DatePicker } from "antd";
import moment from "moment";
import Sidebar from "./Sidebar";
import "./styles/Dashboard.css";
import "./styles/EmailCampaigns.css";
// ✅ Phase 6C: Unified campaign data hooks only (single source of truth)
import { useDashboardAggregate, useCampaignDataInvalidation } from '../hooks/useCampaignData';

const Dashboard = () => {
  // ✅ Phase 6C: Unified mode only
  console.log(`📈 [Dashboard] Using UNIFIED data source (/api/campaign-data?mode=aggregate)`);
  
  // ✅ Use unified React Query hook for dashboard stats
  const { 
    stats,
    isLoading: loading,
    error: queryError
  } = useDashboardAggregate();
  
  // ✅ Phase 3: Listen for campaign updates (unified hook only)
  useCampaignDataInvalidation();
  
  // Derive summary from React Query cached data
  const summary = {
    totalCampaigns: stats.totalCampaigns || 0,
    totalEmailsSent: stats.totalEmailsSent || 0,
    activeCampaigns: stats.activeCampaigns || 0,
  };
  
  const [error, setError] = useState(null);
  const [currentTime, setCurrentTime] = useState(""); // State for real-time clock
  const [graphData, setGraphData] = useState([]);
  const [graphLoading, setGraphLoading] = useState(false);
  const [dateRange, setDateRange] = useState([
    moment().subtract(30, 'days'),
    moment()
  ]);
  const navigate = useNavigate();
  
  const { RangePicker } = DatePicker;
  
  // Handle React Query errors
  useEffect(() => {
    if (queryError) {
      setError(queryError.message || "Failed to fetch dashboard data");
      if (queryError.response?.status === 401) {
        navigate("/");
      }
    }
  }, [queryError, navigate]);

  // ✅ Phase 6C: Regression guard removed - unified mode is now single source of truth
  // No longer needed since legacy endpoints have been deleted

  // ✅ React Query handles dashboard data fetching automatically
  // No manual loadDashboardData function needed
  console.log('📊 Dashboard: Loaded stats from cache/API', summary);

  // Function to load graph data
  const loadGraphData = useCallback(async (startDate, endDate) => {
    try {
      setGraphLoading(true);
      
      // ✅ Phase 6C: Graph endpoint restored using unified /api/campaign-data?mode=graph
      console.log(`📊 [Dashboard] Loading graph data from unified endpoint...`);

      // Validate date range
      if (!startDate || !endDate) {
        console.error("Invalid date range provided");
        setGraphData([]);
        setGraphLoading(false);
        return;
      }

      // Ensure endDate is not before startDate
      if (endDate.isBefore(startDate)) {
        console.error("End date cannot be before start date");
        setGraphData([]);
        setGraphLoading(false);
        return;
      }

      // Format dates for API
      const formattedStartDate = startDate.format('YYYY-MM-DD');
      const formattedEndDate = endDate.format('YYYY-MM-DD');

      // Make the API request to unified graph endpoint
      const response = await axiosInstance.get(`/api/campaign-data`, {
        params: {
          mode: 'graph',
          startDate: formattedStartDate,
          endDate: formattedEndDate,
        },
      });

      if (response.data && response.data.data) {
        // Use data directly from backend (already formatted)
        const transformedData = response.data.data.map(item => ({
          date: item.date, // Backend already formats this as 'MMM DD'
          fullDate: item.fullDate || item.date,
          campaignsCreated: item.campaignsCreated || 0,
          emailsSent: item.emailsSent || 0,
        }));
        
        // Filter out any invalid data points
        const validData = transformedData.filter(item => 
          item.date && item.fullDate && 
          typeof item.campaignsCreated === 'number' && 
          typeof item.emailsSent === 'number'
        );
        
        // Debug logging
        const totalEmails = validData.reduce((sum, item) => sum + item.emailsSent, 0);
        const daysWithEmails = validData.filter(item => item.emailsSent > 0).length;
        console.log(`📊 Dashboard Graph Data: ${validData.length} days total, ${daysWithEmails} days with emails, ${totalEmails} total emails`);
        
        if (totalEmails > 0) {
          console.log('📈 Days with email activity:', validData.filter(item => item.emailsSent > 0));
        }
        
        setGraphData(validData);
      } else {
        // No data returned, set empty array
        console.log('⚠️ No graph data returned from API');
        setGraphData([]);
      }
    } catch (err) {
      console.error("❌ [Dashboard] Error fetching graph data:", err);
      setError("Failed to load graph data. Please try again later.");
      setGraphData([]);
    } finally {
      setGraphLoading(false);
    }
  }, []);

  // Update real-time clock
  useEffect(() => {
    const interval = setInterval(() => {
      const now = new Date();
      const formattedTime = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      const formattedDate = now.toLocaleDateString();
      setCurrentTime(`${formattedDate} ${formattedTime}`);
    }, 1000);

    return () => clearInterval(interval);
  }, []);

  // Handle initial data loading and token from URL
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("token");

    if (token) {
      // Store the token
      localStorage.setItem("token", token);
      // Remove token from URL without triggering a refresh
      window.history.replaceState({}, document.title, "/dashboard");
    }

    // ✅ React Query handles dashboard data automatically
    // Load initial graph data only
    loadGraphData(dateRange[0], dateRange[1]);
  }, [loadGraphData, dateRange]);

  // Load graph data when date range changes
  useEffect(() => {
    if (dateRange && dateRange[0] && dateRange[1]) {
      loadGraphData(dateRange[0], dateRange[1]);
    }
  }, [dateRange, loadGraphData]);

  // Handle date range change
  const handleDateRangeChange = (dates) => {
    if (dates && dates[0] && dates[1]) {
      // Validate that end date is not before start date
      if (dates[1].isBefore(dates[0])) {
        console.error("End date cannot be before start date");
        return;
      }
      
      // Prevent future dates beyond today
      const today = moment();
      const adjustedEndDate = dates[1].isAfter(today) ? today : dates[1];
      
      setDateRange([dates[0], adjustedEndDate]);
    }
  };

  if (loading) {
    return (
      <div className="dashboard-layout">
        <Sidebar />
        <div className="dashboard-main">
          <p>Loading...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="dashboard-layout">
        <Sidebar />
        <div className="dashboard-main">
          <p className="error-message">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="dashboard-layout">
      <Sidebar />
      <div className="dashboard-main">
        <div className="campaigns-header">
          <h1>Dashboard</h1>
          <div className="realtime-clock">{currentTime}</div> {/* Real-time clock */}
        </div>

        <div className="dashboard-cards">
          <div className="card-item">
            <div className="card-number">{summary.totalCampaigns}</div>
            <div className="card-title">Total Campaigns</div>
          </div>
          <div className="card-item">
            <div className="card-number">{summary.totalEmailsSent}</div>
            <div className="card-title">Total Emails Sent</div>
          </div>
          <div className="card-item">
            <div className="card-number">{summary.activeCampaigns}</div>
            <div className="card-title">Active Campaigns</div>
          </div>
        </div>

        <div className="dashboard-graph">
          <div className="graph-header">
            <h3>Daily Performance Overview</h3>
            <div className="date-range-picker">
              <RangePicker
                value={dateRange}
                onChange={handleDateRangeChange}
                format="YYYY-MM-DD"
                allowClear={false}
                disabledDate={(current) => current && current > moment().endOf('day')}
                style={{ marginLeft: '20px' }}
                placeholder={['Start Date', 'End Date']}
              />
            </div>
          </div>
          
          {graphLoading ? (
            <div className="graph-loading-state">
              <div className="loading-spinner"></div>
              <p>Loading graph data...</p>
            </div>
          ) : graphData.length === 0 ? (
            <div className="graph-empty-state">
              <div className="empty-state-icon">📊</div>
              <h4>No activity found</h4>
              <p>No activity found for the selected date range.</p>
              <p>Try selecting a different date range or create some campaigns to see data here.</p>
            </div>
          ) : (
            <ResponsiveContainer width="100%" height={400}>
              <LineChart
                data={graphData}
                margin={{ top: 20, right: 30, left: 20, bottom: 20 }}
              >
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis 
                  dataKey="date" 
                  tick={{ fontSize: 12 }}
                  angle={-45}
                  textAnchor="end"
                  height={80}
                />
                <YAxis 
                  yAxisId="campaigns" 
                  orientation="left"
                  tick={{ fontSize: 12 }}
                  label={{ value: 'Campaigns Created', angle: -90, position: 'insideLeft' }}
                />
                <YAxis 
                  yAxisId="emails" 
                  orientation="right"
                  tick={{ fontSize: 12 }}
                  label={{ value: 'Emails Sent', angle: 90, position: 'insideRight' }}
                />
                <Tooltip 
                  labelFormatter={(value, payload) => {
                    if (payload && payload[0] && payload[0].payload) {
                      return `📅 ${payload[0].payload.fullDate}`;
                    }
                    return `📅 ${value}`;
                  }}
                  formatter={(value, name) => {
                    const icon = name === 'Emails Sent' ? '📧' : '📋';
                    return [`${icon} ${name}: ${value}`, ''];
                  }}
                  separator=""
                  labelStyle={{ fontWeight: 'bold', marginBottom: '5px' }}
                  contentStyle={{ 
                    backgroundColor: '#fff', 
                    border: '1px solid #ccc', 
                    borderRadius: '4px',
                    padding: '8px'
                  }}
                />
                <Legend 
                  formatter={(value) => {
                    const icon = value === 'Emails Sent' ? '🔵' : '🟢';
                    return `${icon} ${value}`;
                  }}
                  wrapperStyle={{ paddingTop: '10px' }}
                />
                <Line
                  yAxisId="campaigns"
                  type="monotone"
                  dataKey="campaignsCreated"
                  stroke="#82ca9d"
                  strokeWidth={2}
                  name="Campaigns Created"
                  dot={{ r: 4 }}
                />
                <Line
                  yAxisId="emails"
                  type="monotone"
                  dataKey="emailsSent"
                  stroke="#8884d8"
                  strokeWidth={2}
                  name="Emails Sent"
                  dot={{ r: 4 }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
};

export default Dashboard;