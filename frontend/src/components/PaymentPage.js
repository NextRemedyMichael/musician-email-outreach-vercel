import React, { useState, useEffect } from "react";
import { CardElement, useStripe, useElements } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { Elements } from "@stripe/react-stripe-js";
import axios from "axios";
import { Form, Input, Button, message } from "antd";
import "./styles/paymentPage.css";
import { useSearchParams, useNavigate, useParams } from "react-router-dom";
import API_BASE_URL from "../config/api"; // Import API base URL

// ✅ Stripe Key Validation and Loading
const STRIPE_KEY = process.env.REACT_APP_STRIPE_PUBLISHABLE_KEY;

// Debug: Log and validate Stripe key
console.log('🔑 Stripe Key Status:', {
  configured: !!STRIPE_KEY,
  prefix: STRIPE_KEY ? STRIPE_KEY.substring(0, 10) + '...' : 'NOT SET',
  isTestKey: STRIPE_KEY?.startsWith('pk_test_'),
  isLiveKey: STRIPE_KEY?.startsWith('pk_live_'),
  environment: process.env.NODE_ENV || 'development'
});

// Warn if using live key in development
if (process.env.NODE_ENV === 'development' && STRIPE_KEY?.startsWith('pk_live_')) {
  console.warn('⚠️ WARNING: Using LIVE Stripe key in development! Use pk_test_ key instead.');
}

// Warn if using test key in production
if (process.env.NODE_ENV === 'production' && STRIPE_KEY?.startsWith('pk_test_')) {
  console.warn('⚠️ WARNING: Using TEST Stripe key in production! Use pk_live_ key for real payments.');
}

if (!STRIPE_KEY) {
  console.error('❌ REACT_APP_STRIPE_PUBLISHABLE_KEY is not set in environment variables');
}

// Initialize Stripe with validated key
const stripePromise = STRIPE_KEY 
  ? loadStripe(STRIPE_KEY)
  : Promise.reject(new Error('Stripe key not configured'));

// Debug: Check if Stripe promise is created
stripePromise.then(stripe => {
  console.log('✅ Stripe loaded successfully:', !!stripe);
  if (!stripe) {
    console.error('❌ Failed to load Stripe. Check your publishable key.');
  }
}).catch(error => {
  console.error('❌ Error loading Stripe:', error.message);
});

