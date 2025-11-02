# 📦 Dashboard Files Bundle - Ready to Copy

## **All Files Needed for Dashboard Replication**

This document contains the complete list of files and their purposes for porting the Dashboard to another app.

---

## **📂 File Inventory**

### **Frontend Files (3 files)**

| # | File Path | Lines | Purpose | Copy Priority |
|---|-----------|-------|---------|---------------|
| 1 | `frontend/src/components/Dashboard.js` | 386 | Main dashboard component | 🔴 Critical |
| 2 | `frontend/src/components/styles/Dashboard.css` | 106 | Dashboard styling | 🔴 Critical |
| 3 | `frontend/src/config/api.js` | 6 | API base URL config | 🟡 Update if exists |

---

### **Backend Files (1 file)**

| # | File Path | Lines | Purpose | Copy Priority |
|---|-----------|-------|---------|---------------|
| 1 | `backend/routes/dashboard.js` | 306 | Dashboard API endpoints | 🔴 Critical |

---

### **Supporting Files (reference only)**

| # | File Path | Purpose | Action |
|---|-----------|---------|--------|
| 1 | `backend/middlewares/authenticateToken.js` | JWT authentication | ✅ Should already exist in your app |
| 2 | `backend/db/connect.js` | Firestore connection | ✅ Should already exist in your app |
| 3 | `frontend/src/components/Sidebar.js` | Navigation sidebar | ✅ Should already exist in your app |

---

## **🔍 File Details**

### **1. Dashboard.js**

**Full Path:** `frontend/src/components/Dashboard.js`

**Purpose:** Main dashboard component that displays summary metrics and time-series graph

**Key Dependencies:**
```javascript
import React, { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import API_BASE_URL from "../config/api";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from "recharts";
import { DatePicker } from "antd";
import moment from "moment";
import Sidebar from "./Sidebar";
import "./styles/Dashboard.css";
```

**State Variables:**
- `summary` - { totalCampaigns, totalEmailsSent, activeCampaigns }
- `graphData` - Array of { date, campaignsCreated, emailsSent }
- `loading` - Boolean for summary loading state
- `graphLoading` - Boolean for graph loading state
- `error` - Error message string
- `currentTime` - Real-time clock display
- `dateRange` - [moment startDate, moment endDate]

**API Calls:**
1. `GET ${API_BASE_URL}/api/dashboard` - Fetch summary metrics
2. `GET ${API_BASE_URL}/api/dashboard/graph-data?startDate=...&endDate=...` - Fetch time-series data

**Customization Points:**
- Line 259: Page title ("Dashboard")
- Line 266, 270, 274: Card titles
- Line 363, 373: Chart colors
- Line 314-377: Chart configuration

**Copy Command:**
```bash
cp frontend/src/components/Dashboard.js /path/to/new-app/frontend/src/components/
```

---

### **2. Dashboard.css**

**Full Path:** `frontend/src/components/styles/Dashboard.css`

**Purpose:** Styling for dashboard layout, cards, and graph

**Key CSS Classes:**
- `.dashboard-layout` - Main flex container
- `.dashboard-main` - Content area (right of sidebar)
- `.dashboard-header` - Top header with title + clock
- `.dashboard-cards` - Grid for summary cards
- `.card-item` - Individual card
- `.card-number` - Large number display
- `.card-title` - Card label
- `.dashboard-graph` - Graph container
- `.realtime-clock` - Clock display

