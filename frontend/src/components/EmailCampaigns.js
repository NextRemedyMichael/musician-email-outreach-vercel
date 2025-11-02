import React, { useState, useEffect, useCallback } from "react";
import { Table, Button, Modal, Form, Input, message, Space, Select } from "antd";
import { useNavigate } from "react-router-dom";
import moment from 'moment';
import axiosInstance from "../utils/axios";
import Sidebar from "./Sidebar"; 
import API_BASE_URL from "../config/api";
import "./styles/EmailCampaigns.css";
import countryList from "react-select-country-list";
// ✅ Spintax v2 (unified system - v1 removed)
import { convertAndGenerate } from '../core/spintax-v2/engine';
import { validateForCampaign } from '../core/spintax-v2/validator';
import { SPINTAX_CONFIG } from '../core/spintax-v2/config';
// ✅ Phase 6C: Unified React Query hooks (single source of truth)
import { 
  useCampaignsList, 
  useCampaignsListLightweight, // ✅ AFC PATTERN: Lightweight 30-second polling
  useCampaignDataInvalidation,
  useCreateCampaignUnified as useCreateCampaign,
  useDeleteCampaignUnified as useDeleteCampaign,
  useRunCampaignUnified as useRunCampaign
} from '../hooks/useCampaignData';
// ✅ Optimistic updates for instant UI feedback (post-payment)
import { useOptimisticCampaignUpdate, initGlobalOptimisticUpdate } from '../hooks/useCampaignDataOptimistic';
import { useQueryClient } from '@tanstack/react-query';
// ✅ Phase 3B: Extracted campaign components
import NewDailyQuota from './campaigns/NewDailyQuota';
import { getCampaignTableColumns } from './campaigns/campaignTableColumns';
import CreateCampaignModal from './campaigns/CreateCampaignModal';
import SpintaxPreviewModal from './campaigns/SpintaxPreviewModal';
import CampaignDetailsModal from './campaigns/CampaignDetailsModal';
import GmailAccountModal from './campaigns/GmailAccountModal';

// Feature flag to control v2 usage (controlled by UI toggle)
const USE_SPINTAX_V2_DEFAULT = true; // ✅ v2 is now the default (single source of truth)
const SHOW_SPINTAX_DEBUG_UI = false; // ✅ Hide all debug/metadata UI (keep functionality)
// ✅ Phase 6C: All campaigns use unified /api/campaign-data endpoint 

const { TextArea } = Input;

// ✅ AFC Pattern: Country name helper
const allCountries = countryList().getData();
const countryOptions = [
  { name: "Global", code: "" },
  ...allCountries.map((country) => ({
    name: country.label,
    code: country.value,
  })),
];

// ✅ AFC Pattern: ProgressInfo component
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

/**
 * EVENT-DRIVEN CAMPAIGN REFRESH SYSTEM
 * 
 * This replaces the previous polling system with event-driven refreshes.
 * Campaigns are now refreshed ONLY when:
 * 1. Component mounts (initial load)
 * 2. Campaign is created successfully (single verification)
 * 3. Manual webhook retry is triggered
 * 4. Custom 'refreshCampaigns' event is dispatched
 * 5. User navigates to /email-campaigns page
 * 
 * Usage: Call window.triggerCampaignRefresh('source') from anywhere in the app
 * or dispatch: window.dispatchEvent(new CustomEvent('refreshCampaigns', { detail: { source: 'webhook' } }))
 */
window.triggerCampaignRefresh = (source = 'manual') => {
  console.log(`🔄 Triggering campaign refresh from: ${source}`);
  window.dispatchEvent(new CustomEvent('refreshCampaigns', { 
    detail: { source } 
  }));
};

// ✅ DEBUG: Test functions for verifying event-based system
window.testEventSystem = () => {
  console.log('🧪 Testing event-based refresh system...');
  console.log('🧪 Available refresh triggers:');
  console.log('  - window.triggerCampaignRefresh("test")');
  console.log('  - Campaign creation (automatic)');
  console.log('  - Webhook retry (manual)');
  console.log('  - Page navigation (automatic)');
  
  // Test the event system
  window.triggerCampaignRefresh('test');
  console.log('🧪 Test event dispatched!');
};

// ✅ REMOVED: Helper function no longer needed since we use backend-calculated data

