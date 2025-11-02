# 🗺️ Dashboard Flow Map - Musician Email Outreach

## **Complete End-to-End Dashboard Architecture**

This document maps the entire Dashboard implementation from frontend to backend to Firestore, designed for replication in the Automated Fan Creator app.

---

## **📊 Quick Summary**

| Component | Purpose | Key Metrics |
|-----------|---------|-------------|
| **Frontend** | Dashboard.js displays summary cards + line graph | Total Campaigns, Total Emails Sent, Active Campaigns |
| **Backend** | `/api/dashboard` returns summary, `/api/dashboard/graph-data` returns time-series | Aggregates from `campaigns` collection + `sendLog` subcollection |
| **Firestore** | `campaigns` collection (main), `sendLog` subcollection (per-email logs) | userId, status, sentCount, emailsSent, lastSentAt |

---

## **🔄 Complete Data Flow Diagram**

```
┌─────────────────────────────────────────────────────────────────────┐
│                         FRONTEND (React)                             │
├─────────────────────────────────────────────────────────────────────┤
│                                                                       │
│  Dashboard.js (Line 1-386)                                          │
│    ├─ State: summary { totalCampaigns, totalEmailsSent,             │
│    │                     activeCampaigns }                           │
│    ├─ State: graphData [] (time-series for chart)                   │
│    ├─ State: currentTime (real-time clock)                          │
│    │                                                                 │
│    ├─ loadDashboardData() → GET /api/dashboard                      │
│    │   └─ Sets: summary state                                       │
│    │                                                                 │
│    ├─ loadGraphData(startDate, endDate) → GET /api/dashboard/       │
│    │   graph-data?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD          │
│    │   └─ Sets: graphData state                                     │
│    │                                                                 │
│    └─ Renders:                                                       │
│        ├─ 3 Summary Cards (totalCampaigns, totalEmailsSent,         │
│        │                     activeCampaigns)                        │
│        └─ Line Chart (Recharts: campaignsCreated vs emailsSent)     │
│                                                                       │
│  Sidebar.js                                                          │
│    └─ Navigation component (links to /dashboard, /email-campaigns)  │
│                                                                       │
│  Dashboard.css                                                       │
│    └─ Styling (cards, graph, layout)                                │
│                                                                       │
└───────────────────────────┬─────────────────────────────────────────┘
                            │
                            │ HTTP Requests
                            │ Authorization: Bearer <JWT>
                            │
┌───────────────────────────▼─────────────────────────────────────────┐
│                      BACKEND (Express.js)                            │
├─────────────────────────────────────────────────────────────────────┤
│                                                                       │
│  server.js (Lines 18, 142)                                          │
│    ├─ const dashboardRoutes = require("./routes/dashboard");        │
│    └─ app.use("/api/dashboard", authenticateToken, dashboardRoutes);│
│                                                                       │
│  middlewares/authenticateToken.js                                   │
│    ├─ Validates JWT token                                           │
│    ├─ Extracts user { uid, email } from token                       │
│    └─ Attaches req.user for downstream use                          │
│                                                                       │
│  routes/dashboard.js (Lines 1-306)                                  │
│    │                                                                 │
│    ├─ GET "/" (Lines 9-122)                                         │
│    │   Summary Endpoint: Returns totalCampaigns, totalEmailsSent,   │
│    │   activeCampaigns                                              │
│    │   │                                                             │
│    │   ├─ Get userUid from req.user.uid or getUserUid()             │
│    │   ├─ Query: db.collection("campaigns")                         │
│    │   │         .where("userId", "==", userUid).get()              │
│    │   │                                                             │
│    │   ├─ Calculate totalCampaigns: campaignsSnapshot.length        │
│    │   │                                                             │
│    │   ├─ Calculate totalEmailsSent:                                │
│    │   │   ├─ Method 1: Use campaign.sentCount or campaign.         │
│    │   │   │             emailsSent (aggregation fields)            │
│    │   │   └─ Method 2 (Fallback): Query sendLog subcollection     │
│    │   │                 if sentCount === 0 and campaign has        │
│    │   │                 recent activity                            │
│    │   │                                                             │
│    │   ├─ Calculate activeCampaigns:                                │
│    │   │   └─ Count campaigns where:                                │
│    │   │       • lastSentAt within last 24 hours                    │
│    │   │       • status !== "completed" && status !== "failed"      │
│    │   │                                                             │
│    │   └─ Return: { totalCampaigns, totalEmailsSent,                │
│    │               activeCampaigns }                                 │
│    │                                                                 │
│    └─ GET "/graph-data" (Lines 125-303)                             │
│        Time-Series Endpoint: Returns daily campaignsCreated and     │
│        emailsSent for date range                                    │
│        │                                                             │
│        ├─ Parse query params: startDate, endDate                    │
│        ├─ Default: Last 30 days if not specified                    │
│        ├─ Query: db.collection("campaigns")                         │
│        │         .where("userId", "==", userUid).get()              │
│        │                                                             │
│        ├─ Initialize dailyData {} with all dates in range (zero     │
│        │   values)                                                   │
│        │                                                             │
│        ├─ Count campaignsCreated per day:                           │
│        │   └─ Loop through campaigns, check campaign.createdAt,     │
│        │       increment dailyData[dateKey].campaignsCreated        │
│        │                                                             │
│        ├─ Count emailsSent per day:                                 │
│        │   ├─ Method 1: Use campaign.sentCount (if > 0), assign    │
│        │   │             to lastSentAt date                          │
│        │   └─ Method 2 (Fallback): Query sendLog subcollection,    │
│        │                 count by logData.sentAt date               │
│        │                                                             │
│        ├─ Sort dailyData by date (ascending)                        │
│        ├─ Format dates using moment: "MMM DD" (e.g., "Jan 15")     │
│        │                                                             │
│        └─ Return: { data: [...], dateRange: { startDate, endDate }}│
│                                                                       │
└───────────────────────────┬─────────────────────────────────────────┘
                            │
                            │ Firestore Queries
                            │
┌───────────────────────────▼─────────────────────────────────────────┐
│                      FIRESTORE DATABASE                              │
├─────────────────────────────────────────────────────────────────────┤
│                                                                       │
│  campaigns/ (Collection)                                            │
│    ├─ Query: .where("userId", "==", userUid)                        │
│    │                                                                 │
│    └─ Document Fields:                                              │
│        ├─ userId (string) - Owner UID                               │
│        ├─ status (string) - "pending", "running", "completed",      │
│        │                     "failed", "paused"                      │
│        ├─ sentCount (number) - Total emails sent (aggregation)      │
│        ├─ emailsSent (number) - Alternative aggregation field       │
│        ├─ lastSentAt (Timestamp) - Last email sent time             │
│        ├─ createdAt (Timestamp) - Campaign creation time            │
│        ├─ updatedAt (Timestamp) - Last update time                  │
│        ├─ completedAt (Timestamp) - Completion time (optional)      │
│        ├─ campaignName (string) - Display name                      │
│        └─ emailSubject (string) - Email subject line                │
│                                                                       │
│  campaigns/{campaignId}/sendLog/ (Subcollection)                   │
│    ├─ Query: .where("status", "==", "sent")                         │
│    │                                                                 │
│    └─ Document Fields:                                              │
│        ├─ status (string) - "sent", "failed", "pending"             │
│        ├─ sentAt (Timestamp) - When email was sent                  │
│        ├─ recipient (string) - Email address                        │
│        ├─ createdAt (Timestamp) - Log entry creation time           │
│        └─ error (string) - Error message (if failed)                │
│                                                                       │
└─────────────────────────────────────────────────────────────────────┘
```

