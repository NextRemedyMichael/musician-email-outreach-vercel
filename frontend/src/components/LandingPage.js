import React, { useState, useEffect } from "react";
import "./styles/LandingPage.css";
import logo from "./images/logonextremedy2.png";
import API_BASE_URL from "../config/api";

const LandingPage = () => {
  const [isLoginOpen, setIsLoginOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth > 768) {
        setMenuOpen(false); // Close menu on desktop resize
      }
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const openLogin = () => {
    setIsLoginOpen(true);
    setMenuOpen(false); // close menu if open
  };

  const closeLogin = () => {
    setIsLoginOpen(false);
    setErrorMessage(null);
  };

  const handleGoogleLogin = () => {
    window.location.href = `${API_BASE_URL}/api/auth/google`;
  };

  return (
    <div className="landing-page">
      {/* Header */}
      <header className="landing-header">
        <div className="header-content">
          <div className="logo-container">
            <img src={logo} alt="Next Remedy Logo" className="logo" />
          </div>

          {/* Desktop Nav */}
          <nav className="desktop-nav">
            <span className="nav-link" onClick={openLogin}>Login/Sign Up</span>
            <a className="nav-link" href="https://app.venues.nextremedy.net/privacy-policy">Privacy Policy</a>
            <a className="nav-link" href="https://app.venues.nextremedy.net/terms-of-service">Terms of Service</a>
          </nav>

          {/* Mobile Menu Button */}
          <button 
            className="mobile-menu-btn"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Toggle Menu"
          >
            {menuOpen ? "✕" : "☰"}
          </button>
        </div>

        {/* Mobile Nav */}
        <nav className={`mobile-nav ${menuOpen ? "visible" : ""}`}>
          <span className="nav-link" onClick={openLogin}>Login/Sign Up</span>
          <a className="nav-link" href="https://app.venues.nextremedy.net/privacy-policy">Privacy Policy</a>
          <a className="nav-link" href="https://app.venues.nextremedy.net/terms-of-service">Terms of Service</a>
        </nav>
      </header>

      {/* Main Content */}
      <main className="landing-content">
        <h1 className="hero-title">Welcome to Musician Email Outreach</h1>
        <p className="hero-text">
          Automate your email campaigns and connect with venues, fans, and promoters using tools tailored for musicians and artists.
        </p>
        <div className="legal-notice">
          <p>
            Read our <a href="https://app.venues.nextremedy.net/privacy-policy">Privacy Policy</a> and
            <a href="https://app.venues.nextremedy.net/terms-of-service"> Terms of Service</a>.
          </p>
        </div>
        <button className="get-started" onClick={openLogin}>Get Started</button>
      </main>

      {/* Footer */}
      <footer className="landing-footer">
        <p>Musician Outreach Email. Built for creators.</p>
        <div className="footer-links">
          <a className="privacy-link" href="https://app.venues.nextremedy.net/privacy-policy">Privacy Policy</a>
          <span className="footer-separator"> | </span>
          <a className="terms-link" href="https://app.venues.nextremedy.net/terms-of-service">Terms of Service</a>
        </div>
      </footer>

      {/* Modal */}
      {isLoginOpen && (
        <div 
          className="modal-overlay" 
          onClick={(e) => {
            if (e.target.className === "modal-overlay") closeLogin();
          }}
        >
          <div className="modal-content">
            <button className="close-button" onClick={closeLogin}>✕</button>
            <h2>Welcome Back!</h2>
            <button onClick={handleGoogleLogin} className="google-button">
              Continue with Google
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default LandingPage;