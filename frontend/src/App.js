import React from "react";
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import { QueryClientProvider } from '@tanstack/react-query';
import { ReactQueryDevtools } from '@tanstack/react-query-devtools';
import { queryClient } from './config/queryClient';
import LandingPage from "./components/LandingPage";
import Dashboard from "./components/Dashboard";
import EmailCampaigns from "./components/EmailCampaigns";
import Analytics from "./components/Analytics";
import Profile from "./components/Profile";
import Settings from "./components/Settings";
import Help from "./components/Help";
import PaymentPage from "./components/PaymentPage";
import AuthCallback from "./components/AuthCallback";
import ManageAccounts from "./components/ManageAccounts";
import SubscribePage from './components/SubscribePage';
import PrivacyPolicy from "./components/PrivacyPolicy"; 
import TermsOfService from "./components/TermsOfService";
import Close from './components/Close';

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <Router>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/auth-callback" element={<AuthCallback />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/email-campaigns" element={<EmailCampaigns />} />
          <Route path="/analytics" element={<Analytics />} />
          <Route path="/profile" element={<Profile />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/help" element={<Help />} />
          <Route path="/payment" element={<PaymentPage />} />
          <Route path="/payment/:campaignId" element={<PaymentPage />} />
          <Route path="/manage-accounts" element={<ManageAccounts />} />
          <Route path="/subscribe" element={<SubscribePage />} />
          <Route path="/privacy-policy" element={<PrivacyPolicy />} />
          <Route path="/terms-of-service" element={<TermsOfService />} />
          <Route path="/close" element={<Close />} />
        </Routes>
      </Router>
      {/* React Query DevTools - only in development */}
      {process.env.NODE_ENV === 'development' && <ReactQueryDevtools initialIsOpen={false} />}
    </QueryClientProvider>
  );
}

export default App;