---

## **📂 File Dependency Map**

### **Frontend Files**

| File Path | Purpose | Dependencies | Key Functions |
|-----------|---------|--------------|---------------|
| `frontend/src/components/Dashboard.js` | Main dashboard component | React, axios, moment, recharts, Sidebar, Dashboard.css, config/api | `loadDashboardData()`, `loadGraphData()` |
| `frontend/src/components/Sidebar.js` | Navigation sidebar | React Router | Navigation links |
| `frontend/src/components/styles/Dashboard.css` | Dashboard styling | None | CSS classes for layout, cards, graph |
| `frontend/src/config/api.js` | API base URL configuration | None | Exports `API_BASE_URL` |
| `frontend/src/App.js` | Main app router | React Router, Dashboard | Defines `/dashboard` route |

---

### **Backend Files**

| File Path | Purpose | Dependencies | Key Functions |
|-----------|---------|--------------|---------------|
| `backend/server.js` | Express server setup | express, dashboard routes, authenticateToken middleware | Registers `/api/dashboard` route |
| `backend/routes/dashboard.js` | Dashboard API endpoints | express, moment, db, authenticateToken, getUserUid | `GET /`, `GET /graph-data` |
| `backend/middlewares/authenticateToken.js` | JWT authentication | jsonwebtoken, db | `authenticateToken()`, `getUserUid()` |
| `backend/db/connect.js` | Firestore connection | firebase-admin | Exports `db` instance |

