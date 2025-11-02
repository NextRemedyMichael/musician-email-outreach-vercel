import React, { useEffect } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { message } from 'antd';

const AuthCallback = () => {
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const success = params.get("success");
    const error = params.get("error");
    const token = params.get("token");
    const isAdding = params.get("add");
    const isPopupAddFlow = isAdding && isAdding.toLowerCase() === "true";
  
    if (error) {
      message.error("Authentication failed. Please try again.");
      setTimeout(() => navigate("/manage-accounts"), 1000);
      return;
    }
  
    if (success === "true" && token) {
      if (isPopupAddFlow) {
        console.log("🟡 Detected added Gmail account flow");
        if (window.opener) {
          window.opener.postMessage("account_added", "*");
          window.close();
        } else {
          message.success("Account added!");
          setTimeout(() => navigate("/manage-accounts"), 1000);
        }
      } else {
        console.log("🟢 Detected main login flow");
        localStorage.setItem("token", token);
        message.success("Logged in successfully!");
        setTimeout(() => navigate("/dashboard"), 500);
      }
    } else {
      message.error("Invalid authentication response.");
      setTimeout(() => navigate("/manage-accounts"), 1000);
    }
  }, [navigate, location]);
  

  return (
    <div style={{
      display: 'flex',
      justifyContent: 'center',
      alignItems: 'center',
      height: '100vh',
      backgroundColor: '#f0f2f5'
    }}>
      <div style={{ textAlign: 'center' }}>
        <h2>Completing authentication...</h2>
        <p>Please wait while we redirect you.</p>
      </div>
    </div>
  );
};

export default AuthCallback;