const EmailCampaigns = () => {
  // ✅ Phase 6C: Unified mode only (single source of truth)
  console.log(`📧 [EmailCampaigns] Using UNIFIED data source (/api/campaign-data)`);
  
  // ✅ AFC PATTERN: Use lightweight summary for 30-second polling (50-90ms response time)
  // Expanded summary now includes ALL table fields: searchTerm, country, recipients, quota, etc.
  // This matches AFC architecture: lightweight polling + full details on-demand
  const { 
    campaigns, 
    isLoading: loading, 
    isRefetching,
    refetch: refetchCampaigns,
    total,
    debug 
  } = useCampaignsListLightweight();
  
  // ✅ Listen for campaign updates and invalidate cache
  useCampaignDataInvalidation();
  
  // ✅ Optimistic updates for instant UI feedback (e.g., post-payment)
  const queryClient = useQueryClient();
  const { updateCampaign } = useOptimisticCampaignUpdate();
  
  // Initialize global helper for use in PaymentPage
  React.useEffect(() => {
    initGlobalOptimisticUpdate(queryClient);
  }, [queryClient]);
  
  // ✅ Phase 1: Cleanup - removed legacy usePendingCampaigns (not needed with unified hooks)
  
  const createCampaignMutation = useCreateCampaign();
  const deleteCampaignMutation = useDeleteCampaign();
  const runCampaignMutation = useRunCampaign();
  
  // UI state (not cached)
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [isDetailsModalVisible, setIsDetailsModalVisible] = useState(false);
  const [selectedCampaign, setSelectedCampaign] = useState(null);
  const [isGmailModalVisible, setIsGmailModalVisible] = useState(false);
  const [gmailAccounts, setGmailAccounts] = useState([]);
  const [selectedGmailAccount, setSelectedGmailAccount] = useState(null);
  const [selectedGmailForCreation, setSelectedGmailForCreation] = useState(null);
  const [cities, setCities] = useState([]);
  const [form] = Form.useForm();
  const navigate = useNavigate();
  const [spintaxPreview, setSpintaxPreview] = useState([]);
  const [isSpintaxModalVisible, setIsSpintaxModalVisible] = useState(false);
  const [useSpintaxTemplate, setUseSpintaxTemplate] = useState(false);
  const [spintaxVariations, setSpintaxVariations] = useState([]);
  const [useSpintaxV2, setUseSpintaxV2] = useState(USE_SPINTAX_V2_DEFAULT);
  const [spintaxMetadata, setSpintaxMetadata] = useState(null);
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [selectedCampaignId, setSelectedCampaignId] = useState(null);
  
  // ❌ REMOVED: Duplicate subscription check (redundant with checkSubscriptionStatus below)
  // This eliminates 1 unnecessary API call per page load (Priority 1 quick win)
  
  // Check subscription status
  const checkSubscriptionStatus = useCallback(async () => {
    try {
      const response = await axiosInstance.get("/api/subscribe/status");
      setIsSubscribed(response.data.isSubscribed);
    } catch (error) {
      console.error("Error checking subscription status:", error);
    }
  }, []);

  useEffect(() => {
    checkSubscriptionStatus();
  }, [checkSubscriptionStatus]);

  // ✅ React Query handles fetching - no manual fetchCampaigns needed
  // Campaigns are automatically cached and refetched based on configuration
  console.log(`📊 EmailCampaigns: Loaded ${campaigns.length} campaigns from cache/API (loading: ${loading}, refetching: ${isRefetching})`);
  

// Fetch cities from backend
const fetchCities = useCallback(async () => {
  try {
    const response = await axiosInstance.get(`${API_BASE_URL}/api/venues/cities`);  // ✅ Ensures correct API URL
    console.log("Cities response:", response.data);
    setCities(response.data.cities || []);  // ✅ Handles undefined response
  } catch (error) {
    console.error("Error fetching cities:", error);
    message.error("Failed to fetch cities");
  }
}, []);

// Fetch venues when city is selected
// Fetch venues when city is selected
const fetchVenuesByCity = useCallback(async (city) => {
  if (!city) return;

  try {
    const response = await axiosInstance.get(`${API_BASE_URL}/api/venues/by-city/${encodeURIComponent(city)}`);
    
    // ✅ Corrected: backend returns an array of emails directly
    const venueEmails = response.data.venues || [];

    if (form) {
      form.setFieldsValue({ recipients: venueEmails.join(", ") });
    }

  } catch (error) {
    console.error("Error fetching venues:", error);
    message.error("Failed to fetch venues");
  }
}, [form]);


// Handle city selection (currently unused)
// const handleCityChange = (value) => {
//   if (value) {
//     fetchVenuesByCity(value);
//   } else {
//     if (form) {
//       form.setFieldsValue({ recipients: "" });  // ✅ Clears recipients when no city is selected
//     }
//   }
// };


  // ✅ AFC PATTERN: Load Gmail accounts (called on mount, not on modal open)
  const loadGmailAccounts = useCallback(async () => {
    try {
      // ✅ AFC V2 PATTERN: Use accounts-v2/current with quota calculation
      // This endpoint calls calculateRemainingQuotaFromSendLog() for accurate quota
      const response = await axiosInstance.get("/api/accounts-v2/current");
      if (response.data && response.data.accounts && response.data.accounts.length > 0) {
        const accounts = response.data.accounts.filter(acc => acc.isAuthorized);
        // Map to expected format (quotaRemaining → remainingQuota for backward compatibility)
        const mappedAccounts = accounts.map(acc => ({
          ...acc,
          remainingQuota: acc.quotaRemaining || acc.remainingQuota || 40
        }));
        setGmailAccounts(mappedAccounts);
        console.log('🔍 Gmail v2 - Loaded accounts from API:', mappedAccounts);
        return;
      }
    } catch (error) {
      console.warn('Could not fetch Gmail accounts from API, trying localStorage:', error);
    }
    
    // Fallback to localStorage
    const savedAccounts = localStorage.getItem('gmailAccounts');
    if (savedAccounts) {
      const accounts = JSON.parse(savedAccounts);
      setGmailAccounts(accounts);
      console.log('🔍 Loaded Gmail accounts from localStorage:', accounts);
    } else {
      console.log('🔍 No Gmail accounts found');
      setGmailAccounts([]);
    }
  }, []);

  // ✅ AFC PATTERN: Fetch Gmail accounts once on component mount (not on modal open)
  // This eliminates the 41ms blocking lag when opening the Create Campaign modal
  useEffect(() => {
    loadGmailAccounts();
    console.log('✅ [Gmail] Accounts loaded on mount (AFC pattern - 0ms modal lag)');
  }, [loadGmailAccounts]);

  // ✅ AFC PATTERN: Handle opening create campaign modal (no refetch - uses cached accounts)
  const handleOpenCreateModal = () => {
    setIsModalVisible(true);
    
    // ✅ Minimal delay for form to mount before auto-selecting (AFC pattern)
    setTimeout(() => {
      const availableOptions = [
        // Default Firebase user email
        ...(() => {
          try {
            const token = localStorage.getItem('token');
            if (token) {
              const decoded = JSON.parse(atob(token.split('.')[1]));
              return [decoded.email];
            }
          } catch (error) {
            console.warn('Could not decode token for default email:', error);
          }
          return [];
        })(),
        // Gmail accounts (already loaded on mount)
        ...gmailAccounts.map(account => account.email)
      ];
      
      if (availableOptions.length > 0) {
        const firstAccount = availableOptions[0];
        form.setFieldsValue({ gmailAccount: firstAccount });
        console.log('🔍 Auto-selected Gmail account:', firstAccount);
      }
    }, 50); // 50ms is enough for form to mount (half of original 100ms delay)
  };

  // Add Gmail account popup (similar to ManageAccounts.js)
  const handleAddGmailPopup = () => {
    const token = localStorage.getItem("token");
    
    const width = 500;
    const height = 600;
    const left = window.screenX + (window.outerWidth - width) / 2;
    const top = window.screenY + (window.outerHeight - height) / 2;
  
    window.open(
      `${API_BASE_URL}/api/auth/google?mainUserToken=${token}`,
      "_blank",
      `width=${width},height=${height},left=${left},top=${top},noopener,noreferrer`
    );
    
    // ✅ Event handling moved to useEffect below - prevents listener accumulation
  };

  // ✅ AFC PATTERN: Handle OAuth popup messages and refetch Gmail accounts on success
  useEffect(() => {
    const handleMessage = (event) => {
      console.log("📥 OAuth message received:", event.data);
      
      if (event.data === "account_added") {
        console.log("✅ Gmail account added successfully, refreshing list...");
        // ✅ AFC PATTERN: Refetch Gmail accounts when new account is added
        loadGmailAccounts().then(() => {
          message.success("✅ Gmail account added successfully!");
        }).catch(err => {
          console.error("❌ Failed to refresh Gmail accounts:", err);
          message.error("Account added but failed to refresh list. Please reload the page.");
        });
      } else if (event.data === "account_add_error") {
        console.log("❌ Gmail account add failed");
        message.error("Failed to add Gmail account. Please try again.");
      }
    };

    // Add listener
    window.addEventListener("message", handleMessage);
    
    // ✅ CRITICAL: Always remove listener on cleanup (prevents memory leak)
    return () => {
      window.removeEventListener("message", handleMessage);
      console.log("🧹 Cleaned up OAuth message listener");
    };
  }, [loadGmailAccounts]); // ✅ AFC PATTERN: Add loadGmailAccounts dependency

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

  // ✅ Initialize on mount
  useEffect(() => {
    // ✅ AFC PATTERN: Only load essential data on mount
    // Gmail accounts are fetched ONLY when opening Create Campaign modal (on-demand)
    checkSubscriptionStatus();
  }, [checkSubscriptionStatus]); // ✅ Load once only

  // ✅ Event-driven refresh listeners integrated with React Query
  useEffect(() => {
    const handleRefreshCampaigns = (event) => {
      const source = event?.detail?.source || 'event-triggered';
      console.log(`🔄 EmailCampaigns: Event-driven refresh triggered (source: ${source})...`);
      
      // ✅ Phase 1: Invalidation is automatic with useCampaignDataInvalidation
      // No manual refresh needed - React Query handles it
      console.log(`🔄 Campaign refresh triggered from: ${source} (automatic via React Query)`);
    };

    // Listen for the main refresh event and legacy webhook event for compatibility
    window.addEventListener('refreshCampaigns', handleRefreshCampaigns);
    window.addEventListener('campaign-webhook-update', handleRefreshCampaigns);
    
    return () => {
      window.removeEventListener('refreshCampaigns', handleRefreshCampaigns);
      window.removeEventListener('campaign-webhook-update', handleRefreshCampaigns);
    };
  }, []); // No dependencies needed - invalidation is automatic

  // ✅ React Query automatically handles polling for running campaigns
  // No manual interval needed - configured in useCampaigns hook

  // ✅ Phase 6C: Regression guard removed - unified mode is now single source of truth
  // No longer needed since legacy endpoints have been deleted

  // ✅ REMOVED: Tab visibility refresh to reduce unnecessary API calls
  // Campaigns will only refresh on manual navigation, creation, or webhook events

  // Create new campaign
  const handleCreateCampaign = async (values) => {
    try {
      const { emailSubject, city, emailBody, recipients, contactTier, searchTerm, gmailAccount, targetCountry, subscriptionPlan } = values;
      
      // Debug logging for troubleshooting
      console.log('📧 Creating campaign with values:', { emailSubject, emailBody, searchTerm, gmailAccount, contactTier });
  
      // ✅ FIX: Enhanced validation with comprehensive field checking
      const validationErrors = [];
      
      if (!emailSubject || emailSubject.trim() === '') {
        validationErrors.push('Email subject is required');
      }

      if (!emailBody || emailBody.trim() === '') {
        validationErrors.push('Email content is required');
      }

      if (!searchTerm || searchTerm.trim() === '') {
        validationErrors.push('Search term is required');
      }

      if (!gmailAccount || gmailAccount.trim() === '') {
        validationErrors.push('Gmail account must be selected');
      }
      
      if (!contactTier || !["500", "1000"].includes(contactTier)) {
        validationErrors.push('Contact tier must be selected (500 or 1000)');
      }



      // Show all validation errors at once
      if (validationErrors.length > 0) {
        console.error('❌ Campaign creation validation failed:', validationErrors);
        validationErrors.forEach(error => message.error(error));
        return;
      }
      
      console.log('✅ All validation passed, proceeding with campaign creation');
  
      // Convert recipients string to array if it's not already (currently not used since recipients start empty)
      // const recipientsArray = typeof recipients === 'string' 
      //   ? recipients.split(',').map(email => email.trim()).filter(email => email.length > 0)
      //   : (recipients || []);
  
      // Set price based on contact tier
      let amount = contactTier === '1000' ? 25 : 15;
      
      // Add £5 for country targeting if specified (matches backend logic)
      const hasCountryTargeting = !!targetCountry && 
                                  String(targetCountry).trim() !== '' && 
                                  String(targetCountry).toLowerCase() !== 'global';
      if (hasCountryTargeting) {
        amount += 5;
        console.log(`🌍 Target Country add-on: +£5 (${targetCountry})`);
      }
  
      const campaignData = {
        emailSubject,
        city,
        emailBody: emailBody.trim(),
        recipients: [], // Start empty, will be populated after payment via Apify
        contactTier,
        amount,
        searchTerm,
        gmailAccount: gmailAccount,
        targetCountry: targetCountry || "",
        subscriptionPlan: subscriptionPlan || ""
      };

      // Include pre-spun variations if user used Spintax Template
      if (useSpintaxTemplate && spintaxVariations.length > 0) {
        campaignData.contentVariations = spintaxVariations;
        // Also populate the emailBody field with one of the variations
        campaignData.emailBody = spintaxVariations[0];
        console.log('📊 SPINTAX DEBUG: Pre-spun variations added to campaign:', {
          count: spintaxVariations.length,
          firstVariation: spintaxVariations[0]
        });
      } else {
        console.log('📊 SPINTAX DEBUG: NOT adding contentVariations:', {
          useSpintaxTemplate,
          spintaxVariationsCount: spintaxVariations.length
        });
      }

      // ✅ Use React Query mutation for campaign creation
      const result = await createCampaignMutation.mutateAsync(campaignData);
  
      if (result) {
        console.log("✅ Campaign created successfully via React Query!");
        console.log("✅ Campaign ID:", result.id);
        
        message.success("Campaign created successfully! Redirecting to payment...");
        setIsModalVisible(false);
        form.resetFields();
        setSelectedGmailForCreation(null);
        setUseSpintaxTemplate(false);
        setSpintaxVariations([]);
        
        // ✅ React Query handles optimistic updates automatically
        // Navigate to payment page
        navigate(`/payment/${result.id}`);
      }
    } catch (error) {
      console.error('❌ Error creating campaign:', error.response?.data || error.message);
      
      // Provide specific error feedback based on error type
      if (error.response?.status === 401) {
        message.error("Authentication failed. Please log in again.");
        navigate("/login");
      } else if (error.response?.status === 400) {
        message.error(error.response?.data?.error || "Invalid campaign data. Please check all fields.");
      } else if (error.response?.status === 500) {
        message.error("Server error. Please try again in a moment.");
      } else {
        message.error(error.response?.data?.error || "Failed to create campaign. Please try again.");
      }
    }
  };


  

  const handleRunCampaign = async (campaignId) => {
    try {
      // ✅ Phase 3: Use unified endpoint (replaced /api/email-campaigns)
      const { data: campaign } = await axiosInstance.get(`/api/campaign-data/${campaignId}`);
  
      console.log("Campaign Details:", campaign);
  
      // ✅ Only allow manual run for draft campaigns (debug mode)
      if (campaign.status !== "draft") {
        message.error(`Manual run only allowed for draft campaigns. Current status: ${campaign.status}. Use production flow instead.`);
        return;
      }

      if (campaign.paymentStatus !== "paid") {
        const amount = campaign.amount || (campaign.contactTier === "1000" ? 25 : 15);
        message.info("Payment required before running campaign");
        navigate(`/payment?campaignId=${campaignId}&amount=${amount}`);
        return;
      }
  
      // ✅ Fetch Gmail accounts before opening modal (use V2 endpoint)
      const response = await axiosInstance.get("/api/accounts-v2/current");
      if (response.data && response.data.accounts.length > 0) {
        const availableAccounts = response.data.accounts.filter(acc => acc.isAuthorized && ((acc.quotaRemaining || acc.remainingQuota || 0) > 0));
        if (availableAccounts.length === 0) {
          message.error("No Gmail accounts with available quota. Please wait for quota to reset or add more accounts.");
          return;
        }
        setGmailAccounts(availableAccounts);
      } else {
        setGmailAccounts([]);
        message.error("No Gmail accounts available. Please add an account first.");
        return;
      }
  
      // ✅ Open the modal only if accounts exist
      setIsGmailModalVisible(true);
      setSelectedCampaignId(campaignId);
    } catch (error) {
      console.error("❌ Error in handleRunCampaign:", error);
      
      if (error.response?.status === 401) {
        message.error("Session expired. Please log in again.");
        navigate("/login");
      } else if (error.response?.status === 404) {
        message.error("Campaign not found. Please refresh the page manually.");
      } else if (error.response?.status === 403) {
        message.error("You don't have permission to run this campaign.");
      } else {
        message.error(error.response?.data?.error || "Failed to run campaign. Please try again.");
      }
    }
  };
  
  
  
  const handleGmailAccountSelect = async () => {
    if (!selectedGmailAccount) {
      message.error("Please select a Gmail account");
      return;
    }
  
    try {
      // Extract email (now that we're using objects, just get the email directly)
      const emailOnly = typeof selectedGmailAccount === 'string' 
        ? selectedGmailAccount.split(' (')[0] // Handle legacy string format
        : selectedGmailAccount; // Already just the email
      
      // ✅ Use React Query mutation for running campaign
      await runCampaignMutation.mutateAsync({
        campaignId: selectedCampaignId,
        gmailAccount: emailOnly
      });
      
        message.success("Campaign started successfully! Emails will be sent with delays.");
      // React Query handles refresh automatically
    } catch (error) {
      console.error("Error running campaign:", error);
      message.error(error.response?.data?.error || "Failed to run campaign");
    } finally {
      setIsGmailModalVisible(false);
      setSelectedCampaignId(null);
      setSelectedGmailAccount(null);
    }
  };
  

  // Handle deleting a campaign (uses React Query mutation)
  const handleDeleteCampaign = async (campaignId) => {
    try {
      await deleteCampaignMutation.mutateAsync(campaignId);
      message.success("Campaign deleted successfully!");
      // React Query handles cache updates automatically
    } catch (error) {
      message.error(error.response?.data?.error || "Failed to delete campaign");
      if (error.response?.status === 401) {
        navigate("/login");
      }
    }
  };

const handleSpintaxConvert = () => {
  const currentText = form.getFieldValue("emailBody");

  if (useSpintaxV2) {
    // ✅ Spintax v2 flow
    console.log('🌀 [Spintax v2] Converting text with v2 engine');
    
    const result = convertAndGenerate(currentText, SPINTAX_CONFIG.DEFAULT_VARIATION_COUNT);
    
    if (!result.success) {
      message.error(`Spintax v2 error: ${result.error}`);
      return;
    }
    
    // Validate variations
    const validation = validateForCampaign(result.variations);
    
    if (!validation.valid) {
      message.warning(`Validation issues: ${validation.summary}`);
    }
    
    // Show validation warnings if any
    if (validation.warnings && validation.warnings.length > 0) {
      validation.warnings.forEach(warning => {
        message.warning(warning);
      });
    }
    
    // Update preview state
    setSpintaxPreview(result.variations);
    setSpintaxMetadata({
      ...result.metadata,
      validation: validation.summary
    });
    setIsSpintaxModalVisible(true);
    
    // Debug logging (only when SHOW_SPINTAX_DEBUG_UI is enabled)
    if (SHOW_SPINTAX_DEBUG_UI) {
      console.log('🌀 [Spintax v2] Preview generated:', {
        inputType: result.metadata.inputType,
        variationsCount: result.variations.length,
        validation: validation.summary
      });
      
      // 🔍 DEBUG: Check for unresolved spintax
      console.log('🔍 DEBUG - Checking variations for unresolved spintax:');
      result.variations.forEach((v, i) => {
        const hasUnresolved = v.includes('{') || v.includes('|') || v.includes('}');
        console.log(`  Variation ${i + 1}: ${hasUnresolved ? '❌ UNRESOLVED' : '✅ Clean'}`, hasUnresolved ? v.substring(0, 100) : '');
      });
      console.log('🔍 Intermediate spintaxText:', result.spintaxText.substring(0, 200));
    }
  } else {
    // ✅ Spintax v1 (legacy) flow
    console.log('🌀 [Spintax v1] Converting text with v1 engine (legacy)');
    
    // Detect if user already included Spintax syntax manually
    const hasSpintaxSyntax = /\{[^{}]*\|[^{}]*\}/.test(currentText);

    // ✅ Phase 1: Use Spintax v2 only (v1 removed)
    const result = convertAndGenerate(currentText, { count: 5 });

    // Update preview modal
    setSpintaxPreview(result.variations);
    setSpintaxMetadata(result.metadata);
    setIsSpintaxModalVisible(true);
  }
};


// Handle showing campaign details
// Handle showing campaign details
const showCampaignDetails = (campaign) => {
  let createdAtFormatted = 'N/A';

  if (campaign.createdAt) {
    if (campaign.createdAt._seconds) {
      // Firestore Timestamp object with _seconds
      createdAtFormatted = moment(new Date(campaign.createdAt._seconds * 1000)).format('MMMM D, YYYY h:mm A');
    } else if (campaign.createdAt.seconds) {
      // Firestore Timestamp object with seconds
      createdAtFormatted = moment(new Date(campaign.createdAt.seconds * 1000)).format('MMMM D, YYYY h:mm A');
    } else if (campaign.createdAt.toDate) {
      // Firestore SDK Timestamp
      createdAtFormatted = moment(campaign.createdAt.toDate()).format('MMMM D, YYYY h:mm A');
    } else {
      // Already formatted or standard Date
      createdAtFormatted = moment(new Date(campaign.createdAt)).format('MMMM D, YYYY h:mm A');
    }
  }

  const formattedCampaign = {
    ...campaign,
    createdAt: createdAtFormatted
  };

  setSelectedCampaign(formattedCampaign);
  setIsDetailsModalVisible(true);
};



  // ✅ Phase 3B: Using extracted campaignTableColumns module
  const columns = getCampaignTableColumns({
    handleRunCampaign,
    handleDeleteCampaign,
    showCampaignDetails,
    isSubscribed,
    navigate
  });

  const handleSubscribeClick = () => {
    navigate('/subscribe');
  };

  // ✅ Handle webhook retry
  const handleRetryWebhook = async (campaignId, forceRetry = false) => {
    try {
      console.log("🔄 Retrying webhook for campaign:", campaignId);
      
      // ✅ Phase 3: Use unified endpoint (replaced /api/email-campaigns)
      const response = await axiosInstance.post(`/api/campaign-data/${campaignId}/retry-webhook`, {
        forceRetry
      });

      if (response.data.success) {
        message.success(`Webhook retry triggered! ${response.data.nextStep}`);
        
        // Refresh campaigns list after a delay to show updated status
        setTimeout(() => {
          window.triggerCampaignRefresh('webhook-retry');
        }, 1000);

        // Show additional info about the retry
        Modal.info({
          title: 'Webhook Retry Triggered',
          content: (
            <div>
              <p><strong>Status:</strong> {response.data.message}</p>
              <p><strong>Expected Processing Time:</strong> {response.data.expectedProcessingTime}</p>
              <p><strong>Retry Count:</strong> {response.data.retryCount}</p>
              <p><strong>Next Step:</strong> {response.data.nextStep}</p>
              <p style={{ marginTop: '16px', color: '#666' }}>
                The campaign will automatically refresh when Apify completes the venue scraping.
              </p>
            </div>
          ),
        });
      }
    } catch (error) {
      console.error('❌ Error retrying webhook:', error);
      
      const errorMessage = error.response?.data?.error || 'Failed to retry webhook';
      const errorDetails = error.response?.data?.details;
      
      if (error.response?.status === 400 && error.response?.data?.currentRecipientCount > 0) {
        // Campaign already has recipients - ask if user wants to force retry
        Modal.confirm({
          title: 'Campaign Already Has Recipients',
          content: (
            <div>
              <p>This campaign already has {error.response.data.currentRecipientCount} recipients.</p>
              <p>Do you want to force retry the webhook anyway? This will overwrite existing recipients.</p>
            </div>
          ),
          onOk: () => handleRetryWebhook(campaignId, true),
          okText: 'Force Retry',
          cancelText: 'Cancel',
        });
      } else {
        message.error(`${errorMessage}${errorDetails ? ': ' + errorDetails : ''}`);
      }
    }
  };

  return (
    <div className="dashboard-layout">
      <Sidebar />
      <div className="dashboard-main">
        <div className="campaigns-header">
          <h1>Email Campaigns</h1>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            {process.env.NODE_ENV === 'development' && !localStorage.getItem('token') && (
              <Button
                type="default"
                onClick={() => {
                  window.location.href = '/';
                }}
              >
                🔧 Login (Dev)
              </Button>
            )}
            {isSubscribed ? (
              <Button className="subscription-status-btn" disabled>
                Already Subscribed
              </Button>
            ) : (
              <Button
                type="primary"
                className="subscribe-btn"
                onClick={handleSubscribeClick}
              >
                Subscribe Now!
              </Button>
            )}
            <Button
              type="primary"
              onClick={handleOpenCreateModal}
              className="create-campaign-btn"
            >
              Create Campaign
            </Button>
          </div>
        </div>

        {/* Desktop Table */}
        <div className="campaigns-table-desktop">
          {campaigns.length === 0 && !loading ? (
            <div style={{ textAlign: 'center', padding: '40px', color: '#666' }}>
              {localStorage.getItem('token') ? (
                <div>
                  <h3>No campaigns found</h3>
                  <p>Create your first campaign to get started!</p>
                </div>
              ) : (
                <div>
                  <h3>Please log in to view campaigns</h3>
                  <p>You need to be authenticated to access your campaigns.</p>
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
                <div style={{ marginTop: '20px', padding: '16px', background: '#f0f9ff', borderRadius: '8px', textAlign: 'left' }}>
                  <h4 style={{ color: '#1890ff', marginBottom: '8px' }}>🔧 Development Debug Info:</h4>
                  <p style={{ fontSize: '12px', margin: '4px 0' }}>
                    • Check browser console for campaign fetch details
                  </p>
                  <p style={{ fontSize: '12px', margin: '4px 0' }}>
                    • Token: {localStorage.getItem('token') ? '✅ Present' : '❌ Missing'}
                  </p>
                  <p style={{ fontSize: '12px', margin: '4px 0' }}>
                    • Backend has 50+ campaigns in database
                  </p>
                  <p style={{ fontSize: '12px', margin: '4px 0' }}>
                    • API endpoints: GET /api/email-campaigns
                  </p>
                </div>
              )}
            </div>
          ) : (
            <Table
              dataSource={campaigns}
              columns={columns}
              loading={loading}
              scroll={{ x: 'max-content' }}
              rowKey={(record) => {
                // ✅ FIX: Ensure unique rowKey and log any potential issues
                if (!record.id) {
                  console.warn("⚠️ Campaign found without ID:", record);
                  return `temp-${Date.now()}-${Math.random()}`;
                }
                return record.id;
              }}
            />
          )}
        </div>
        
        {/* Mobile Cards - AFC Pattern: Detailed Layout */}
        <div className="campaigns-cards-mobile">
          {campaigns.map((campaign) => {
            const recipientCount = campaign.totalRecipients || campaign.recipients?.length || 0;
            const sentCount = campaign.sentCount || campaign.emailsSent || 0;
            const pendingCount = recipientCount - sentCount;
            const dailyEmailsSent = campaign.dailyEmailsSent || 0;
            const countryName = countryOptions.find((c) => c.code === campaign.targetCountry)?.name || "Global";
            
            let dateObj;
            if (campaign.createdAt && typeof campaign.createdAt === 'object' && campaign.createdAt.toDate) {
              dateObj = campaign.createdAt.toDate();
            } else if (campaign.createdAt instanceof Date) {
              dateObj = campaign.createdAt;
            } else if (campaign.createdAt) {
              dateObj = new Date(campaign.createdAt);
            }
            const formattedDate = dateObj && !isNaN(dateObj.getTime()) ? dateObj.toLocaleDateString() : "-";

            return (
              <div key={campaign.id} className="campaign-card">
                <div className="card-header">
                  <h3>{campaign.name || campaign.emailSubject || campaign.searchTerm || 'Untitled Campaign'}</h3>
                  <span className={`payment-status-${campaign.paymentStatus === 'paid' ? 'paid' : 'unpaid'}`}>
                    {campaign.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}
                  </span>
                </div>

                <div className="card-info">
                  <div className="info-row">
                    <span className="label">Search Term:</span>
                    <span className="value">{campaign.searchTerm ? `#${campaign.searchTerm}` : "-"}</span>
                  </div>

                  <div className="info-row">
                    <span className="label">Country:</span>
                    <span className="value">{countryName}</span>
                  </div>

                  <div className="info-row">
                    <span className="label">Recipients:</span>
                    <span className="value">
                      {recipientCount > 0 ? (
                        <span style={{ fontWeight: 500 }}>{recipientCount.toLocaleString()}</span>
                      ) : (
                        <span style={{ color: '#faad14' }}>⏳ Waiting for recipients...</span>
                      )}
                    </span>
                  </div>

                  <div className="info-row">
                    <span className="label">Progress:</span>
                    <span className="value">
                      <ProgressInfo 
                        totalSent={sentCount} 
                        totalRecipients={recipientCount} 
                      />
                    </span>
                  </div>

                  <div className="info-row">
                    <span className="label">Daily Quota:</span>
                    <span className="value">
                      <NewDailyQuota 
                        dailyEmailsSent={dailyEmailsSent} 
                        gmailAccount={campaign.gmailAccount || 'N/A'} 
                      />
                    </span>
                  </div>

                  <div className="info-row">
                    <span className="label">Status:</span>
                    <span className="value">
                      {campaign.status === "running" && campaign.paused ? (
                        <div>
                          <span style={{ color: '#ff4d4f' }}>⏸️ Paused</span>
                          <div style={{ fontSize: '12px', color: '#666' }}>
                            {sentCount}/{recipientCount} sent ({pendingCount} pending)
                          </div>
                        </div>
                      ) : campaign.status === "running" && !campaign.paused ? (
                        <div>
                          <span style={{ color: '#1890ff' }}>🤖 Auto-continuing</span>
                          <div style={{ fontSize: '12px', color: '#666' }}>
                            {sentCount}/{recipientCount} sent ({pendingCount} pending)
                          </div>
                        </div>
                      ) : campaign.status === "completed" ? (
                        <span style={{ color: '#52c41a' }}>✅ Completed</span>
                      ) : campaign.status === "pending" ? (
                        recipientCount > 0 ? (
                          <span style={{ color: '#1890ff' }}>🚀 Pending</span>
                        ) : (
                          <span style={{ color: '#faad14' }}>⏳ Awaiting Recipients</span>
                        )
                      ) : campaign.status === "draft" ? (
                        <span style={{ color: '#faad14' }}>📝 Draft</span>
                      ) : (
                        campaign.status
                      )}
                    </span>
                  </div>

                  <div className="info-row">
                    <span className="label">Created:</span>
                    <span className="value">{formattedDate}</span>
                  </div>
                </div>

                <div className="card-actions">
                  {campaign.status === "running" && campaign.paused ? (
                    <span style={{ color: '#ff4d4f', fontStyle: 'italic', fontSize: '0.85rem' }}>
                      ⏸️ Paused - Will resume automatically
                    </span>
                  ) : campaign.status === "running" && !campaign.paused ? (
                    <span style={{ color: '#1890ff', fontStyle: 'italic', fontSize: '0.85rem' }}>
                      🤖 Auto-continuing daily
                    </span>
                  ) : campaign.status === "completed" ? (
                    <span style={{ color: '#52c41a', fontStyle: 'italic', fontSize: '0.85rem' }}>
                      ✅ Completed
                    </span>
                  ) : (
                    <Button
                      type="primary"
                      onClick={() => handleRunCampaign(campaign.id)}
                      disabled={
                        campaign.status !== "draft" || 
                        campaign.paymentStatus !== "paid" || 
                        recipientCount === 0
                      }
                      block
                    >
                      Run Campaign (Debug)
                    </Button>
                  )}
                  <div style={{ display: 'flex', gap: '0.5rem', marginTop: '0.75rem' }}>
                    <Button 
                      onClick={() => showCampaignDetails(campaign)}
                      block
                    >
                      View Details
                    </Button>
                    {(!campaign.paymentStatus || campaign.paymentStatus === "unpaid" || campaign.paymentStatus === "pending") && campaign.status !== "pending" && (
                      <Button
                        type="primary"
                        onClick={() => {
                          const amount = campaign.amount || (campaign.contactTier === "1000" ? 25 : 15);
                          navigate(`/payment?campaignId=${campaign.id}&amount=${amount}`);
                        }}
                        block
                      >
                        Pay Now
                      </Button>
                    )}
                    <Button
                      danger
                      onClick={() => handleDeleteCampaign(campaign.id)}
                      disabled={campaign.status === 'running'}
                      block
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* ✅ Phase 3B: Extracted Create Campaign Modal */}
        <CreateCampaignModal
          visible={isModalVisible}
          onCancel={() => {
            setIsModalVisible(false);
            setSelectedGmailForCreation(null);
            setUseSpintaxTemplate(false);
            setSpintaxVariations([]);
          }}
          onSubmit={handleCreateCampaign}
              form={form}
          isSubscribed={isSubscribed}
          gmailAccounts={gmailAccounts}
          onAddGmailAccount={handleAddGmailPopup}
          onSpintaxPreview={handleSpintaxConvert}
          useSpintaxTemplate={useSpintaxTemplate}
          spintaxVariations={spintaxVariations}
          useSpintaxV2={useSpintaxV2}
          onSpintaxV2Toggle={(checked) => setUseSpintaxV2(checked)}
          spintaxMetadata={spintaxMetadata}
          SHOW_SPINTAX_DEBUG_UI={SHOW_SPINTAX_DEBUG_UI}
          navigate={navigate}
        />

        {/* ✅ Phase 3B: Extracted Campaign Details Modal */}
        <CampaignDetailsModal
          visible={isDetailsModalVisible}
          onCancel={() => setIsDetailsModalVisible(false)}
          campaign={selectedCampaign}
        />

        {/* ✅ Phase 3B: Extracted Spintax Preview Modal */}
        <SpintaxPreviewModal
          visible={isSpintaxModalVisible}
          onCancel={() => setIsSpintaxModalVisible(false)}
          spintaxPreview={spintaxPreview}
          spintaxMetadata={spintaxMetadata}
          useSpintaxV2={useSpintaxV2}
          onUseTemplate={(variations) => {
            setSpintaxVariations(variations);
        setUseSpintaxTemplate(true);
          }}
          onSelectVariation={(variation) => {
        form.setFieldsValue({ emailBody: variation });
        message.success('Email content updated!');
          }}
          form={form}
          SHOW_SPINTAX_DEBUG_UI={SHOW_SPINTAX_DEBUG_UI}
        />

        {/* ✅ Phase 3B: Extracted Gmail Account Modal */}
        <GmailAccountModal
            visible={isGmailModalVisible}
            onOk={handleGmailAccountSelect}
            onCancel={() => {
              setIsGmailModalVisible(false);
              setSelectedGmailAccount(null);
              setSelectedCampaignId(null);
            }}
          gmailAccounts={gmailAccounts}
          selectedAccount={selectedGmailAccount}
          onSelectAccount={setSelectedGmailAccount}
        />

        
      </div>
    </div>
  );
};

export default EmailCampaigns;