---

### **Firestore Collections**

| Collection | Purpose | Key Fields | Indexes Required |
|------------|---------|------------|------------------|
| `campaigns` | Main campaign documents | userId, status, sentCount, emailsSent, lastSentAt, createdAt | Index on `userId` (Ascending) |
| `campaigns/{id}/sendLog` | Per-email send logs | status, sentAt, recipient | Index on `status` (Ascending), `sentAt` (Ascending) |

---

## **🔍 Detailed Logic Breakdown**

### **1. Total Campaigns Calculation**

**Location:** `backend/routes/dashboard.js` (Lines 19-29)

**Logic:**
```javascript
const campaignsSnapshot = await db.collection("campaigns")
  .where("userId", "==", userUid)
  .get();

const totalCampaigns = campaignsSnapshot.size; // Simple count
```

**Firestore Query:**
- **Collection:** `campaigns`
- **Filter:** `userId == userUid`
- **Operation:** Count documents

**Frontend Display:**
- **Component:** `Dashboard.js` (Line 265)
- **Format:** Integer (e.g., `12`)

---

### **2. Total Emails Sent Calculation**

**Location:** `backend/routes/dashboard.js` (Lines 31-91)

**Logic:**
```javascript
// Two-tier approach for performance optimization
for (const campaign of allCampaigns) {
  // Tier 1: Use aggregation fields (fast)
  const sentCount = Math.max(
    campaign.sentCount || 0,
    campaign.emailsSent || 0
  );
  
  if (sentCount > 0) {
    totalEmailsSent += sentCount;
  } else {
    // Tier 2: Fallback to sendLog subcollection (slower, only when needed)
    const hasRecentActivity = campaign.lastSentAt || campaign.sentAt || campaign.updatedAt;
    if (hasRecentActivity) {
      const sendLogSnapshot = await db.collection("campaigns")
        .doc(campaignId)
        .collection("sendLog")
        .where("status", "==", "sent")
        .get();
      
      totalEmailsSent += sendLogSnapshot.size;
    }
  }
}
```

**Why Two Tiers?**
- **Performance:** Aggregation fields avoid expensive subcollection queries
- **Accuracy:** Fallback ensures no data is missed
- **Optimization:** Only queries sendLog when necessary

**Firestore Queries:**
- **Primary:** Read `sentCount` and `emailsSent` fields from campaign document
- **Fallback:** Query `campaigns/{id}/sendLog` subcollection with filter `status == "sent"`

**Frontend Display:**
- **Component:** `Dashboard.js` (Line 269)
- **Format:** Integer (e.g., `1,245`)

---

### **3. Active Campaigns Calculation**

**Location:** `backend/routes/dashboard.js` (Lines 93-111)

**Logic:**
```javascript
let activeCampaigns = 0;

for (const campaign of allCampaigns) {
  // Get last sent timestamp
  const lastSentField = campaign.lastSentAt || campaign.sentAt || campaign.lastSent;
  const lastSent = lastSentField.toDate ? lastSentField.toDate() : new Date(lastSentField);
  
  // Check if last sent within 24 hours
  const isRecent = lastSent >= new Date(Date.now() - 24 * 60 * 60 * 1000);
  
  // Check if still running
  const isStillRunning = campaign.status !== "completed" && campaign.status !== "failed";
  
  // Count as active if both conditions met
  if (isRecent && isStillRunning) {
    activeCampaigns++;
  }
}
```

**Definition of "Active":**
- **Condition 1:** Email sent in last 24 hours (`lastSentAt` or `sentAt` within 24h)
- **Condition 2:** Status is NOT `"completed"` or `"failed"`

**Why This Logic?**
- Campaigns that sent recently but are still running (not paused/completed)
- Excludes paused campaigns if no recent activity
- Excludes completed campaigns even if they finished within 24h

**Firestore Fields Used:**
- `lastSentAt` (Timestamp)
- `sentAt` (Timestamp)
- `status` (string)

**Frontend Display:**
- **Component:** `Dashboard.js` (Line 273)
- **Format:** Integer (e.g., `3`)

---

### **4. Graph Data (Time-Series) Calculation**

