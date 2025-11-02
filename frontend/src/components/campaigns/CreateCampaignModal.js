/**
 * CreateCampaignModal Component
 * 
 * Extracted from EmailCampaigns.js as part of Phase 3B frontend refactor
 * Handles campaign creation form with Gmail, search term, and content fields
 */

import React, { useState, useMemo, useEffect } from 'react';
import { Modal, Form, Input, Button, Select, Space, message } from 'antd';
import countryList from "react-select-country-list";

const { TextArea } = Input;

const SHOW_SPINTAX_DEBUG_UI = false; // Match parent component setting

// Country options for dropdown
const allCountries = countryList().getData();
const countryOptions = [
  { name: "Global", code: "" },
  ...allCountries.map((country) => ({
    name: country.label,
    code: country.value.toLowerCase() // Ensure lowercase ISO codes
  }))
];

const CreateCampaignModal = ({
  visible,
  onCancel,
  onSubmit,
  form,
  isSubscribed,
  gmailAccounts,
  onAddGmailAccount,
  onSpintaxPreview,
  useSpintaxTemplate,
  spintaxVariations,
  useSpintaxV2,
  onSpintaxV2Toggle,
  navigate
}) => {
  
  // ✅ CRITICAL FIX: Track selected Gmail account separately to ensure it's respected in submission
  const [selectedGmailAccount, setSelectedGmailAccount] = useState(null);
  
  // ✅ Sync initial auto-selected Gmail from form to state (when modal opens)
  useEffect(() => {
    if (visible) {
      const formGmail = form.getFieldValue('gmailAccount');
      if (formGmail && !selectedGmailAccount) {
        setSelectedGmailAccount(formGmail);
        console.log('📧 Synced auto-selected Gmail to state:', formGmail);
      }
    }
  }, [visible, form, selectedGmailAccount]);
  
  // ✅ Sync selected Gmail with form field (only when it changes, not on every render)
  useEffect(() => {
    if (selectedGmailAccount) {
      form.setFieldsValue({ gmailAccount: selectedGmailAccount });
    }
  }, [selectedGmailAccount, form]);
  
  // ✅ FIX: Memoize Gmail account options to prevent recalculation on every render
  const gmailAccountOptions = useMemo(() => {
    const options = [];
    
    // Add default Firebase user email as first option
    try {
      const token = localStorage.getItem('token');
      if (token) {
        const decoded = JSON.parse(atob(token.split('.')[1]));
        options.push({
          value: decoded.email,
          label: `${decoded.email} (Default)`
        });
      }
    } catch (error) {
      console.warn('Could not decode token for default email:', error);
    }
    
    // Add all Gmail accounts from userTokens.accounts
    gmailAccounts.forEach(account => {
      options.push({
        value: account.email,
        label: `${account.email} (${account.remainingQuota || 0}/40)`
      });
    });
    
    return options;
  }, [gmailAccounts]); // Only recalculate when gmailAccounts changes

  // ✅ Memoize country options for Target Country dropdown
  const countrySelectOptions = useMemo(() => {
    return countryOptions.map((country) => ({
      value: country.code,
      label: country.name
    }));
  }, []);
  
  const handleCancel = () => {
    form.resetFields();
    setSelectedGmailAccount(null); // ✅ Reset Gmail selection state on cancel
    onCancel();
  };

  return (
    <Modal
      title="Create New Campaign"
      visible={visible}
      onCancel={handleCancel}
      footer={null}
    >
      <Form
        form={form}
        onFinish={onSubmit}
        layout="vertical"
        initialValues={{
          emailBody: '',
          recipients: '',
          contactTier: '500'
        }}
      >
        <Form.Item
          name="contactTier"
          label={<span style={{ color: '#000000' }}>Pay As You Go</span>}
          rules={[{ required: true, message: "Please select a contact tier" }]}
        >
          <Select
            disabled={isSubscribed}
            placeholder={
              isSubscribed
                ? "Unlimited plan active (tier selection disabled)"
                : "Choose a contact tier"
            }
          >
            <Select.Option value="500">Up to 500 Contacts (£15)</Select.Option>
            <Select.Option value="1000">Up to 1,000 Contacts (£25)</Select.Option>
          </Select>
        </Form.Item>

        {/* Subscription Plan */}
        <Form.Item
          name="subscriptionPlan"
          label={<span style={{ color: '#000000' }}>Subscription Plan (Optional)</span>}
          tooltip="Subscribe for higher limits and lower cost per venue"
        >
          <Select
            allowClear
            disabled={isSubscribed}
            placeholder={
              isSubscribed
                ? "Already Subscribed"
                : "(Optional) You can leave this empty"
            }
            onChange={(value) => {
              if (value === 'starter' || value === 'growth' || value === 'scale') {
                message.info("Redirecting to subscription page...");
                navigate(`/subscribe?plan=${value}`);
              }
            }}                    
          >
            <Select.Option value="starter">Starter Plan – £99 – Up to 500 Contacts</Select.Option>
            <Select.Option value="growth">Growth Plan – £299 – Up to 2,000 Contacts</Select.Option>
            <Select.Option value="scale">Scale Plan – £599 – Up to 5,000 Contacts</Select.Option>
          </Select>
        </Form.Item>

        {/* Removed visible price section — amount still calculated via backend tierMap */}

        {/* Search Term */}
        <Form.Item
          name="searchTerm"
          label={<span style={{ color: '#000000' }}>Search Term</span>}
          rules={[{ required: true, message: "Enter a search term!" }]}
        >
          <Input placeholder="London Jazz Bars" />
        </Form.Item>

        {/* Gmail Account Selection */}
        <Form.Item
          name="gmailAccount"
          label={<span style={{ color: '#000000' }}>Gmail Account</span>}
          rules={[{ required: true, message: "Please select a Gmail account!" }]}
        >
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            <Select
              style={{ flex: 1 }}
              placeholder="Select Gmail Account"
              value={selectedGmailAccount}
              onChange={(value) => {
                console.log('📧 Gmail account selected:', value);
                setSelectedGmailAccount(value);
              }}
              showSearch
              filterOption={(input, option) =>
                (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
              }
              options={gmailAccountOptions}
              virtual={false}
              listHeight={250}
            />
            <Button 
              type="default" 
              onClick={onAddGmailAccount}
              icon={<span>+</span>}
            >
              Add Account
            </Button>
          </div>
        </Form.Item>

        {/* Target Country (Optional) */}
        <Form.Item
          name="targetCountry"
          label={<span style={{ color: '#000000' }}>Target Country (Optional)</span>}
          tooltip="Select a country to target specific regions (adds £5 to campaign cost)"
        >
          <Select
            placeholder="Global (All Countries)"
            allowClear
            showSearch
            filterOption={(input, option) =>
              (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
            }
            options={countrySelectOptions}
            virtual={false}
            listHeight={300}
          />
        </Form.Item>

        {/* Spintax v2 Beta Toggle - HIDDEN (functionality remains active) */}
        {SHOW_SPINTAX_DEBUG_UI && (
          <Form.Item>
            <div style={{ 
              display: 'flex', 
              alignItems: 'center', 
              gap: '12px',
              padding: '12px',
              background: useSpintaxV2 ? '#e6f7ff' : '#f5f5f5',
              borderRadius: '4px',
              border: useSpintaxV2 ? '1px solid #91d5ff' : '1px solid #d9d9d9'
            }}>
              <input
                type="checkbox"
                id="spintax-v2-toggle"
                checked={useSpintaxV2}
                onChange={(e) => {
                  onSpintaxV2Toggle(e.target.checked);
                  message.info(e.target.checked ? 
                    '🌀 Spintax v2 (Beta) enabled - enhanced validation & metadata' : 
                    '🌀 Spintax v1 (Legacy) enabled'
                  );
                }}
                style={{ cursor: 'pointer' }}
              />
              <label 
                htmlFor="spintax-v2-toggle" 
                style={{ 
                  cursor: 'pointer', 
                  fontWeight: useSpintaxV2 ? 'bold' : 'normal',
                  color: useSpintaxV2 ? '#1890ff' : '#000000'
                }}
              >
                {useSpintaxV2 ? '🌀 Spintax v2 - Single Source of Truth (ACTIVE)' : '📝 Spintax v1 (Legacy - Deprecated)'}
              </label>
              {useSpintaxV2 && (
                <span style={{ fontSize: '12px', color: '#52c41a', fontWeight: 'bold' }}>
                  ✅ Fully Resolved • No Nested Syntax • Production Ready
                </span>
              )}
            </div>
          </Form.Item>
        )}

        {/* Email Subject */}
        <Form.Item
          name="emailSubject"
          label={<span style={{ color: '#000000' }}>Email Subject</span>}
          rules={[{ required: true, message: "Please input email subject!" }]}
        >
          <Input placeholder="Enter email subject" />
        </Form.Item>

        {/* ✅ Email Content - moved BEFORE Recipients to match AFC order */}
        <Form.Item
          name="emailBody"
          label={
            <span style={{ color: '#000000' }}>
              Email Content
              {useSpintaxTemplate && (
                <span style={{ color: '#52c41a', marginLeft: '8px', fontSize: '12px' }}>
                  ✅ Spintax Template Active ({spintaxVariations.length} variations)
                </span>
              )}
            </span>
          }
          rules={[
            {
              required: true,
              validator: (_, value) => {
                if (!value || value.trim() === '') {
                  return Promise.reject('Please input email content!');
                }
                return Promise.resolve();
              }
            }
          ]}
        >
          <TextArea
            rows={4}
            placeholder="Enter email content"
          />
        </Form.Item>

        {/* ✅ Recipients - moved AFTER Email Content to match AFC order, same size (rows={4}) */}
        <Form.Item
          name="recipients"
          label={<span style={{ color: '#000000' }}>Recipients</span>}
        >
          <TextArea
            rows={4}
            placeholder="The contacts will appear here after payment..."
            disabled
          />
        </Form.Item>

        {/* Action Buttons */}
        <Space>
          <Button onClick={onSpintaxPreview} type="default">
            Preview with Spintax
          </Button>
          <Button
            type="primary"
            htmlType="submit"
            onClick={() => {
              const content = form.getFieldValue('emailBody');
              if (!content || content.trim() === '') {
                message.error('Please input email content');
              }
            }}
          >
            Create Campaign
          </Button>
        </Space>
      </Form>
    </Modal>
  );
};

export default CreateCampaignModal;