const PaymentForm = ({ campaignId, amount, onInitializingChange }) => {
  const stripe = useStripe();
  const elements = useElements();
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [lastError, setLastError] = useState(null);
  const [clientSecret, setClientSecret] = useState(null);
  const [paymentIntentId, setPaymentIntentId] = useState(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isInitializing, setIsInitializing] = useState(true);

  // Debug: Log Stripe and Elements status
  useEffect(() => {
    console.log('PaymentForm mounted - Stripe:', !!stripe, 'Elements:', !!elements);
  }, [stripe, elements]);

  // Auto-create payment intent on component mount
  useEffect(() => {
    const createInitialPaymentIntent = async () => {
      if (!campaignId || !stripe || !elements) {
        return;
      }

      const token = localStorage.getItem('token');
      if (!token) {
        console.log('❌ No token found, redirecting to login');
        navigate('/login');
        return;
      }

              try {
          setIsInitializing(true);
          if (onInitializingChange) {
            onInitializingChange(true);
          }
          console.log('🔄 Creating initial payment intent for campaign:', campaignId);

        // ✅ FIX: Send placeholder values and flag for initial intent creation
        // This matches AFC behavior where PaymentIntent is created without requiring user details
        const { data } = await axios.post(
          `${API_BASE_URL}/api/payment`,
          {
            name: 'Initial Setup', // ✅ Placeholder name
            email: 'setup@temp.com', // ✅ Placeholder email
            campaignId,
            isInitialIntent: true // ✅ Flag to skip strict validation
          },
          {
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json'
            }
          }
        );

        console.log('✅ Initial payment intent created:', {
          clientSecretExists: !!data.clientSecret,
          paymentIntentId: data.paymentIntentId,
          amount: data.amount,
          isExisting: data.isExisting
        });

        setClientSecret(data.clientSecret);
        setPaymentIntentId(data.paymentIntentId);
        setLastError(null);
        
      } catch (error) {
        console.error('❌ Failed to create initial payment intent:', error);
        
        // ✅ ADD DETAILED DEBUG INFO
        console.log('🔍 Stripe PaymentIntent debug:', {
          status: error.response?.status,
          statusText: error.response?.statusText,
          errorMessage: error.response?.data?.error || error.message,
          errorDetails: error.response?.data?.details,
          requestData: {
            campaignId,
            hasToken: !!token,
            apiUrl: `${API_BASE_URL}/api/payment`,
            isInitialIntent: true
          },
          fullError: error.response?.data
        });
        
        setLastError(error);
        // Don't show error message immediately - user might not have filled form yet
      } finally {
        setIsInitializing(false);
        if (onInitializingChange) {
          onInitializingChange(false);
        }
      }
    };

    createInitialPaymentIntent();
  }, [campaignId, stripe, elements, navigate]);

  useEffect(() => {
    const checkSubscription = async () => {
      const token = localStorage.getItem("token");
      if (!token) return;
  
      try {
        const res = await axios.get(`${API_BASE_URL}/api/subscribe/status`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        setIsSubscribed(res.data.isSubscribed || false);
      } catch (err) {
        console.error("Failed to check subscription status:", err);
      }
    };
  
    checkSubscription();
  }, []);

  // Function to refresh payment intent
  const refreshPaymentIntent = async (values) => {
    setIsRefreshing(true);
    try {
      const token = localStorage.getItem('token');
      if (!token) {
        throw new Error('Authentication required');
      }

      console.log('🔄 Refreshing payment intent...');
      const { data } = await axios.post(
        `${API_BASE_URL}/api/payment/refresh/${campaignId}`,
        {
          name: values.name,
          email: values.email,
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          }
        }
      );

      console.log('✅ Payment intent refreshed:', {
        clientSecretExists: !!data.clientSecret,
        paymentIntentId: data.paymentIntentId
      });

      setClientSecret(data.clientSecret);
      setPaymentIntentId(data.paymentIntentId);
      setLastError(null);
      
      return data.clientSecret;
    } catch (error) {
      console.error('❌ Failed to refresh payment intent:', error);
      throw error;
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleSubmit = async (values, isRetry = false) => {
    setLoading(true);
    try {
      if (!stripe || !elements) {
        throw new Error("Stripe is not properly loaded. Please try again.");
      }

      const token = localStorage.getItem('token');
      if (!token) {
        message.error('Please log in to make a payment');
        navigate('/login');
        return;
      }

      if (isRetry) {
        console.log(`🔄 Retrying payment (attempt ${retryCount + 1})`);
      } else {
        console.log('🔄 Creating payment intent for campaign:', campaignId);
      }

      let currentClientSecret = clientSecret;

      // Update payment intent with user details if we have a client secret
      if (currentClientSecret && (values.name || values.email)) {
        try {
          // Update the payment intent with billing details
          const { data } = await axios.post(
            `${API_BASE_URL}/api/payment`,
            {
              name: values.name,
              email: values.email,
              campaignId,
              updateExisting: true, // Flag to update existing payment intent
            },
            {
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json'
              }
            }
          );
          console.log('✅ Payment intent updated with user details');
        } catch (updateError) {
          console.log('⚠️ Could not update payment intent with user details:', updateError.message);
          // Continue with existing client secret
        }
      }

      // Create new payment intent only if we don't have one
      if (!currentClientSecret) {
        const { data } = await axios.post(
          `${API_BASE_URL}/api/payment`,
          {
            name: values.name,
            email: values.email,
            campaignId,
          },
          {
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json'
            }
          }
        );

        console.log('✅ Payment intent response:', {
          clientSecretExists: !!data.clientSecret,
          paymentIntentId: data.paymentIntentId,
          amount: data.amount,
          isExisting: data.isExisting
        });

        currentClientSecret = data.clientSecret;
        setClientSecret(currentClientSecret);
        setPaymentIntentId(data.paymentIntentId);
      }

      if (!currentClientSecret) {
        throw new Error("Failed to create payment intent. Please try again.");
      }

      console.log('🔄 Confirming card payment...');
      const cardElement = elements.getElement(CardElement);
      const { error, paymentIntent } = await stripe.confirmCardPayment(currentClientSecret, {
        payment_method: {
          card: cardElement,
          billing_details: {
            name: values.name,
            email: values.email,
          },
        },
      });

      if (error) {
        console.error('❌ Payment confirmation error:', error);
        setLastError(error);
        
        // Handle specific error types
        if (error.type === 'invalid_request_error' && 
            (error.message.includes('payment_intent') || 
             error.message.includes('expired') ||
             error.message.includes('invalid'))) {
          
          console.log('🔄 Payment intent expired, refreshing...');
          try {
            const newClientSecret = await refreshPaymentIntent(values);
            
            // Retry with fresh client secret
            const retryResult = await stripe.confirmCardPayment(newClientSecret, {
              payment_method: {
                card: cardElement,
                billing_details: {
                  name: values.name,
                  email: values.email,
                },
              },
            });

            if (retryResult.error) {
              throw new Error(retryResult.error.message);
            }

            if (retryResult.paymentIntent?.status === "succeeded") {
              console.log('✅ Payment confirmed after refresh:', {
                id: retryResult.paymentIntent.id,
                status: retryResult.paymentIntent.status
              });
              setRetryCount(0);
              setLastError(null);
              handlePaymentSuccess();
              return;
            }
          } catch (refreshError) {
            console.error('❌ Failed to refresh and retry payment:', refreshError);
            throw new Error("Payment session expired. Please refresh the page and try again.");
          }
        }
        
        throw new Error(error.message);
      }

      console.log('✅ Payment confirmed:', {
        id: paymentIntent.id,
        status: paymentIntent.status
      });

      if (paymentIntent?.status === "succeeded") {
        setRetryCount(0);
        setLastError(null);
        handlePaymentSuccess();
      }
    } catch (error) {
      console.error('❌ Payment error:', error);
      setLastError(error);
      
      // Provide more specific error messages
      let errorMessage = "Payment failed. Please try again.";
      if (error.message.includes('payment_intent') || error.message.includes('expired')) {
        errorMessage = "Payment session expired. Please refresh the page and try again.";
      } else if (error.message.includes('network') || error.message.includes('timeout')) {
        errorMessage = "Network error. Please check your connection and try again.";
      } else if (error.message.includes('card')) {
        errorMessage = "Card error. Please check your card details and try again.";
      }
      
      message.error(error.message || errorMessage);
    } finally {
      setLoading(false);
    }
  };

  const handleRetry = () => {
    setRetryCount(prev => prev + 1);
    const form = document.querySelector('form');
    if (form) {
      const formData = new FormData(form);
      const values = {
        name: formData.get('name'),
        email: formData.get('email')
      };
      handleSubmit(values, true);
    }
  };

  const handleRefreshSession = async () => {
    const form = document.querySelector('form');
    if (form) {
      const formData = new FormData(form);
      const values = {
        name: formData.get('name'),
        email: formData.get('email')
      };
      
      if (values.name && values.email) {
        try {
          await refreshPaymentIntent(values);
          message.success('Payment session refreshed. You can now try again.');
        } catch (error) {
          message.error('Failed to refresh session. Please reload the page.');
        }
      } else {
        message.error('Please fill in your name and email first.');
      }
    }
  };
  /**
   * ✅ CRITICAL FIX: Poll Firestore until campaign is marked as paid
   * This prevents the "Draft" delay by ensuring the campaign is fully updated before redirect
   * 
   * @param {string} campaignId - The campaign ID to check
   * @param {string} token - Auth token for API calls
   * @param {number} maxAttempts - Maximum number of polling attempts (default: 10)
   * @param {number} interval - Polling interval in ms (default: 500ms)
   * @returns {Promise<boolean>} - True if campaign is paid, false if timeout
   */
  const waitForCampaignPaidStatus = async (campaignId, token, maxAttempts = 10, interval = 500) => {
    console.log(`⏳ Polling campaign ${campaignId} for paid status (max ${maxAttempts} attempts)...`);
    
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const response = await axios.get(
          `${API_BASE_URL}/api/campaign-data/${campaignId}`,
          {
            headers: {
              Authorization: `Bearer ${token}`
            }
          }
        );
        
        const campaign = response.data;
        console.log(`🔍 Poll attempt ${attempt}/${maxAttempts}: paymentStatus="${campaign.paymentStatus}", status="${campaign.status}"`);
        
        // Check if campaign is marked as paid
        if (campaign.paymentStatus === 'paid') {
          console.log(`✅ Campaign ${campaignId} confirmed as paid after ${attempt} attempt(s)`);
          return true;
        }
        
        // Wait before next attempt
        if (attempt < maxAttempts) {
          await new Promise(resolve => setTimeout(resolve, interval));
        }
      } catch (error) {
        console.warn(`⚠️ Poll attempt ${attempt} failed:`, error.message);
        
        // Continue polling even on error (network issue might be temporary)
        if (attempt < maxAttempts) {
          await new Promise(resolve => setTimeout(resolve, interval));
        }
      }
    }
    
    console.warn(`⚠️ Campaign ${campaignId} not confirmed as paid after ${maxAttempts} attempts`);
    return false;
  };

  const handlePaymentSuccess = async () => {
    try {
      console.log(`💳 Payment succeeded for campaign ${campaignId}`);
      
      if (!campaignId) {
        console.error('❌ Campaign ID not found in props');
        message.error('Campaign ID not found');
        navigate('/email-campaigns');
        return;
      }
      
      const token = localStorage.getItem('token');
      
      console.log(`🔄 Confirming payment for campaign ${campaignId}...`);
      
      // 1. ✅ INSTANT UI UPDATE: Optimistically update cache immediately
      // This makes the UI feel instant (matches reference version behavior)
      if (window.updateCampaignInCache) {
        window.updateCampaignInCache(campaignId, (campaign) => ({
          ...campaign,
          paymentStatus: 'paid',
          status: 'pending',
        }));
        console.log('⚡ Optimistic cache update applied for instant UI');
      }
      
      // 2. Trigger backend API call (happens in background)
      await axios.post(
        `${API_BASE_URL}/api/payment/confirm/${campaignId}`,
        {},
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          }
        }
      );
      
      console.log(`✅ Campaign ${campaignId} payment confirmed successfully`);
      
      // 3. ✅ CRITICAL FIX: Wait for Firestore to confirm paid status before redirect
      // This prevents the 5-second "Draft" delay by ensuring campaign is fully updated
      message.info('Confirming payment status...', 0.5);
      const isPaid = await waitForCampaignPaidStatus(campaignId, token);
      
      if (!isPaid) {
        console.warn('⚠️ Campaign not confirmed as paid, but proceeding with redirect...');
        message.warning('Payment confirmed but status update delayed. Please refresh if needed.');
      }
      
      // 4. Trigger cache invalidation to fetch real data from backend
      if (window.triggerCampaignRefresh) {
        window.triggerCampaignRefresh('payment-success');
        console.log('🔄 Campaign refresh triggered after payment success');
      }
      
      message.success('Payment successful! Campaign status updated.');
      navigate('/email-campaigns');
  
    } catch (error) {
      console.error(`❌ Error updating payment status for campaign ${campaignId}:`, error);
      message.error('Payment successful but failed to update status. Please contact support.');
      
      // Still trigger refresh even on error (payment may have succeeded)
      if (window.triggerCampaignRefresh) {
        window.triggerCampaignRefresh('payment-error-fallback');
        console.log('🔄 Campaign refresh triggered after payment error fallback');
      }
      
      navigate('/email-campaigns');
    }
  };

  

  return (
    <div className="payment-form">
     
      
      {/* Debug Information */}
      {process.env.NODE_ENV === 'development' && (
        <div style={{ 
          background: '#f0f0f0', 
          padding: '10px', 
          marginBottom: '20px', 
          borderRadius: '4px',
          fontSize: '12px'
        }}>
          <strong>Debug Info:</strong><br/>
          Stripe Key: {process.env.REACT_APP_STRIPE_PUBLISHABLE_KEY ? 'Set' : 'NOT SET'}<br/>
          Stripe Loaded: {stripe ? 'Yes' : 'No'}<br/>
          Elements Loaded: {elements ? 'Yes' : 'No'}<br/>
          <Button 
            size="small" 
            type="link" 
            style={{ padding: 0, fontSize: '12px' }}
            onClick={async () => {
              try {
                const token = localStorage.getItem('token');
                const response = await axios.get(`${API_BASE_URL}/api/payment/debug/stripe-config`, {
                  headers: { Authorization: `Bearer ${token}` }
                });
                console.log('Stripe Debug Info:', response.data);
                message.info('Check console for Stripe debug info');
              } catch (error) {
                console.error('Debug check failed:', error);
                message.error('Debug check failed');
              }
            }}
          >
            Check Stripe Config
          </Button>
        </div>
      )}
      
      <Form onFinish={handleSubmit} layout="vertical">
          <Form.Item
            name="name"
            label="Name"
            rules={[{ required: true, message: "Please enter your name" }]}
          >
            <Input 
              placeholder="Enter your name" 
              disabled={isSubscribed}
            />
          </Form.Item>

          <Form.Item
            name="email"
            label="Email"
            rules={[
              { required: true, message: "Please enter your email" },
              { type: "email", message: "Please enter a valid email" },
            ]}
          >
            <Input 
              placeholder="Enter your email" 
              disabled={isSubscribed}
            />
          </Form.Item>

          <Form.Item label="Amount">
            <Input 
              value={`£${amount}`} 
              disabled 
            />
          </Form.Item>
          <Form.Item label="Card Details">
            <div className={`card-wrapper ${isSubscribed ? "card-disabled" : ""}`}>
              {!stripe || !elements ? (
                <div style={{ 
                  padding: '12px', 
                  border: '1px solid #d9d9d9', 
                  borderRadius: '4px',
                  color: '#999',
                  fontStyle: 'italic'
                }}>
                  Loading Stripe...
                </div>
              ) : (
                <CardElement
                  options={{
                    style: {
                      base: {
                        fontSize: '16px',
                        color: '#424770',
                        '::placeholder': {
                          color: '#aab7c4',
                        },
                      },
                      invalid: {
                        color: '#9e2146',
                      },
                    },
                  }}
                />
              )}
            </div>
          </Form.Item>


          <Button
            type="primary"
            htmlType="submit"
            loading={loading || isRefreshing || isInitializing}
            disabled={!stripe || isSubscribed || isInitializing}
            block
          >
            {isInitializing ? 'Preparing Payment...' : isRefreshing ? 'Refreshing Session...' : 'Pay Now'}
          </Button>

          {lastError && !isRefreshing && (
            <div style={{ marginTop: 16 }}>
              {retryCount > 0 && retryCount < 3 && (
                <Button
                  type="default"
                  onClick={handleRetry}
                  loading={loading}
                  block
                  style={{ backgroundColor: '#fff2e8', borderColor: '#ffb84d', marginBottom: 8 }}
                >
                  Retry Payment (Attempt {retryCount + 1})
                </Button>
              )}
            </div>
          )}

          {retryCount >= 3 && !isRefreshing && (
            <div style={{ 
              marginTop: 16, 
              padding: '12px', 
              backgroundColor: '#fff1f0', 
              border: '1px solid #ffccc7',
              borderRadius: '4px',
              textAlign: 'center'
            }}>
              <p style={{ margin: 0, color: '#cf1322' }}>
                Multiple payment attempts failed. Please reload the page and try again.
              </p>
              <div style={{ marginTop: 8 }}>
                <Button 
                  type="link" 
                  onClick={() => window.location.reload()}
                  style={{ padding: 0 }}
                >
                  Reload Page
                </Button>
              </div>
            </div>
          )}

          {isSubscribed && (
            <Button
              type="primary"
              block
              style={{ marginTop: 16, backgroundColor: "#52c41a", borderColor: "#52c41a" }}
              onClick={async () => {
                const token = localStorage.getItem('token');
                if (!token || !campaignId) return message.error("Missing token or campaign ID");

                try {
                  console.log(`💳 Subscribed user confirming campaign ${campaignId}`);
                  
                  // Trigger backend scraping directly
                  await axios.post(
                    `${API_BASE_URL}/api/payment/confirm/${campaignId}`,
                    {},
                    {
                      headers: {
                        Authorization: `Bearer ${token}`,
                        'Content-Type': 'application/json'
                      }
                    }
                  );
                  
                  console.log(`✅ Campaign ${campaignId} confirmed for subscribed user`);
                  
                  // ✅ FIX: Trigger cache refresh for subscribed users too
                  if (window.triggerCampaignRefresh) {
                    window.triggerCampaignRefresh('subscription-campaign-created');
                    console.log('🔄 Campaign refresh triggered after subscription campaign creation');
                  }
                  
                  message.success('Campaign created! Scraping has started in the background.');
                  navigate('/email-campaigns');
                } catch (error) {
                  console.error(`❌ Error confirming campaign ${campaignId}:`, error);
                  message.error('Failed to create campaign. Please try again.');
                }
              }}
            >
              Create Campaign (Subscribed)
            </Button>
          )}
        </Form>

    </div>
  );
};