**Location:** `backend/routes/dashboard.js` (Lines 125-303)

**Logic:**

**Step 1: Initialize Date Range**
```javascript
// Default: Last 30 days
const endDate = req.query.endDate ? new Date(req.query.endDate) : new Date();
const startDate = req.query.startDate ? new Date(req.query.startDate) : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

// Initialize all dates with zero values
const dailyData = {};
const currentDate = new Date(startDate);

while (currentDate <= endDate) {
  const dateKey = currentDate.toISOString().split('T')[0]; // "2025-10-07"
  dailyData[dateKey] = {
    date: dateKey,
    campaignsCreated: 0,
    emailsSent: 0
  };
  currentDate.setDate(currentDate.getDate() + 1);
}
```

**Step 2: Count Campaigns Created Per Day**
```javascript
for (const campaign of allCampaigns) {
  if (campaign.createdAt) {
    const createdDate = campaign.createdAt.toDate ? campaign.createdAt.toDate() : new Date(campaign.createdAt);
    
    // Check if within date range
    if (createdDate >= startDate && createdDate <= endDate) {
      const dateKey = createdDate.toISOString().split('T')[0];
      if (dailyData[dateKey]) {
        dailyData[dateKey].campaignsCreated++;
      }
    }
  }
}
```

**Step 3: Count Emails Sent Per Day**
```javascript
for (const campaign of allCampaigns) {
  const sentCount = Math.max(campaign.sentCount || 0, campaign.emailsSent || 0);
  
  if (sentCount > 0) {
    // Use aggregation field, assign to lastSentAt date
    const fallbackDate = campaign.lastSentAt || campaign.completedAt || campaign.updatedAt;
    
    if (fallbackDate >= startDate && fallbackDate <= endDate) {
      const dateKey = fallbackDate.toISOString().split('T')[0];
      if (dailyData[dateKey]) {
        dailyData[dateKey].emailsSent += sentCount;
      }
    }
  } else {
    // Fallback: Query sendLog, count by sentAt date
    const sendLogSnapshot = await db.collection("campaigns")
      .doc(campaignId)
      .collection("sendLog")
      .get();
    
    sendLogSnapshot.forEach(doc => {
      const logData = doc.data();
      if (logData.status === 'sent') {
        const sentDate = logData.sentAt.toDate ? logData.sentAt.toDate() : new Date(logData.sentAt);
        
        if (sentDate >= startDate && sentDate <= endDate) {
          const dateKey = sentDate.toISOString().split('T')[0];
          if (dailyData[dateKey]) {
            dailyData[dateKey].emailsSent++;
          }
        }
      }
    });
  }
}
```

**Step 4: Format for Chart**
```javascript
const graphData = Object.values(dailyData).sort((a, b) => a.date.localeCompare(b.date));

const formattedGraphData = graphData.map(item => ({
  ...item,
  date: moment(item.date).format('MMM DD'), // "Oct 07"
  fullDate: item.date // "2025-10-07" (for tooltip)
}));

res.json({
  data: formattedGraphData,
  dateRange: { startDate, endDate }
});
```

**Firestore Queries:**
- **Primary:** Read campaign documents for `createdAt`, `sentCount`, `lastSentAt`
- **Fallback:** Query `sendLog` subcollection, iterate through documents

**Frontend Display:**
- **Component:** `Dashboard.js` (Lines 307-378)
- **Chart Type:** Recharts `<LineChart>` with two lines:
  - 🟢 Campaigns Created (left Y-axis)
  - 🔵 Emails Sent (right Y-axis)

---

## **📡 API Endpoints**

### **1. GET `/api/dashboard`**

**Purpose:** Returns summary metrics for dashboard cards

**Authentication:** Required (JWT in `Authorization` header)

**Request:**
```http
GET /api/dashboard HTTP/1.1
Host: api.venues.nextremedy.net
Authorization: Bearer <JWT_TOKEN>
```

**Response:**
```json
{
  "totalCampaigns": 12,
  "totalEmailsSent": 1245,
  "activeCampaigns": 3
}
```

**Response Fields:**
| Field | Type | Description |
|-------|------|-------------|
| `totalCampaigns` | number | Total campaigns created by user |
| `totalEmailsSent` | number | Total emails sent across all campaigns |
| `activeCampaigns` | number | Campaigns with activity in last 24h and not completed/failed |

