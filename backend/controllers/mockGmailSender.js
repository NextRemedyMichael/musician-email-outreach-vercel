/**
 * Mock Gmail Sender for Testing
 * 
 * This module provides a mock implementation of Gmail sending
 * that simulates successful sends without actually calling Gmail API.
 * Used for testing quota management logic without API credentials.
 */

const db = require('../db/connect');
const { incrementQuotaCounter } = require('../utils/quotaCounter');

/**
 * Mock send email for testing
 * Simulates successful email send without calling Gmail API
 */
async function mockSendEmail(campaignId, campaignData, recipientData, emailSubject, emailBody) {
  // Handle both string and object formats for recipientData
  const recipientEmail = typeof recipientData === 'string' ? recipientData : recipientData.email;
  
  console.log(`🧪 [MOCK] Simulating email send for campaign ${campaignId}`);
  console.log(`🧪 [MOCK]   To: ${recipientEmail}`);
  console.log(`🧪 [MOCK]   Subject: ${emailSubject}`);
  
  // Simulate API delay
  await new Promise(resolve => setTimeout(resolve, 100));
  
  const campaignRef = db.collection('campaigns').doc(campaignId);
  const sentAt = new Date();
  
  // Log to sendLog
  await campaignRef.collection('sendLog').add({
    recipientEmail: recipientEmail,
    sentAt: sentAt,
    status: 'sent',
    gmailAccount: campaignData.gmailAccount,
    subject: emailSubject,
    messageId: `mock-${Date.now()}`,
    testMode: true
  });
  
  // Increment quota counter
  await incrementQuotaCounter(campaignData.gmailAccount, {
    campaignId: campaignId,
    recipientEmail: recipientEmail
  });
  
  console.log(`✅ [MOCK] Email "sent" successfully to ${recipientEmail}`);
  
  return { success: true, messageId: `mock-${Date.now()}` };
}

module.exports = {
  mockSendEmail
};