const PaymentPage = () => {
  const [searchParams] = useSearchParams();
  const { campaignId: pathCampaignId } = useParams();
  const campaignId = pathCampaignId || searchParams.get("campaignId");
  const [amount, setAmount] = useState(null);
  const [campaign, setCampaign] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [isInitializing, setIsInitializing] = useState(true);

  useEffect(() => {
    const fetchCampaignDetails = async () => {
      const token = localStorage.getItem('token');
      if (!campaignId || !token) {
        setError("Missing campaign ID or authentication");
        setLoading(false);
        return;
      }

      try {
        console.log('🔍 Fetching campaign details for:', campaignId);
        // ✅ Phase 3: Use unified endpoint (replaced /api/email-campaigns)
        const response = await axios.get(`${API_BASE_URL}/api/campaign-data/${campaignId}`, {
          headers: {
            Authorization: `Bearer ${token}`
          }
        });

        const campaignData = response.data;
        console.log('✅ Campaign data loaded:', {
          id: campaignId,
          contactTier: campaignData.contactTier,
          amount: campaignData.amount,
          paymentStatus: campaignData.paymentStatus
        });

        setCampaign(campaignData);
        
        // Calculate amount based on contact tier if not already set
        const calculatedAmount = campaignData.amount || (campaignData.contactTier === "1000" ? 25 : 15);
        setAmount(calculatedAmount);
        
      } catch (err) {
        console.error("❌ Failed to fetch campaign details:", err);
        setError("Failed to load campaign details. Please try again.");
      } finally {
        setLoading(false);
      }
    };

    fetchCampaignDetails();
  }, [campaignId]);

  if (loading) {
    return <div className="payment-error">Loading payment information...</div>;
  }

  if (error) {
    return (
      <div className="payment-error">
        <h2>Error</h2>
        <p>{error}</p>
        <Button onClick={() => window.location.reload()}>Retry</Button>
      </div>
    );
  }

  if (!campaignId || amount === null || !campaign) {
    return (
      <div className="payment-error">
        <h2>Invalid Payment Request</h2>
        <p>Campaign information is missing or invalid.</p>
      </div>
    );
  }

  return (
    <Elements stripe={stripePromise}>
      <div className="payment-page-container">
        <h1>Make A Payment</h1>
        
        <PaymentForm 
          campaignId={campaignId} 
          amount={amount} 
          onInitializingChange={setIsInitializing}
        />
      </div>
    </Elements>
  );
};

export default PaymentPage;