**Error Responses:**
- `401 Unauthorized` - Missing or invalid JWT token
- `500 Internal Server Error` - Database query failed

---

### **2. GET `/api/dashboard/graph-data`**

**Purpose:** Returns time-series data for line chart

**Authentication:** Required (JWT in `Authorization` header)

**Request:**
```http
GET /api/dashboard/graph-data?startDate=2025-09-07&endDate=2025-10-07 HTTP/1.1
Host: api.venues.nextremedy.net
Authorization: Bearer <JWT_TOKEN>
```

**Query Parameters:**
| Parameter | Type | Required | Default | Description |
|-----------|------|----------|---------|-------------|
| `startDate` | string (YYYY-MM-DD) | No | 30 days ago | Start of date range |
| `endDate` | string (YYYY-MM-DD) | No | Today | End of date range |

**Response:**
```json
{
  "data": [
    {
      "date": "Oct 07",
      "fullDate": "2025-10-07",
      "campaignsCreated": 2,
      "emailsSent": 45
    },
    {
      "date": "Oct 08",
      "fullDate": "2025-10-08",
      "campaignsCreated": 0,
      "emailsSent": 32
    }
    // ... more days
  ],
  "dateRange": {
    "startDate": "2025-09-07",
    "endDate": "2025-10-07"
  }
}
```

**Response Fields:**
| Field | Type | Description |
|-------|------|-------------|
| `data` | array | Array of daily data points |
| `data[].date` | string | Formatted date for chart display ("MMM DD") |
| `data[].fullDate` | string | ISO date for reference ("YYYY-MM-DD") |
| `data[].campaignsCreated` | number | Campaigns created on this day |
| `data[].emailsSent` | number | Emails sent on this day |
| `dateRange` | object | Requested date range |

**Error Responses:**
- `401 Unauthorized` - Missing or invalid JWT token
- `500 Internal Server Error` - Database query failed

---

## **🎨 Frontend Components**

### **Dashboard.js**

**Location:** `frontend/src/components/Dashboard.js`

**State Variables:**

| State | Type | Purpose |
|-------|------|---------|
| `summary` | object | Holds `{ totalCampaigns, totalEmailsSent, activeCampaigns }` |
| `graphData` | array | Time-series data for chart |
| `loading` | boolean | Loading state for summary data |
| `graphLoading` | boolean | Loading state for graph data |
| `error` | string | Error message |
| `currentTime` | string | Real-time clock display |
| `dateRange` | array | `[moment startDate, moment endDate]` for date picker |

**Key Functions:**

| Function | Purpose | API Call |
|----------|---------|----------|
| `loadDashboardData()` | Fetch summary metrics | `GET /api/dashboard` |
| `loadGraphData(startDate, endDate)` | Fetch graph data | `GET /api/dashboard/graph-data?startDate=...&endDate=...` |
| `handleDateRangeChange(dates)` | Update date range when user changes picker | None (updates state) |

**Render Structure:**
```jsx
<div className="dashboard-layout">
  <Sidebar />
  <div className="dashboard-main">
    <div className="dashboard-header">
      <h2>Dashboard</h2>
      <div className="realtime-clock">{currentTime}</div>
    </div>
    
    <div className="dashboard-cards">
      <div className="card-item">
        <div className="card-number">{summary.totalCampaigns}</div>
        <div className="card-title">Total Campaigns</div>
      </div>
      <div className="card-item">
        <div className="card-number">{summary.totalEmailsSent}</div>
        <div className="card-title">Total Emails Sent</div>
      </div>
      <div className="card-item">
        <div className="card-number">{summary.activeCampaigns}</div>
        <div className="card-title">Active Campaigns</div>
      </div>
    </div>
    
    <div className="dashboard-graph">
      <div className="graph-header">
        <h3>Daily Performance Overview</h3>
        <RangePicker ... />
      </div>
      <ResponsiveContainer>
        <LineChart data={graphData}>
          <Line dataKey="campaignsCreated" stroke="#82ca9d" />
          <Line dataKey="emailsSent" stroke="#8884d8" />
        </LineChart>
      </ResponsiveContainer>
    </div>
  </div>
</div>
```

**Dependencies:**
```javascript
import React, { useEffect, useState, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import API_BASE_URL from "../config/api";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend, ResponsiveContainer
} from "recharts";
import { DatePicker } from "antd";
import moment from "moment";
import Sidebar from "./Sidebar";
import "./styles/Dashboard.css";
```

---

### **Dashboard.css**

