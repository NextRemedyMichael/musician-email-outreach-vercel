import React from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import 'antd/dist/reset.css';
import App from './App';
import reportWebVitals from './reportWebVitals';

const root = ReactDOM.createRoot(document.getElementById('root'));
root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

// If you want to start measuring performance in your app, pass a function
// to log results (for example: reportWebVitals(console.log))
// or send to an analytics endpoint. Learn more: https://bit.ly/CRA-vitals
reportWebVitals();

// Build tracking - Persistent console message with bundle hash  
const BUILD_ID = '__BUILD_ID__'; // Will be injected during deployment
const BUNDLE_HASH = '__BUNDLE_HASH__'; // Will be injected during deployment

console.log('%c🔥 MEO BUILD DEPLOYED', 'background: #52c41a; color: white; padding: 8px 16px; font-size: 14px; font-weight: bold; border-radius: 4px;');
console.log('%cBuild ID: ' + BUILD_ID, 'color: #52c41a; font-size: 13px; font-weight: bold;');
console.log('%cBundle Hash: main.' + BUNDLE_HASH + '.js', 'color: #1890ff; font-size: 13px; font-weight: bold;');
console.log('%c━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━', 'color: #52c41a;');
console.log('%cTo verify deployment:', 'color: #faad14; font-size: 12px;');
console.log('%c  1. Check Network tab for main.' + BUNDLE_HASH + '.js', 'color: #999; font-size: 11px;');
console.log('%c  2. Type: window.MEO_BUILD_INFO', 'color: #999; font-size: 11px;');

// Store build info globally for easy verification
window.MEO_BUILD_ID = BUILD_ID;
window.MEO_BUNDLE_HASH = BUNDLE_HASH;
window.MEO_BUILD_INFO = { buildId: BUILD_ID, bundleHash: 'main.' + BUNDLE_HASH + '.js', deployed: new Date().toISOString() };
