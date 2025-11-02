import React, { useState, useEffect } from "react";
import { message } from "antd";
import { ArrowLeftOutlined, PlusOutlined } from "@ant-design/icons";
import { useNavigate } from "react-router-dom";
import "./styles/ManageAccounts.css";
import Sidebar from "./Sidebar";
import axiosInstance from "../utils/axios";
import API_BASE_URL from "../config/api"; // Import API base URL
import axios from "axios";


axiosInstance.interceptors.request.use((config) => {
  const token = localStorage.getItem("token");
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

const ManageAccounts = () => {
  const [accounts, setAccounts] = useState([]);
  const [loading, setLoading] = useState(false);
  const [authorizedAccounts, setAuthorizedAccounts] = useState([]);
  const [totalRemainingQuota, setTotalRemainingQuota] = useState(0);
  const navigate = useNavigate();
  
const fetchAccounts = async () => {
  setLoading(true);
  const token = localStorage.getItem("token");

  if (!token) {
    message.error("Missing token. Please log in again.");
    setLoading(false);
    return;
  }

  try {
    // ✅ Use V2 endpoint for instant Gmail account fetching
    const apiUrl = process.env.REACT_APP_API_URL || API_BASE_URL;
    const response = await axios.get(`${apiUrl}/api/accounts-v2/current`, {
      headers: { Authorization: `Bearer ${token}` }
    });

    console.log("📧 Gmail accounts response (V2):", response.data);

    // ✅ SAFETY PATCH: Ensure response data exists
    if (!response.data) {
      throw new Error("No data received from server");
    }

    // ✅ SAFETY PATCH: Ensure accounts is always an array
    const accounts = Array.isArray(response.data.accounts) ? response.data.accounts : [];
    setAccounts(accounts);

    // Save to localStorage so EmailCampaigns.js can access it
    localStorage.setItem("gmailAccounts", JSON.stringify(accounts));

    // Calculate total remaining quota
    const totalRemaining = accounts.reduce((sum, account) => sum + (account.remainingQuota || 0), 0);
    setTotalRemainingQuota(totalRemaining);

    // Set authorized accounts
    const authorized = accounts.filter(acc => acc.isAuthorized).map(acc => acc.email);
    setAuthorizedAccounts(authorized);

    if (accounts.length === 0) {
      console.log("ℹ️ No Gmail accounts found for user");
    } else {
      console.log(`✅ Loaded ${accounts.length} Gmail accounts`);
    }

  } catch (error) {
    console.error("❌ Error fetching Gmail accounts:", error);
    const errorMsg = error.response?.data?.error || error.message || "Failed to fetch Gmail accounts";
    message.error(errorMsg);
    
    // If it's an auth error, redirect to login
    if (error.response?.status === 401 || error.response?.status === 403) {
      localStorage.removeItem("token");
      navigate("/login");
    }
  } finally {
    setLoading(false);
  }
};

  // Fetch accounts on component mount
  useEffect(() => {
    fetchAccounts();
  }, []);

  // Listen for account additions from popup
  useEffect(() => {
    const handleMessage = (event) => {
      if (event.data === "account_added") {
        console.log("🔄 Account added, refreshing accounts list");
        // ✅ AFC PATTERN: Don't auto-fetch - page will reload on line 159
        // This prevents redundant API calls during OAuth flow
      }
    };

    window.addEventListener("message", handleMessage);
    return () => window.removeEventListener("message", handleMessage);
  }, []);

  // ❌ REMOVED: Periodic refresh (AFC doesn't do this)
  // ✅ AFC PATTERN: Only fetch on mount and manual user actions
  // Accounts don't change frequently enough to justify 60-second polling
  // useEffect(() => {
  //   if (accounts.length > 0) {
  //     const accountsInterval = setInterval(fetchAccounts, 60000);
  //     return () => clearInterval(accountsInterval);
  //   }
  // }, [accounts.length]);

  // ✅ Navigate back function
  const handleBack = () => {
    navigate(-1);
  };
  const authorizeAccount = async (email) => {
    try {
      localStorage.setItem("authorizingEmail", email);
      window.open(
        `${API_BASE_URL}/api/auth/google?email=${encodeURIComponent(email)}&isNewAccount=true`,
        "_blank",
        "width=500,height=600"
      );
    } catch (error) {
    }
  };

  const addAccount = () => {
    const token = localStorage.getItem("token");
    setLoading(true);
  
    const width = 500;
    const height = 600;
    const left = window.screenX + (window.outerWidth - width) / 2;
    const top = window.screenY + (window.outerHeight - height) / 2;
  
    const popup = window.open(
      `${API_BASE_URL}/api/auth/google?mainUserToken=${token}`,
      "_blank",
      `width=${width},height=${height},left=${left},top=${top},noopener,noreferrer`
    );
  
    const handleMessage = (event) => {
      if (event.data === "account_added") {
        console.log("✅ Account added!");
        setTimeout(() => {
          window.removeEventListener("message", handleMessage);
          setLoading(false);
          if (popup && !popup.closed) popup.close();
  
          // ✅ AFC PATTERN: Reload page (includes fresh account fetch)
          // No need for explicit fetchAccounts() call before reload
          window.location.reload();
        }, 500);
      }
    };
  
    window.addEventListener("message", handleMessage);
  };
  
  const removeAccount = async (email) => {
    if (!email) {
      message.error("Invalid account. Please try again.");
      return;
    }
  
    try {
      // Optimistic UI update
      setAccounts((prev) => prev.filter((acc) => acc.email !== email));
  
      // Backend removal
      await axiosInstance.delete(`/api/auth/accounts/gmail/${encodeURIComponent(email)}`);
      message.success("Account removed successfully.");
    } catch (error) {
      console.error("❌ Error removing account:", error);
      message.error("❌ Failed to remove account. Please try again.");
      // ✅ AFC PATTERN: Optimistic update reverts automatically on error
      // Refetch to sync state with backend
      fetchAccounts();
    }
  };
  
  // ❌ REMOVED: Duplicate mount useEffect (already have one on line 91)
  
// Show a toast message while waiting for popup login
useEffect(() => {
  if (loading) {
    message.loading({ content: 'Waiting for Google authorization...', key: 'oauth' });
  } else {
    message.destroy('oauth');
  }
}, [loading]);

  const getInitials = (email) => {
    if (!email || typeof email !== "string") return "?";  // Prevents errors
    return email.charAt(0).toUpperCase();
};

  

  return (
    <div className="dashboard-layout">
      <Sidebar />
      <div className="dashboard-main">
        <div className="manage-accounts-container">
          <div className="manage-accounts-header">
            <button className="back-button" onClick={handleBack}>
              <ArrowLeftOutlined /> Back
            </button>
            <h1>Manage Gmail Accounts</h1>
            <p className="quota-info">
            Quota: {totalRemainingQuota} / 40 per day
            </p>
          </div>

          <div className="accounts-section">
            <div className="accounts-section-header">
              <div className="accounts-section-title">
                Gmail Accounts
                <span className="account-count">{accounts.length}</span>
              </div>
            </div>

            <div className="accounts-list">
            {loading ? (
  <div className="loading-spinner">Loading accounts...</div>
) : (
  Array.isArray(accounts) &&
  accounts
    .filter(account => account && account.email) 
    .map((account) => (
      <div key={account.email} className="account-item">
        <div className="account-info">
          <div className="account-avatar">{getInitials(account.email)}</div>
          <span className="account-email">{account.email}</span>
        </div>
        <div className="account-actions">
          {authorizedAccounts.includes(account.email) ? (
            <span className="account-status authorized">Authorized ✓</span>
          ) : (
            <button className="authorize-button" onClick={() => authorizeAccount(account.email)}>
              Active ✓
            </button>
          )}
          <button className="remove-button" onClick={() => removeAccount(account.email)}>×</button>
        </div>
        <div className="quota-info">
          <span>Emails remaining today: {account.remainingQuota || 0}/40</span>
          <span>Resets: Daily at UTC midnight</span>
        </div>
      </div>
    ))
)}

</div>

          </div>

          <div className="add-account-section">
            <div className="add-account-form">
              <button
                className="add-button"
                onClick={addAccount}
                disabled={loading}
              >
                <PlusOutlined /> Add Account
              </button>
            </div>
          </div>
          {loading && (
  <div className="loading-popup-message">
    ⏳ Waiting for Google authorization to complete...
  </div>
)}

          <div className="notes-card">
            <div className="notes-list">
            <div className="notes-list-item">
                • You can use the added account to send Campaigns emails
              </div>
              <div className="notes-list-item">
                • Check the profile in the sidebar to ensure the correct account is selected
              </div>
              <div className="notes-list-item">
                • All email campaigns will be sent from the selected account
              </div>
              <div className="notes-list-item">
                • Make sure the account has Gmail API access enabled
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ManageAccounts;