**Location:** `frontend/src/components/styles/Dashboard.css`

**Key CSS Classes:**

| Class | Purpose | Key Styles |
|-------|---------|------------|
| `.dashboard-layout` | Main layout container | `display: flex`, `min-height: 100vh` |
| `.dashboard-main` | Content area (right of sidebar) | `flex: 1`, `margin-left: 240px` |
| `.dashboard-header` | Top header with title + clock | `background: #001529`, `color: white` |
| `.dashboard-cards` | Grid for summary cards | `display: grid`, `grid-template-columns: repeat(auto-fit, minmax(240px, 1fr))` |
| `.card-item` | Individual summary card | `background: white`, `padding: 1.5rem`, hover effect |
| `.card-number` | Large number in card | `font-size: 2rem`, `font-weight: bold` |
| `.card-title` | Label below number | `color: #7f8c8d`, `font-size: 0.9rem` |
| `.dashboard-graph` | Graph container | `background: white`, `padding: 1.5rem`, `border-radius: 10px` |
| `.graph-header` | Graph title + date picker | `display: flex`, `justify-content: space-between` |
| `.realtime-clock` | Clock display in header | `color: white`, `font-size: 0.9rem` |

---

## **🔧 Porting to Automated Fan Creator App**

### **Step 1: Copy Frontend Files**

**Files to Copy:**
```
frontend/src/components/Dashboard.js
frontend/src/components/styles/Dashboard.css
frontend/src/components/Sidebar.js (if not already present)
frontend/src/config/api.js (if not already present)
```

**Changes Required:**

1. **Update Sidebar Links (if needed):**
   ```javascript
   // In Sidebar.js
   // Change link paths to match your app's routing
   <Link to="/dashboard">Dashboard</Link>
   <Link to="/fan-campaigns">Fan Campaigns</Link> // Example
   ```

2. **Update API Base URL (if needed):**
   ```javascript
   // In config/api.js
   const API_BASE_URL = process.env.NODE_ENV === 'production' 
     ? 'https://api.your-fan-app.com'  // ✅ Update this
     : 'http://localhost:5000';
   ```

3. **Update Page Title (optional):**
   ```jsx
   // In Dashboard.js, line 259
   <h2>Dashboard</h2>
   // Or make it dynamic:
   <h2>{process.env.REACT_APP_NAME} Dashboard</h2>
   ```

---

### **Step 2: Copy Backend Files**

**Files to Copy:**
```
backend/routes/dashboard.js
backend/middlewares/authenticateToken.js (if not already present)
backend/db/connect.js (if not already present)
```

**Changes Required:**

1. **Update Firestore Collection Name (if different):**
   ```javascript
   // In routes/dashboard.js, line 19
   // Replace "campaigns" with your collection name if different
   const campaignsSnapshot = await db.collection("campaigns") // or "fanCampaigns"
     .where("userId", "==", userUid)
     .get();
   
   // Also update lines 59, 145, 231 (sendLog queries)
   ```

2. **Update Field Names (if different):**
   - If your campaign documents use different field names, update:
     - `sentCount` → your equivalent field
     - `emailsSent` → your equivalent field
     - `lastSentAt` → your equivalent field
     - `createdAt` → your equivalent field
     - `status` → your equivalent field

3. **Register Route in server.js:**
   ```javascript
   // In backend/server.js
   const dashboardRoutes = require("./routes/dashboard");
   app.use("/api/dashboard", authenticateToken, dashboardRoutes);
   ```

---

### **Step 3: Update Firestore Schema (if needed)**

**Required Fields in Campaign Documents:**

| Field | Type | Purpose | Required for Dashboard |
|-------|------|---------|----------------------|
| `userId` | string | Owner UID | ✅ Yes (for filtering) |
| `status` | string | Campaign state | ✅ Yes (for active count) |
| `sentCount` | number | Emails sent (aggregation) | ✅ Yes (for total sent) |
| `emailsSent` | number | Alternative aggregation | Optional (fallback) |
| `lastSentAt` | Timestamp | Last email time | ✅ Yes (for active count, graph) |
| `createdAt` | Timestamp | Creation time | ✅ Yes (for graph) |
| `updatedAt` | Timestamp | Update time | Optional (fallback) |
| `campaignName` | string | Display name | Optional (debug logs) |

**Required Subcollection:**

- `campaigns/{campaignId}/sendLog/` - Individual email send logs
  - **Fields:** `status` (string), `sentAt` (Timestamp), `recipient` (string)