**Customization Points:**
- Lines 26-31: Header background color (#001529)
- Lines 60-83: Card styling (background, padding, hover effect)
- Lines 74-78: Card number size and color
- Line 14: Sidebar width (240px)

**Copy Command:**
```bash
cp frontend/src/components/styles/Dashboard.css /path/to/new-app/frontend/src/components/styles/
```

---

### **3. config/api.js**

**Full Path:** `frontend/src/config/api.js`

**Purpose:** Centralized API base URL configuration

**Content:**
```javascript
const API_BASE_URL = process.env.NODE_ENV === 'production' 
  ? 'https://api.venues.nextremedy.net' 
  : 'http://localhost:5000';

export default API_BASE_URL;
```

**Customization Required:**
```javascript
const API_BASE_URL = process.env.NODE_ENV === 'production' 
  ? 'https://api.your-fan-app.com'  // ✅ Update this
  : 'http://localhost:5000';
```

**Copy Command:**
```bash
cp frontend/src/config/api.js /path/to/new-app/frontend/src/config/
```

---

### **4. dashboard.js (Backend)**

**Full Path:** `backend/routes/dashboard.js`

**Purpose:** Express router with two endpoints for dashboard data

**Dependencies:**
```javascript
const express = require("express");
const moment = require("moment");
const db = require("../db/connect");
const { authenticateToken, getUserUid } = require("../middlewares/authenticateToken");
```

**Endpoints:**
1. `GET /` (Lines 9-122) - Returns summary metrics
2. `GET /graph-data` (Lines 125-303) - Returns time-series data

**Firestore Queries:**
- Line 19: `db.collection("campaigns").where("userId", "==", userUid).get()`
- Line 59: `db.collection("campaigns").doc(campaignId).collection("sendLog").where("status", "==", "sent").get()`
- Line 145: Same as line 19 (for graph endpoint)
- Line 231: Same as line 59 (for graph endpoint)

**Customization Required:**
```javascript
// Line 19: Update collection name if different
db.collection("campaigns")  // Replace with your collection name

// Lines 59, 145, 231: Also update subcollection queries
db.collection("campaigns").doc(campaignId).collection("sendLog")
```

**Copy Command:**
```bash
cp backend/routes/dashboard.js /path/to/new-app/backend/routes/
```

---

## **🔧 Integration Steps**

### **Step 1: Copy Files**

```bash
# Navigate to source app
cd /path/to/musician-email-outreach

# Copy all 4 files
cp frontend/src/components/Dashboard.js /path/to/new-app/frontend/src/components/
cp frontend/src/components/styles/Dashboard.css /path/to/new-app/frontend/src/components/styles/
cp frontend/src/config/api.js /path/to/new-app/frontend/src/config/
cp backend/routes/dashboard.js /path/to/new-app/backend/routes/
```

---

### **Step 2: Update config/api.js**

```javascript
// /path/to/new-app/frontend/src/config/api.js
const API_BASE_URL = process.env.NODE_ENV === 'production' 
  ? 'https://api.your-app.com'  // ✅ Update this line
  : 'http://localhost:5000';

export default API_BASE_URL;
```

---

### **Step 3: Update dashboard.js (Backend)**

**If your Firestore collection is named differently:**

```javascript
// /path/to/new-app/backend/routes/dashboard.js

// Find all instances of:
db.collection("campaigns")

// Replace with your collection name:
db.collection("fanCampaigns")  // Example
```

**Quick Find-Replace:**
```bash
# Using sed (macOS/Linux)
cd /path/to/new-app/backend/routes
sed -i '' 's/db\.collection("campaigns")/db.collection("fanCampaigns")/g' dashboard.js

# Or manually edit in your IDE
```

---

### **Step 4: Register Backend Route**

```javascript
// /path/to/new-app/backend/server.js

// Add import
const dashboardRoutes = require("./routes/dashboard");

// Register route (after other routes)
app.use("/api/dashboard", authenticateToken, dashboardRoutes);
```

---

### **Step 5: Add Frontend Route**

```javascript
// /path/to/new-app/frontend/src/App.js

// Add import
import Dashboard from "./components/Dashboard";

// Add route inside <Routes>
<Route path="/dashboard" element={<Dashboard />} />
```

---

### **Step 6: Install Dependencies**

```bash
cd /path/to/new-app/frontend
npm install recharts moment antd
```

---

### **Step 7: Update Sidebar (if needed)**

```javascript
// /path/to/new-app/frontend/src/components/Sidebar.js

// Add Dashboard link
<Link to="/dashboard">Dashboard</Link>
```

---

## **📊 Firestore Schema Requirements**

### **Campaign Document Fields**

Your Firestore campaign documents **must** have these fields for the dashboard to work:

| Field | Type | Purpose | Critical? |
|-------|------|---------|-----------|
| `userId` | string | Owner UID (for filtering) | ✅ Yes |
| `status` | string | Campaign state | ✅ Yes |
| `sentCount` | number | Emails sent (aggregation) | ✅ Yes |
| `emailsSent` | number | Alternative aggregation | 🟡 Optional |
| `lastSentAt` | Timestamp | Last email time | ✅ Yes |
| `createdAt` | Timestamp | Creation time | ✅ Yes |
| `updatedAt` | Timestamp | Update time | 🟡 Optional |

**Example Campaign Document:**
```json
{
  "userId": "abc123",
  "status": "running",
  "sentCount": 45,
  "emailsSent": 45,
  "lastSentAt": Timestamp(2025-10-07 12:30:00),
  "createdAt": Timestamp(2025-10-01 08:00:00),
  "updatedAt": Timestamp(2025-10-07 12:30:00),
  "campaignName": "Rock Venue Outreach",
  "emailSubject": "Booking Inquiry"
}
```

---

### **sendLog Subcollection (Optional)**

If `sentCount` is 0 or missing, the dashboard falls back to querying the `sendLog` subcollection.

**Path:** `campaigns/{campaignId}/sendLog/{logId}`

| Field | Type | Purpose |
|-------|------|---------|
| `status` | string | "sent", "failed", "pending" |
| `sentAt` | Timestamp | When email was sent |
| `recipient` | string | Email address |

**Example sendLog Document:**
```json
{
  "status": "sent",
  "sentAt": Timestamp(2025-10-07 12:30:00),
  "recipient": "venue@example.com",
  "createdAt": Timestamp(2025-10-07 12:30:00)
}
```

---

## **🔐 Authentication Requirements**

The dashboard requires:

1. **JWT Token:**
   - Must be stored in `localStorage` with key `"token"`
   - Must contain `{ uid: "...", email: "..." }`

2. **authenticateToken Middleware:**
   - Must extract user from JWT
   - Must attach `req.user = { uid, email }` for downstream routes

**Example Token Flow:**
```javascript
// Frontend: After login
localStorage.setItem("token", jwtToken);

// Frontend: Dashboard API call
const token = localStorage.getItem("token");
axios.get(`${API_BASE_URL}/api/dashboard`, {
  headers: { Authorization: `Bearer ${token}` }
});

// Backend: Middleware extracts user
req.user = { uid: "abc123", email: "user@example.com" };
```

---

## **🎨 Visual Customization Guide**

### **1. Change Card Colors**

**File:** `frontend/src/components/styles/Dashboard.css`

```css
/* Line 60-67: Card background and shadow */
.card-item {
  background: white;  /* ✅ Change to your brand color */
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

/* Line 74-78: Number color */
.card-number {
  color: #2c3e50;  /* ✅ Change to your brand color */
}
```

---

### **2. Change Graph Colors**

**File:** `frontend/src/components/Dashboard.js`

```javascript
// Line 363: Campaigns Created line (green)
<Line stroke="#82ca9d" ... />  // ✅ Change to your color

// Line 373: Emails Sent line (blue)
<Line stroke="#8884d8" ... />  // ✅ Change to your color
```

---

### **3. Change Header Background**

**File:** `frontend/src/components/styles/Dashboard.css`

```css
/* Line 26: Header background */
.dashboard-header {
  background-color: #001529;  /* ✅ Change to your brand color */
  color: white;
}
```

---

### **4. Update Card Labels**

**File:** `frontend/src/components/Dashboard.js`

```javascript
// Line 266
<div className="card-title">Total Campaigns</div>

// Line 270
<div className="card-title">Total Emails Sent</div>

// Line 274
<div className="card-title">Active Campaigns</div>

// ✅ Change to your preferred labels
```

---

## **🧪 Testing Checklist**

### **Visual Tests**

- [ ] Dashboard page loads without errors
- [ ] Three summary cards display
- [ ] Card numbers are correct (not all 0)
- [ ] Line chart renders
- [ ] Chart has two lines (green and blue)
- [ ] Date picker displays
- [ ] Real-time clock updates every second
- [ ] Sidebar navigation works
- [ ] Layout is responsive

---

### **Functional Tests**

- [ ] **Total Campaigns:** Shows correct count
- [ ] **Total Emails Sent:** Shows correct total
- [ ] **Active Campaigns:** Shows campaigns with 24h activity
- [ ] **Graph Data:** Shows correct daily trends
- [ ] **Date Picker:** Changing range updates graph
- [ ] **Empty State:** Displays when no data in range
- [ ] **Loading State:** Shows while fetching data
- [ ] **Error State:** Shows on API failure
- [ ] **Authentication:** Redirects to login if not authenticated

---

### **Performance Tests**

- [ ] Dashboard loads within 2 seconds
- [ ] API calls return within 1 second
- [ ] Graph renders smoothly (no lag)
- [ ] Date picker responds immediately
- [ ] No console errors
- [ ] No memory leaks (check Chrome DevTools)

---

## **🚨 Troubleshooting**

### **Problem: Dashboard shows 0 for all metrics**

**Diagnosis:**
```javascript
// Check backend logs
console.log("📊 Dashboard: Found X total emails sent");

// Check frontend console
console.log("📊 Dashboard Summary Data:", summary);

// Check Firestore
// Verify documents exist with correct userId
```

**Solutions:**
1. Verify `userId` field exists in campaign documents
2. Verify `userId` matches logged-in user's UID
3. Check Firestore rules allow read access
4. Verify backend route is registered (`app.use("/api/dashboard", ...)`)

---

### **Problem: Graph shows no data**

**Diagnosis:**
```javascript
// Check backend logs
console.log("📊 Dashboard Graph Data: X data points");

// Check frontend console
console.log("📊 Dashboard Graph Data:", graphData);
```

**Solutions:**
1. Verify campaigns have `createdAt` (Timestamp) field
2. Verify `sendLog` documents have `sentAt` (Timestamp) field
3. Ensure date range includes campaigns (default: last 30 days)
4. Check if campaigns were created within selected date range

---

### **Problem: CORS error**

**Diagnosis:**
```
Access to XMLHttpRequest ... has been blocked by CORS policy
```

**Solution:**
```javascript
// backend/server.js
app.use(cors({
  origin: ['http://localhost:3000', 'https://app.your-domain.com'],
  credentials: true
}));
```

---

### **Problem: 401 Unauthorized**

**Diagnosis:**
```
Request failed with status code 401
```

**Solutions:**
1. Verify JWT token exists in localStorage
2. Verify token is valid (not expired)
3. Verify `Authorization: Bearer <token>` header is sent
4. Check backend JWT_SECRET matches token signature

---

## **📚 Dependencies**

### **Frontend NPM Packages**

| Package | Version | Purpose |
|---------|---------|---------|
| `react` | ^18.0.0 | React framework |
| `react-router-dom` | ^6.0.0 | Routing |
| `axios` | ^1.0.0 | HTTP client |
| `recharts` | ^2.0.0 | Chart library |
| `moment` | ^2.29.0 | Date formatting |
| `antd` | ^5.0.0 | UI library (DatePicker) |

**Install Command:**
```bash
npm install react react-router-dom axios recharts moment antd
```

---

### **Backend NPM Packages**

| Package | Version | Purpose |
|---------|---------|---------|
| `express` | ^4.18.0 | Web framework |
| `moment` | ^2.29.0 | Date formatting |
| `firebase-admin` | ^11.0.0 | Firestore SDK |
| `jsonwebtoken` | ^9.0.0 | JWT authentication |

**Install Command:**
```bash
npm install express moment firebase-admin jsonwebtoken
```

---

## **📝 Summary**

### **Files to Copy (4 total):**
1. ✅ `Dashboard.js` (frontend component)
2. ✅ `Dashboard.css` (styling)
3. ✅ `config/api.js` (API config)
4. ✅ `dashboard.js` (backend routes)

### **Changes Required:**
1. ✅ Update API base URL in `config/api.js`
2. ✅ Update collection name in `backend/routes/dashboard.js` (if different)
3. ✅ Register route in `backend/server.js`
4. ✅ Add route in `frontend/src/App.js`
5. ✅ Install dependencies (`recharts`, `moment`, `antd`)

### **Firestore Requirements:**
1. ✅ Campaigns have: `userId`, `status`, `sentCount`, `lastSentAt`, `createdAt`
2. ✅ sendLog subcollection exists (optional, for fallback)
3. ✅ Indexes created for `userId` and `status`+`sentAt`

### **Testing:**
1. ✅ Dashboard loads and displays metrics
2. ✅ Graph shows data and date picker works
3. ✅ Real-time clock updates
4. ✅ Authentication redirects if not logged in

---

**Total Time:** ~60 minutes  
**Difficulty:** 🟢 Low-Medium  
**Status:** ✅ Ready to Copy  
**Date:** October 7, 2025
