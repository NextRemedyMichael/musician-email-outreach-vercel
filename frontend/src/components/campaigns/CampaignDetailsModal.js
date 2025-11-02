/**
 * CampaignDetailsModal Component
 * 
 * Extracted from EmailCampaigns.js as part of Phase 3B frontend refactor
 * Displays full campaign details in the same layout as Create Campaign form (mirrors AFC)
 * All fields are read-only and pre-filled with campaign data
 */

import React from 'react';
import { Modal, Input, Select, Button } from 'antd';
import countryList from "react-select-country-list";

const { TextArea } = Input;

// Country options for code-to-name mapping
const allCountries = countryList().getData();
const countryOptions = [
  { name: "Global", code: "" },
  ...allCountries.map((country) => ({
    name: country.label,
    code: country.value.toLowerCase()
  }))
];

const CampaignDetailsModal = ({
  visible,
  onCancel,
  campaign
}) => {
  
  if (!campaign) {
    return null;
  }

  // Format recipients for display
  const formatRecipients = () => {
    if (Array.isArray(campaign.recipients) && campaign.recipients.length > 0) {
      return campaign.recipients.join(", ");
    }
    return "Waiting for recipients...";
  };

  // Format country code to display name
  const formatCountry = (countryCode) => {
    if (!countryCode || countryCode === "") return "Global";
    const country = countryOptions.find(c => c.code === countryCode.toLowerCase());
    return country ? country.name : countryCode.toUpperCase();
  };

  return (
    <Modal
      title="View Campaign Details"
      visible={visible}
      onCancel={onCancel}
      footer={null}
      width={600}
      destroyOnClose={true}
    >
      <form>
        {/* ✅ Field Order matches AFC - 1. Contact Tier */}
        <div className="form-group">
          <label>
            <span className="field-label"><span style={{ color: "red" }}>*</span> Contact Tier</span>
            <Select
              value={campaign.contactTier || "500"}
              style={{ width: '100%' }}
              disabled={true}
              placeholder="Select contact tier"
            >
              <Select.Option value="500">Up to 500 Contacts (£15)</Select.Option>
              <Select.Option value="1000">Up to 1,000 Contacts (£25)</Select.Option>
            </Select>
          </label>
        </div>

        {/* ✅ Field Order matches AFC - 2. Subscription Plan */}
        <div className="form-group">
          <label>
            <span className="field-label">Subscription Plan (Optional)</span>
            <Select
              value={campaign.subscriptionPlan || undefined}
              style={{ width: '100%' }}
              disabled={true}
              placeholder="No subscription plan selected"
            >
              <Select.Option value="starter">Starter Plan - £99/month (up to 5,000 contacts)</Select.Option>
              <Select.Option value="growth">Growth Plan - £299/month (up to 15,000 contacts)</Select.Option>
              <Select.Option value="scale">Scale Plan - £599/month (up to 30,000 contacts)</Select.Option>
            </Select>
          </label>
        </div>

        {/* ✅ Field Order matches AFC - 3. Search Term */}
        <div className="form-group">
          <label>
            <span className="field-label"><span style={{ color: "red" }}>*</span> Search Term</span>
            <Input
              value={campaign.searchTerm || campaign.hashtag || ""}
              placeholder="Search term"
              disabled={true}
            />
          </label>
        </div>

        {/* ✅ Field Order matches AFC - 4. Gmail Account */}
        <div className="form-group">
          <label>
            <span className="field-label"><span style={{ color: "red" }}>*</span> Gmail Account</span>
            <Input
              value={campaign.gmailAccount || "Not selected"}
              placeholder="Gmail account"
              disabled={true}
            />
          </label>
        </div>

        {/* ✅ Field Order matches AFC - 5. Target Country */}
        <div className="form-group">
          <label>
            <span className="field-label">Target Country (optional)</span>
            <Input
              value={formatCountry(campaign.targetCountry)}
              placeholder="Target country"
              disabled={true}
            />
          </label>
        </div>

        {/* ✅ Field Order matches AFC - 6. Email Subject */}
        <div className="form-group">
          <label>
            <span className="field-label"><span style={{ color: "red" }}>*</span> Email Subject</span>
            <Input
              value={campaign.emailSubject || campaign.name || "Untitled Campaign"}
              placeholder="Email subject"
              disabled={true}
            />
          </label>
        </div>

        {/* ✅ Field Order matches AFC - 7. Recipients */}
        <div className="form-group">
          <label>
            <span className="field-label">Recipients</span>
            <TextArea
              rows={4}
              value={formatRecipients()}
              disabled={true}
            />
          </label>
        </div>

        {/* ✅ Field Order matches AFC - 8. Email Content */}
        <div className="form-group">
          <label>
            <span className="field-label"><span style={{ color: "red" }}>*</span> Email Content</span>
            <TextArea
              rows={6}
              value={campaign.emailBody || campaign.emailContent || ""}
              disabled={true}
            />
          </label>
        </div>

        {/* Display contentVariations if they exist */}
        {campaign.contentVariations && Array.isArray(campaign.contentVariations) && campaign.contentVariations.length > 1 && (
          <div className="form-group">
            <label>
              <span className="field-label">Content Variations ({campaign.contentVariations.length})</span>
              <div style={{ maxHeight: '300px', overflowY: 'auto', marginTop: '8px' }}>
                {campaign.contentVariations.map((variation, index) => (
                  <div key={index} style={{ 
                    marginBottom: '12px', 
                    padding: '8px', 
                    border: '1px solid #e8e8e8', 
                    borderRadius: '4px',
                    backgroundColor: '#f9f9f9'
                  }}>
                    <strong>Variation {index + 1}:</strong>
                    <div style={{ marginTop: '4px', whiteSpace: 'pre-wrap' }}>
                      {variation}
                    </div>
                  </div>
                ))}
              </div>
            </label>
          </div>
        )}

        {/* ✅ AFC-style Close button */}
        <div style={{ marginTop: 16, textAlign: 'right' }}>
          <Button onClick={onCancel}>
            Close
          </Button>
        </div>
      </form>
    </Modal>
  );
};

export default CampaignDetailsModal;
