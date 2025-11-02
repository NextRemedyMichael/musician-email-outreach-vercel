import React, { useEffect } from 'react';

const Close = () => {
  useEffect(() => {
    // Try to notify the parent window if it exists
    if (window.opener) {
      window.opener.postMessage("account_added", "*");
    }
  }, []);

  return (
    <div style={{
      height: "100vh",
      display: "flex",
      flexDirection: "column",
      justifyContent: "center",
      alignItems: "center",
      backgroundColor: "#f0f2f5",
      color: "black" 
    }}>
      <h2>Account added successfully!</h2>
      <p>You can now close this popup/page.</p>
      <p>Please refresh the Page.</p>
    </div>
  );
};

export default Close;
