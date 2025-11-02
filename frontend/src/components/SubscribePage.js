import React, { useState, useEffect } from 'react';
import { Card, Button, Row, Col, Typography, List, Modal, Form, Input, message } from 'antd';
import { CheckOutlined, ArrowLeftOutlined } from '@ant-design/icons';
import { useNavigate } from 'react-router-dom';
import { CardElement, useStripe, useElements } from "@stripe/react-stripe-js";
import { loadStripe } from "@stripe/stripe-js";
import { Elements } from "@stripe/react-stripe-js";
import { useLocation } from "react-router-dom";
import axios from "axios";
import './styles/SubscribePage.css';
import API_BASE_URL from "../config/api"; // Import API base URL

const { Title, Text } = Typography;

// Initialize Stripe with your publishable key
const stripePromise = loadStripe(process.env.REACT_APP_STRIPE_PUBLISHABLE_KEY);

const SubscribeForm = () => {
  const navigate = useNavigate();
  
  // Add body class for full-page white background
  useEffect(() => {
    document.body.classList.add("subscribe-page");
    return () => document.body.classList.remove("subscribe-page");
  }, []);
  
  const [isModalVisible, setIsModalVisible] = useState(false);
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const stripe = useStripe();
  const [selectedPlan, setSelectedPlan] = useState(null);
  const elements = useElements();
  const location = useLocation();
  const queryParams = new URLSearchParams(location.search);
  const selectedQueryPlan = queryParams.get("plan"); // e.g., 'unlimited_musician'


  const handleSubscribe = (plan) => {
    if (plan.value.startsWith('payg')) {
      navigate('/email-campaigns'); // Go to create campaign
    } else {
      setSelectedPlan(plan); // Set current plan for modal
      setIsModalVisible(true); // Show subscription modal
    }
  };

  const handleReturn = () => {
    navigate('/email-campaigns');
  };

  const handlePayment = async (values) => {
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

      // Get email from token
      const tokenPayload = JSON.parse(atob(token.split('.')[1]));
      const userEmail = tokenPayload.email;

      if (!userEmail) {
        throw new Error("User email not found in token");
      }

      const { data } = await axios.post(
        `${API_BASE_URL}/api/subscribe`,
        {
          name: values.name,
          email: userEmail,
          plan: selectedPlan?.value,
        },
        {
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json'
          }
        }
      );

      const { clientSecret } = data;
      if (!clientSecret) {
        throw new Error("Failed to create payment intent. Please try again.");
      }

      const { error, paymentIntent } = await stripe.confirmCardPayment(clientSecret, {
        payment_method: {
          card: elements.getElement(CardElement),
          billing_details: {
            name: values.name,
            email: userEmail,
          },
        },
      });

      if (error) {
        throw new Error(error.message);
      }

      if (paymentIntent.status === "succeeded") {
        // Update subscription status
        await axios.post(
          `${API_BASE_URL}/api/subscribe/confirm`,
          {
            email: userEmail,
            plan: selectedPlan?.value, // ✅ add this line
          },
          {
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': 'application/json'
            }
          }
        );
        

        message.success('Payment successful! Redirecting to Email Campaigns...');
        setIsModalVisible(false);
        form.resetFields();
        setTimeout(() => {
          navigate('/email-campaigns');
        }, 2000);
      }
    } catch (error) {
      console.error('Payment error:', error);
      message.error(error.message || 'Payment failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleCancel = () => {
    setIsModalVisible(false);
    form.resetFields();
  };


  const plans = [
    {
      title: 'Pay-As-You-Go (500 Contacts)',
      price: '£15',
      period: '/campaign',
      features: [
        '1 campaign per payment',
        'Up to 500 contacts',
        'Basic analytics',
        'Standard templates'
      ],
      value: 'payg_500',
      contactTier: '500',
      buttonText: 'Get Started',
    },
    {
      title: 'Pay-As-You-Go (1,000 Contacts)',
      price: '£25',
      period: '/campaign',
      features: [
        '1 campaign per payment',
        'Up to 1,000 contacts',
        'Basic analytics',
        'Standard templates'
      ],
      value: 'payg_1000',
      contactTier: '1000',
      buttonText: 'Get Started',
    },
    {
      title: 'Starter',
      price: '£99',
      period: '/month',
      features: [
        '5,000 contacts/month',
        'Email templates',
        'Basic analytics',
        'Email support'
      ],
      value: 'starter',
      subscriptionPlan: 'starter',
      buttonText: 'Subscribe Now',
    },
    {
      title: 'Growth',
      price: '£299',
      period: '/month',
      features: [
        '15,000 contacts/month',
        'Advanced templates',
        'Priority analytics',
        'Gmail account support',
        'Priority support'
      ],
      value: 'growth',
      subscriptionPlan: 'growth',
      buttonText: 'Subscribe Now',
      recommended: true,
    },
    {
      title: 'Scale',
      price: '£599',
      period: '/month',
      features: [
        '30,000 contacts/month',
        'Unlimited templates',
        'Advanced analytics',
        'Unlimited Gmail accounts',
        'White-label available',
        'Dedicated support'
      ],
      value: 'scale',
      subscriptionPlan: 'scale',
      buttonText: 'Subscribe Now',
    },
  ];
  const visiblePlans = selectedQueryPlan
  ? plans.filter(plan => plan.value === selectedQueryPlan)
  : plans;
  

  return (
    <div className="subscribe-container">
      <Button 
        className="return-button"
        type="primary"
        icon={<ArrowLeftOutlined />}
        onClick={handleReturn}
      >
        Back to Email Campaigns
      </Button>

      <div className="subscribe-header">
        <Title level={1}>Choose Your Plan</Title>
        <Text className="subtitle">
          Select the perfect plan for your email campaign needs
        </Text>
      </div>

      <Row gutter={[24, 24]} justify="center" className="pricing-row">
      {visiblePlans.map((plan) => (
          <Col xs={24} md={12} lg={8} key={plan.title}>
            <Card 
              className={`pricing-card ${plan.recommended ? 'recommended' : ''}`}
              title={
                <div className="card-header">
                  {plan.recommended && <div className="recommended-badge">RECOMMENDED</div>}
                  <Title level={2}>{plan.title}</Title>
                  <div className="price">
                    <span className="amount">{plan.price}</span>
                    <span className="period">{plan.period}</span>
                  </div>
                </div>
              }
            >
              <List
                className="features-list"
                dataSource={plan.features}
                renderItem={feature => (
                  <List.Item>
                    <CheckOutlined className="check-icon" /> {feature}
                  </List.Item>
                )}
              />
              <Button
                type="primary"
                size="large"
                block
                className={`subscribe-button ${plan.recommended ? 'recommended-button' : ''}`}
                onClick={() => handleSubscribe(plan)}
              >
                {plan.buttonText}
              </Button>
            </Card>
          </Col>
        ))}
      </Row>

      <Modal
        title="Payment Details"
        visible={isModalVisible}
        onCancel={handleCancel}
        footer={null}
        className="payment-modal"
      >
        <Form
          form={form}
          layout="vertical"
          onFinish={handlePayment}
        >
          <Form.Item
            label={<span style={{ color: '#000000' }}>Name</span>}
            name="name"
            rules={[{ required: true, message: 'Please enter your name' }]}
          >
            <Input placeholder="Enter your full name" />
          </Form.Item>

          <Form.Item label={<span style={{ color: '#000000' }}>Price</span>}>
            <Input value={selectedPlan?.price || "£299"} disabled className="price-input" />
          </Form.Item>

          <Form.Item label={<span style={{ color: '#000000' }}>Card Details</span>} required>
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
          </Form.Item>

          <Form.Item>
            <Button 
              type="primary" 
              htmlType="submit" 
              block 
              size="large"
              loading={loading}
              disabled={!stripe}
            >
              Pay Now
            </Button>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};

const SubscribePage = () => (
  <Elements stripe={stripePromise}>
    <SubscribeForm />
  </Elements>
);

export default SubscribePage;