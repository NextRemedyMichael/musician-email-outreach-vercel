import React, { useState } from "react";
import { Link} from "react-router-dom";

import "./styles/PrivacyPolicy.css";
import logo from "./images/logo.png";
import API_BASE_URL from "../config/api";

const PrivacyPolicy = () => {
  const [modalType, setModalType] = useState(null); // 'login' or 'signup'

  // Open & Close Modals
  const openModal = (type) => {
    setModalType(type);
  };
  const closeModal = () => {
    setModalType(null);
  };

  // Google OAuth
  const handleGoogleLogin = () => {
    window.location.href = `${API_BASE_URL}/api/auth/google`;
  };

  return (
    <div className="privacy-container">
      {/* ✅ Updated Header (Login & Signup) */}
      <header className="privacy-header">
        <img src={logo} alt="Musician Outreach Logo" className="logo" />
        <nav className="privacy-nav">
          <span className="nav-link" onClick={() => openModal("login")}>Login/Sign Up</span>
          <a className="nav-link" href="https://app.venues.nextremedy.net/privacy-policy">Privacy Policy</a>
          <a className="nav-link" href="https://app.venues.nextremedy.net/terms-of-service">Terms of Service</a>
        </nav>
      </header>

      {/* ✅ Main Content */}
      <main className="privacy-content">
  <h1>Privacy Policy</h1>
  <h2>Effective Date: February 9, 2025</h2>
  <p>
    Welcome to the <strong>Musician Email Outreach</strong> app. Your privacy is important to us.
    This Privacy Policy explains how we collect, use, and protect your information when you use our services.
  </p>

  <h2>1. Information We Collect</h2>
  
  <h3>1.1. Personal Information</h3>
  <ul>
    <li>Name, email address, and contact details (provided during registration).</li>
    <li>Profile information, including your band/artist name, social media links, and music-related details.</li>
  </ul>

  <h3>1.2. Google User Data</h3>
  <ul>
    <li>If you sign in with Google, we access your email address and use Gmail API to send emails on your behalf.</li>
    <li>We do not store your Google login credentials.</li>
    <li>We only request the minimum necessary permissions for sending emails.</li>
  </ul>

  <h3>1.3. Usage Data</h3>
  <ul>
    <li>Information about how you use the app, including interaction with features, frequency of use, and error reports.</li>
    <li>Device information such as browser type, IP address, and operating system.</li>
  </ul>

  <h2>2. How We Use Your Information</h2>
  <ul>
    <li><strong>Facilitate Email Outreach:</strong> Automate and personalize emails to venues and contacts.</li>
    <li><strong>Email Performance Tracking:</strong> Provide analytics on email performance (e.g., open rates, responses).</li>
    <li><strong>Security & Fraud Prevention:</strong> Ensure the security of your account and prevent unauthorized access.</li>
    <li><strong>App Improvements:</strong> Analyze usage data to enhance app performance.</li>
  </ul>

  <h2>3. Data Sharing & Disclosure</h2>
  <p>We <strong>do not</strong> sell, rent, or trade your personal data with third parties. However, we may share data with:</p>
  <ul>
    <li><strong>Google APIs:</strong> To enable email sending via Gmail.</li>
    <li><strong>Third-party Service Providers:</strong> Only for hosting and essential services, such as Firebase for authentication.</li>
  </ul>
  <p>We only share user data when required to provide essential app functionalities or comply with legal obligations.</p>

  <h2>4. Data Protection Measures</h2>
  <ul>
    <li><strong>Encryption:</strong> All sensitive data is encrypted both in transit and at rest.</li>
    <li><strong>OAuth 2.0 Authentication:</strong> Secure sign-in with Google to avoid storing passwords.</li>
    <li><strong>Access Controls:</strong> Only authorized users can access their own data.</li>
  </ul>

  <h2>5. Data Retention & Deletion</h2>
  <ul>
    <li><strong>Data Storage:</strong> We retain user data only as long as necessary to provide services.</li>
    <li><strong>Google User Data:</strong> If you revoke Google permissions, we immediately stop accessing your Gmail.</li>
    <li><strong>Deletion Requests:</strong> Users can request data deletion by contacting us. Once requested, all user data will be permanently deleted within 30 days.</li>
  </ul>

  <h2>6. Changes to this Privacy Policy</h2>
  <p>
    We may update this Privacy Policy periodically. If changes are significant, we will notify you via email or an in-app notice.
  </p>

  <h2>7. Contact Us</h2>
  <ul>
    <li>Email: <strong>paulavictoriano@nextremedy.net</strong></li>
    <li>Email: <strong>paulavictoriano.10@gmail.com</strong></li>
  </ul>
  
  <p>🔗 <a href="https://app.venues.nextremedy.net/terms-of-service">Terms of Service</a></p>
</main>


      {/* ✅ Footer with Navigation */}
      <footer className="privacy-footer">
        <nav className="footer-nav">
          <Link to="/" className="footer-link">Home</Link>
          <span className="footer-separator"> | </span>
          <Link to="/terms-of-service" className="footer-link">Terms of Service</Link>
        </nav>
        <p>&copy; 2025 Musician Email Outreach. All rights reserved.</p>
      </footer>

      {/* ✅ Login & Signup Modals */}
      {modalType && (
        <div className="modal">
          <div className="modal-content">
          <h2>Welcome Back!</h2>  
                <button onClick={handleGoogleLogin} className="google-button">Continue with Google</button>
            <button className="close-button" onClick={closeModal}>Close</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default PrivacyPolicy;