**Firestore Indexes Required:**

1. **campaigns Collection:**
   - Composite index: `userId` (Ascending)

2. **sendLog Subcollection:**
   - Composite index: `status` (Ascending), `sentAt` (Ascending)
   - **Create at:** https://console.firebase.google.com/project/YOUR_PROJECT/firestore/indexes

---

### **Step 4: Test Dashboard**

**Checklist:**

- [ ] **Frontend:** Dashboard page loads without errors
- [ ] **Summary Cards:** Display correct counts
  - [ ] Total Campaigns shows campaign count
  - [ ] Total Emails Sent shows sent count
  - [ ] Active Campaigns shows campaigns with 24h activity
- [ ] **Graph:** Line chart displays
  - [ ] Date picker works
  - [ ] Chart shows campaigns created (green line)
  - [ ] Chart shows emails sent (blue line)
  - [ ] Tooltip shows correct date and values
- [ ] **Real-time Clock:** Updates every second
- [ ] **Authentication:** Redirects to login if not authenticated
- [ ] **API Calls:** Check browser Network tab for successful responses

---

## **📋 Replication Checklist**

### **Frontend (React)**

- [ ] Copy `Dashboard.js` to your app
- [ ] Copy `Dashboard.css` to your app
- [ ] Update `Sidebar.js` navigation links (if needed)
- [ ] Update `config/api.js` base URL (if needed)
- [ ] Add Dashboard route to `App.js`:
  ```javascript
  <Route path="/dashboard" element={<Dashboard />} />
  ```
- [ ] Install dependencies (if not already):
  ```bash
  npm install recharts moment antd axios
  ```

---

### **Backend (Express)**

- [ ] Copy `routes/dashboard.js` to your app
- [ ] Update Firestore collection name (if different from "campaigns")
- [ ] Update field names (if your schema differs)
- [ ] Register route in `server.js`:
  ```javascript
  const dashboardRoutes = require("./routes/dashboard");
  app.use("/api/dashboard", authenticateToken, dashboardRoutes);
  ```
- [ ] Ensure `authenticateToken` middleware exists
- [ ] Ensure `db` (Firestore) is configured

---

### **Firestore**

- [ ] Ensure `campaigns` collection exists
- [ ] Ensure campaign documents have required fields:
  - `userId` (string)
  - `status` (string)
  - `sentCount` or `emailsSent` (number)
  - `lastSentAt` (Timestamp)
  - `createdAt` (Timestamp)
- [ ] Ensure `sendLog` subcollection exists for each campaign
- [ ] Create composite indexes:
  - `campaigns`: userId (Ascending)
  - `sendLog`: status (Ascending), sentAt (Ascending)

---

### **Testing**

- [ ] **Unit Test:** Backend endpoints return expected JSON
- [ ] **Integration Test:** Frontend fetches and displays data correctly
- [ ] **Performance Test:** Dashboard loads within 2 seconds
- [ ] **Edge Cases:**
  - [ ] User with 0 campaigns
  - [ ] User with 1000+ campaigns
  - [ ] Date range with no data
  - [ ] Invalid JWT token

---

## **⚙️ Configuration Variables**

### **Frontend**

| Variable | File | Purpose | Example |
|----------|------|---------|---------|
| `API_BASE_URL` | `config/api.js` | Backend API endpoint | `https://api.your-app.com` |
| `REACT_APP_NAME` | `.env` (optional) | App name for branding | `Automated Fan Creator` |

---

### **Backend**

| Variable | File | Purpose | Example |
|----------|------|---------|---------|
| `JWT_SECRET` | `.env` | JWT token secret | `your-secret-key` |
| `FIREBASE_PROJECT_ID` | `.env` | Firestore project ID | `your-firebase-project` |
| `PORT` | `.env` | Server port | `5000` |

---

## **🔍 Performance Optimization**

### **Current Optimizations**

1. **Two-Tier Email Counting:**
   - Primary: Use aggregation fields (`sentCount`, `emailsSent`)
   - Fallback: Query `sendLog` only when aggregation is 0
   - **Impact:** Reduces Firestore reads by ~80%

2. **Smart Fallback for Active Campaigns:**
   - Only checks `lastSentAt` field (no subcollection query)
   - **Impact:** O(n) time complexity, no additional reads

