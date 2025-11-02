/**
 * GmailAccountModal Component
 * 
 * Extracted from EmailCampaigns.js as part of Phase 3B frontend refactor
 * Gmail account selection modal for running campaigns
 */

import React from 'react';
import { Modal, Select } from 'antd';

const GmailAccountModal = ({
  visible,
  onOk,
  onCancel,
  gmailAccounts,
  selectedAccount,
  onSelectAccount
}) => {
  
  return (
    <Modal
      title="Select Gmail Account"
      visible={visible}
      onOk={onOk}
      onCancel={onCancel}
      okText="Run Campaign"
      cancelText="Cancel"
    >
      <div className="gmail-account-selection">
        <p>Select the Gmail account to use for sending this campaign:</p>
        
        {/* Ensure dropdown is only shown when accounts exist */}
        {gmailAccounts.length > 0 ? (
          <Select
            style={{ width: "100%" }}
            placeholder="Select Gmail Account"
            value={selectedAccount}
            onChange={onSelectAccount}
            showSearch
            filterOption={(input, option) =>
              (option?.label ?? '').toLowerCase().includes(input.toLowerCase())
            }
            options={gmailAccounts.map((account) => ({
              value: account.email,
              label: `${account.email} (${account.remainingQuota || 0}/40)`
            }))}
          />
        ) : (
          <p style={{ color: "red" }}>⚠ No Gmail accounts available. Please add an account first.</p>
        )}
      </div>
    </Modal>
  );
};

export default GmailAccountModal;

