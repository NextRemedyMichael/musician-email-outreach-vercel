import React, { useState } from "react";
import { Link} from "react-router-dom";
import "./styles/TermsOfService.css"; // Ensure CSS is correctly linked
import logo from "./images/logo.png";
import API_BASE_URL from "../config/api";

const TermsOfService = () => {
  const [modalType, setModalType] = useState(null); // 'login' or 'signup'
  const [setErrorMessage] = useState(null);

  // Open & Close Modals
  const openModal = (type) => {
    setModalType(type);
    setErrorMessage(null);
  };
  const closeModal = () => {
    setModalType(null);
    setErrorMessage(null);
  };

  // Google OAuth
  const handleGoogleLogin = () => {
    window.location.href = `${API_BASE_URL}/api/auth/google`;
  };

  return (
    <div className="terms-container">
      {/* ✅ Updated Header (Login & Signup) */}
      <header className="terms-header">
        <img src={logo} alt="Musician Outreach Logo" className="logo" />
        <nav className="terms-nav">
          <span className="nav-link" onClick={() => openModal("login")}>Login/Sign Up</span>
          <a className="nav-link" href="https://app.venues.nextremedy.net/privacy-policy">Privacy Policy</a>
          <a className="nav-link" href="https://app.venues.nextremedy.net/terms-of-service">Terms of Service</a>
        </nav>
      </header>

      <main className="terms-content">
        <p className="terms-date">Last updated: March 6, 2025</p>

        <h2>1. Introduction</h2>
        <p>
          Welcome to <strong>Musician Outreach Email</strong>. By accessing or using our platform, 
          you agree to be bound by these Terms of Service.
        </p>

        <h2>2. Use of Our Service</h2>
        <p>
          You agree to use our services only for lawful purposes and in a manner that 
          does not infringe the rights of others.
        </p>

        <h2>3. Account Registration</h2>
        <p>
          To use certain features, you may be required to register an account. 
          You are responsible for maintaining the confidentiality of your account details.
        </p>

        <h2>4. Intellectual Property</h2>
        <p>
          All content, trademarks, and other intellectual property on this website belong to us 
          or our licensors.
        </p>

        <h2>5. Limitation of Liability</h2>
        <p>
          We are not liable for any direct, indirect, or consequential damages resulting from your use of the platform.
        </p>

        <h2>6. Changes to Terms</h2>
        <p>
          We may update these Terms of Service at any time. Continued use of our service 
          after changes means you accept the new terms.
        </p>

        <h2>7. Contact Us</h2>
        <p>
          If you have any questions about these Terms, please contact us at 
          <a href="mailto:support@nextremedy.net" className="terms-email"> support@nextremedy.net</a>.
        </p>
      </main>

      {/* ✅ Footer with Navigation Links */}
      <footer className="terms-footer">
        <nav className="footer-nav">
          <Link to="/" className="footer-link">Home</Link>
          <span className="footer-separator"> | </span>
          <Link to="/privacy-policy" className="footer-link">Privacy Policy</Link>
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

export default TermsOfService;