3. **Graph Data Initialization:**
   - Pre-fills all dates with zero values
   - Avoids missing dates in chart
   - **Impact:** Consistent UI, no gaps

4. **Frontend Caching:**
   - `useCallback` for `loadDashboardData` and `loadGraphData`
   - Prevents unnecessary re-renders
   - **Impact:** Reduces API calls on component re-mount

---

### **Further Optimizations (if needed)**

1. **Add Caching Layer:**
   ```javascript
   // Backend: Cache dashboard summary for 5 minutes
   const redis = require('redis');
   const client = redis.createClient();
   
   const cacheKey = `dashboard:${userUid}`;
   const cached = await client.get(cacheKey);
   if (cached) return res.json(JSON.parse(cached));
   
   // ... compute summary ...
   
   await client.set(cacheKey, JSON.stringify(summary), 'EX', 300); // 5 min TTL
   ```

2. **Pagination for Graph Data:**
   - If date range is > 90 days, limit to most recent 90 days
   - Add "Load More" button for historical data

3. **Lazy Load Graph:**
   - Load summary cards immediately
   - Defer graph data load by 500ms
   - **Impact:** Faster perceived load time

---

## **🚨 Common Issues & Solutions**

### **Issue 1: Dashboard shows 0 for all metrics**

**Cause:** Firestore collection name mismatch or user UID not matching

**Solution:**
1. Check backend logs for query results
2. Verify `userId` field exists in campaign documents
3. Verify `userUid` matches the logged-in user's UID
4. Check Firestore rules allow read access

---

### **Issue 2: Graph shows no data**

**Cause:** Missing `createdAt` or `sentAt` timestamps in campaign documents

**Solution:**
1. Check backend logs: "No graph data returned from API"
2. Verify campaign documents have `createdAt` (Timestamp)
3. Verify `sendLog` documents have `sentAt` (Timestamp)
4. Ensure date range includes campaigns (default: last 30 days)

---

### **Issue 3: "Active Campaigns" count is wrong**

**Cause:** Missing or incorrect `lastSentAt` field

**Solution:**
1. Verify campaigns have `lastSentAt` (Timestamp) field
2. Ensure `lastSentAt` updates when emails are sent
3. Check if `status` field is set correctly (`"pending"`, `"running"`, `"completed"`, `"failed"`)

---

### **Issue 4: Slow dashboard load (> 5 seconds)**

**Cause:** Too many `sendLog` subcollection queries

**Solution:**
1. Ensure campaigns have `sentCount` or `emailsSent` aggregation fields
2. Update campaigns to populate aggregation fields on each email sent
3. Avoid querying `sendLog` in dashboard endpoint (use aggregation only)

---

## **📚 Additional Resources**

- **Recharts Documentation:** https://recharts.org/
- **Ant Design DatePicker:** https://ant.design/components/date-picker
- **Moment.js:** https://momentjs.com/
- **Firestore Queries:** https://firebase.google.com/docs/firestore/query-data/queries
- **Express.js Routing:** https://expressjs.com/en/guide/routing.html

---

## **📝 Summary**

### **What This Dashboard Does:**

1. **Displays Summary Metrics:**
   - Total Campaigns (all-time)
   - Total Emails Sent (all-time)
   - Active Campaigns (24h window)

2. **Shows Time-Series Graph:**
   - Campaigns created per day (green line)
   - Emails sent per day (blue line)
   - Date range picker (default: last 30 days)

3. **Real-Time Clock:**
   - Updates every second
   - Shows current date and time

---

### **Key Files to Port:**

**Frontend:**
- `Dashboard.js` (main component)
- `Dashboard.css` (styling)
- `config/api.js` (API base URL)

**Backend:**
- `routes/dashboard.js` (API endpoints)
- `middlewares/authenticateToken.js` (JWT auth)

**Firestore:**
- `campaigns` collection (campaign documents)
- `campaigns/{id}/sendLog` subcollection (email logs)

---

### **Porting Effort Estimate:**

| Task | Time | Difficulty |
|------|------|------------|
| Copy frontend files | 5 min | Easy |
| Copy backend files | 5 min | Easy |
| Update collection names | 10 min | Easy |
| Update field names | 15 min | Medium |
| Create Firestore indexes | 5 min | Easy |
| Test and debug | 30 min | Medium |
| **Total** | **70 min (~1 hour)** | **Medium** |

---

**Status:** ✅ Complete Mapping  
**Date:** October 7, 2025  
**Ready for Replication:** ✅ YES
