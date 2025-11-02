# Phase 6A: Unified Analytics Layer — Implementation Plan

**Projects**: MEO + AFC (Cross-App Analytics)  
**Date**: October 23, 2025  
**Status**: 📋 **PLANNING**  
**Objective**: Create shared analytics schema and aggregation service

---

## 🎯 Executive Summary

**Goal**: Implement a unified analytics layer across MEO and AFC using Firestore

**Key Features**:
- ✅ Shared `/analytics` collection structure
- ✅ Real-time campaign performance metrics
- ✅ Daily quota usage tracking
- ✅ Gmail account performance analytics
- ✅ Automated aggregation from `/sendLog`

**Benefits**:
- 📊 Consistent analytics across both apps
- ⚡ Faster queries (pre-aggregated data)
- 💰 Lower Firestore costs (fewer document reads)
- 📈 Real-time dashboard updates
- 🔍 Historical trend analysis

---

## 📊 Analytics Schema Design

### Firestore Structure

```
/analytics
  /{campaignId}                    // Document per campaign
    - totalSent: number            // Total emails sent
    - totalDelivered: number       // Successfully delivered
    - totalBounced: number         // Bounced emails
    - totalOpened: number          // Email opens (if tracking enabled)
    - totalClicked: number         // Link clicks (if tracking enabled)
    - openRate: number             // Calculated: opened / delivered
    - clickRate: number            // Calculated: clicked / delivered
    - bounceRate: number           // Calculated: bounced / sent
    
    - gmailAccount: string         // Primary sending account
    - gmailAccounts: array         // All accounts used (if multiple)
    
    - dailyQuotaUsed: object       // Per-day breakdown
      {
        "2025-10-23": {
          sent: 50,
          quotaLimit: 500,
          percentUsed: 10
        },
        "2025-10-24": { ... }
      }
    
    - hourlyStats: object          // Per-hour breakdown (last 24h)
      {
        "2025-10-23T10": { sent: 5, delivered: 5, bounced: 0 },
        "2025-10-23T11": { sent: 8, delivered: 7, bounced: 1 }
      }
    
    - recipientStats: object       // Recipient analytics
      {
        totalRecipients: 100,
        successfulSends: 95,
        failedSends: 5,
        averagePerRecipient: 1.0
      }
    
    - performance: object          // Performance metrics
      {
        averageSendTime: 1.2,      // seconds per email
        totalDuration: 120,         // total campaign duration (seconds)
        emailsPerMinute: 30
      }
    
    - timestamps: object           // Timestamp tracking
      {
        firstSent: timestamp,
        lastSent: timestamp,
        lastUpdated: timestamp,
        createdAt: timestamp
      }
    
    - metadata: object             // Campaign metadata
      {
        campaignName: string,
        campaignType: string,      // "manual" | "automated"
        status: string,            // "pending" | "running" | "completed"
        userId: string,
        userEmail: string
      }

/analytics/aggregates             // Global aggregates
  /daily/{date}                   // Per-day aggregates
    - totalCampaigns: number
    - totalEmailsSent: number
    - totalDelivered: number
    - totalBounced: number
    - activeUsers: number
    - quotaUtilization: number    // Average across all users
    
  /monthly/{month}                // Per-month aggregates
    - totalCampaigns: number
    - totalEmailsSent: number
    - totalUsers: number
    - topSenders: array           // Top 10 senders by volume

/analytics/users                  // Per-user aggregates
  /{userId}
    - totalCampaigns: number
    - totalEmailsSent: number
    - averageOpenRate: number
    - averageClickRate: number
    - quotaUsage: object          // Daily breakdown
    - gmailAccounts: array        // All linked accounts
    - lastActive: timestamp
```

---

## 🔄 Data Flow Diagram

```
┌─────────────────┐
│  Campaign Run   │
│  (Email Sent)   │
└────────┬────────┘
         │
         ▼
┌─────────────────┐
│   /sendLog      │  ◄─── Raw event logs (immutable)
│   /{logId}      │       - One document per email sent
│   - recipient   │       - Timestamp, status, metadata
│   - status      │
│   - timestamp   │
└────────┬────────┘
         │
         │ (Aggregation Service)
         │ Runs every: 5 minutes (active campaigns)
         │             1 hour (completed campaigns)
         │
         ▼
┌─────────────────┐
│  /analytics     │  ◄─── Aggregated metrics (mutable)
│  /{campaignId}  │       - Pre-calculated stats
│  - totalSent    │       - Fast reads for dashboards
│  - openRate     │
│  - quotaUsed    │
└────────┬────────┘
         │
         │ (Query Layer)
         │ Dashboard / Analytics pages
         │
         ▼
┌─────────────────┐
│  Frontend UI    │  ◄─── Display to user
│  - Dashboard    │       - Real-time updates
│  - Analytics    │       - Historical trends
│  - Reports      │
└─────────────────┘
```

---

## ⚙️ Aggregation Service

### Service Architecture

**File**: `backend/services/analyticsService.js`

**Responsibilities**:
1. Read from `/sendLog` collection
2. Aggregate metrics per campaign
3. Write to `/analytics` collection
4. Calculate derived metrics (rates, averages)
5. Update user-level aggregates
6. Update global aggregates

**Sync Frequency**:
- **Active Campaigns**: Every 5 minutes (real-time updates)
- **Completed Campaigns**: Every 1 hour (historical data)
- **User Aggregates**: Every 1 hour
- **Global Aggregates**: Daily at midnight

---

### Core Functions

#### 1. `aggregateCampaignAnalytics(campaignId)`

**Purpose**: Aggregate all sendLog entries for a campaign

**Algorithm**:
```javascript
async function aggregateCampaignAnalytics(campaignId) {
  // 1. Query all sendLog entries for this campaign
  const sendLogs = await db.collection('sendLog')
    .where('campaignId', '==', campaignId)
    .get();

  // 2. Initialize counters
  const stats = {
    totalSent: 0,
    totalDelivered: 0,
    totalBounced: 0,
    totalOpened: 0,
    totalClicked: 0,
    dailyQuotaUsed: {},
    hourlyStats: {},
    gmailAccounts: new Set(),
    timestamps: {
      firstSent: null,
      lastSent: null
    }
  };

  // 3. Iterate through logs and aggregate
  sendLogs.forEach(log => {
    const data = log.data();
    
    // Count by status
    stats.totalSent++;
    if (data.status === 'sent') stats.totalDelivered++;
    if (data.status === 'bounced') stats.totalBounced++;
    if (data.opened) stats.totalOpened++;
    if (data.clicked) stats.totalClicked++;
    
    // Track Gmail accounts
    stats.gmailAccounts.add(data.gmailAccount);
    
    // Daily quota
    const date = data.timestamp.toDate().toISOString().split('T')[0];
    if (!stats.dailyQuotaUsed[date]) {
      stats.dailyQuotaUsed[date] = { sent: 0 };
    }
    stats.dailyQuotaUsed[date].sent++;
    
    // Hourly stats
    const hour = data.timestamp.toDate().toISOString().substring(0, 13);
    if (!stats.hourlyStats[hour]) {
      stats.hourlyStats[hour] = { sent: 0, delivered: 0, bounced: 0 };
    }
    stats.hourlyStats[hour].sent++;
    if (data.status === 'sent') stats.hourlyStats[hour].delivered++;
    if (data.status === 'bounced') stats.hourlyStats[hour].bounced++;
    
    // Timestamps
    const timestamp = data.timestamp.toDate();
    if (!stats.timestamps.firstSent || timestamp < stats.timestamps.firstSent) {
      stats.timestamps.firstSent = timestamp;
    }
    if (!stats.timestamps.lastSent || timestamp > stats.timestamps.lastSent) {
      stats.timestamps.lastSent = timestamp;
    }
  });

  // 4. Calculate derived metrics
  stats.openRate = stats.totalDelivered > 0 
    ? (stats.totalOpened / stats.totalDelivered) * 100 
    : 0;
  stats.clickRate = stats.totalDelivered > 0 
    ? (stats.totalClicked / stats.totalDelivered) * 100 
    : 0;
  stats.bounceRate = stats.totalSent > 0 
    ? (stats.totalBounced / stats.totalSent) * 100 
    : 0;

  // 5. Convert Set to Array
  stats.gmailAccounts = Array.from(stats.gmailAccounts);

  // 6. Add metadata
  stats.lastUpdated = admin.firestore.FieldValue.serverTimestamp();

  // 7. Write to /analytics/{campaignId}
  await db.collection('analytics').doc(campaignId).set(stats, { merge: true });

  return stats;
}
```

**Performance**:
- **Read Cost**: 1 read per sendLog entry
- **Write Cost**: 1 write per campaign
- **Optimization**: Batch reads, incremental updates

---

#### 2. `incrementalUpdate(campaignId, newSendLog)`

**Purpose**: Update analytics incrementally (real-time)

**Algorithm**:
```javascript
async function incrementalUpdate(campaignId, newSendLog) {
  const analyticsRef = db.collection('analytics').doc(campaignId);
  
  // Atomic increment
  await analyticsRef.update({
    totalSent: admin.firestore.FieldValue.increment(1),
    [`dailyQuotaUsed.${date}.sent`]: admin.firestore.FieldValue.increment(1),
    lastUpdated: admin.firestore.FieldValue.serverTimestamp()
  });
}
```

**Performance**:
- **Read Cost**: 0 (atomic operation)
- **Write Cost**: 1 write per email sent
- **Real-time**: Updates immediately after send

---

#### 3. `aggregateUserAnalytics(userId)`

**Purpose**: Aggregate all campaigns for a user

**Algorithm**:
```javascript
async function aggregateUserAnalytics(userId) {
  // 1. Query all campaigns for user
  const campaigns = await db.collection('campaigns')
    .where('userId', '==', userId)
    .get();

  // 2. Sum across all campaigns
  let totalSent = 0;
  let totalDelivered = 0;
  let totalOpened = 0;
  
  for (const campaign of campaigns.docs) {
    const analytics = await db.collection('analytics').doc(campaign.id).get();
    if (analytics.exists) {
      const data = analytics.data();
      totalSent += data.totalSent || 0;
      totalDelivered += data.totalDelivered || 0;
      totalOpened += data.totalOpened || 0;
    }
  }

  // 3. Calculate user-level metrics
  const userStats = {
    totalCampaigns: campaigns.size,
    totalEmailsSent: totalSent,
    averageOpenRate: totalDelivered > 0 
      ? (totalOpened / totalDelivered) * 100 
      : 0,
    lastUpdated: admin.firestore.FieldValue.serverTimestamp()
  };

  // 4. Write to /analytics/users/{userId}
  await db.collection('analytics').doc('users').collection(userId).doc('summary').set(userStats);

  return userStats;
}
```

---

#### 4. `aggregateGlobalStats(date)`

**Purpose**: Calculate platform-wide metrics

**Algorithm**:
```javascript
async function aggregateGlobalStats(date) {
  // 1. Query all analytics for the day
  const startOfDay = new Date(date);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(date);
  endOfDay.setHours(23, 59, 59, 999);

  const analytics = await db.collection('analytics')
    .where('timestamps.lastSent', '>=', startOfDay)
    .where('timestamps.lastSent', '<=', endOfDay)
    .get();

  // 2. Aggregate
  let totalCampaigns = 0;
  let totalEmailsSent = 0;
  const activeUsers = new Set();

  analytics.forEach(doc => {
    const data = doc.data();
    totalCampaigns++;
    totalEmailsSent += data.totalSent || 0;
    if (data.metadata?.userId) {
      activeUsers.add(data.metadata.userId);
    }
  });

  // 3. Write to /analytics/aggregates/daily/{date}
  const dateStr = date.toISOString().split('T')[0];
  await db.collection('analytics').doc('aggregates').collection('daily').doc(dateStr).set({
    totalCampaigns,
    totalEmailsSent,
    activeUsers: activeUsers.size,
    date: dateStr,
    updatedAt: admin.firestore.FieldValue.serverTimestamp()
  });

  return { totalCampaigns, totalEmailsSent, activeUsers: activeUsers.size };
}
```

---

## 🔒 Firestore Security Rules

### Analytics Collection Rules

```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    
    // Analytics - Campaign-level
    match /analytics/{campaignId} {
      // Users can read their own campaign analytics
      allow read: if request.auth != null 
        && get(/databases/$(database)/documents/campaigns/$(campaignId)).data.userId == request.auth.uid;
      
      // Only backend service can write (via Admin SDK)
      allow write: if false;
    }
    
    // Analytics - User-level aggregates
    match /analytics/users/{userId}/{document=**} {
      // Users can read their own aggregates
      allow read: if request.auth != null && request.auth.uid == userId;
      
      // Only backend service can write
      allow write: if false;
    }
    
    // Analytics - Global aggregates
    match /analytics/aggregates/{document=**} {
      // Anyone authenticated can read global stats
      allow read: if request.auth != null;
      
      // Only backend service can write
      allow write: if false;
    }
    
    // SendLog - Immutable event logs
    match /sendLog/{logId} {
      // Users can read their own send logs
      allow read: if request.auth != null 
        && resource.data.userId == request.auth.uid;
      
      // Only backend can write (append-only)
      allow create: if false;
      allow update: if false;
      allow delete: if false;
    }
  }
}
```

**Key Security Features**:
- ✅ Users can only read their own analytics
- ✅ Only backend (Admin SDK) can write analytics
- ✅ SendLog is immutable (no updates/deletes)
- ✅ Global aggregates readable by all authenticated users

---

## 📡 API Endpoints

### New Analytics Endpoints

#### 1. GET `/api/analytics/campaign/:campaignId`

**Purpose**: Get analytics for a specific campaign

**Response**:
```json
{
  "campaignId": "abc123",
  "totalSent": 150,
  "totalDelivered": 145,
  "totalBounced": 5,
  "openRate": 45.5,
  "clickRate": 12.3,
  "bounceRate": 3.3,
  "dailyQuotaUsed": {
    "2025-10-23": { "sent": 50, "quotaLimit": 500, "percentUsed": 10 },
    "2025-10-24": { "sent": 100, "quotaLimit": 500, "percentUsed": 20 }
  },
  "timestamps": {
    "firstSent": "2025-10-23T10:00:00Z",
    "lastSent": "2025-10-24T15:30:00Z",
    "lastUpdated": "2025-10-24T15:35:00Z"
  }
}
```

---

#### 2. GET `/api/analytics/user/:userId`

**Purpose**: Get aggregated analytics for a user

**Response**:
```json
{
  "userId": "user123",
  "totalCampaigns": 25,
  "totalEmailsSent": 3500,
  "averageOpenRate": 42.5,
  "averageClickRate": 15.2,
  "quotaUsage": {
    "2025-10-23": 150,
    "2025-10-24": 200
  },
  "lastUpdated": "2025-10-24T15:35:00Z"
}
```

---

#### 3. GET `/api/analytics/dashboard`

**Purpose**: Get dashboard summary (user-specific)

**Response**:
```json
{
  "overview": {
    "totalCampaigns": 25,
    "activeCampaigns": 3,
    "totalEmailsSent": 3500,
    "last30Days": 1200
  },
  "recentCampaigns": [
    {
      "campaignId": "abc123",
      "name": "October Newsletter",
      "totalSent": 150,
      "openRate": 45.5,
      "status": "completed"
    }
  ],
  "quotaUsage": {
    "today": 50,
    "todayLimit": 500,
    "percentUsed": 10
  }
}
```

---

#### 4. GET `/api/analytics/global`

**Purpose**: Get platform-wide analytics (admin only)

**Response**:
```json
{
  "today": {
    "totalCampaigns": 150,
    "totalEmailsSent": 25000,
    "activeUsers": 85
  },
  "thisMonth": {
    "totalCampaigns": 3500,
    "totalEmailsSent": 580000,
    "totalUsers": 320
  }
}
```

---

## 🔄 Sync Strategy

### Sync Frequency

| Data Type | Frequency | Trigger | Priority |
|-----------|-----------|---------|----------|
| **Active Campaign** | 5 minutes | Scheduled job | HIGH |
| **Completed Campaign** | 1 hour | Scheduled job | MEDIUM |
| **Real-time (Incremental)** | Immediate | On email sent | HIGHEST |
| **User Aggregates** | 1 hour | Scheduled job | MEDIUM |
| **Global Aggregates** | Daily (midnight) | Scheduled job | LOW |

### Scheduled Jobs (Cloud Functions)

**File**: `backend/functions/scheduledAnalytics.js`

```javascript
const functions = require('firebase-functions');
const { aggregateCampaignAnalytics, aggregateUserAnalytics, aggregateGlobalStats } = require('../services/analyticsService');

// Every 5 minutes - Active campaigns
exports.syncActiveCampaigns = functions.pubsub.schedule('every 5 minutes').onRun(async (context) => {
  const activeCampaigns = await db.collection('campaigns')
    .where('status', '==', 'running')
    .get();

  for (const campaign of activeCampaigns.docs) {
    await aggregateCampaignAnalytics(campaign.id);
  }

  console.log(`Synced ${activeCampaigns.size} active campaigns`);
});

// Every hour - Completed campaigns
exports.syncCompletedCampaigns = functions.pubsub.schedule('every 1 hours').onRun(async (context) => {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  const recentCampaigns = await db.collection('campaigns')
    .where('status', 'in', ['completed', 'paused'])
    .where('lastSent', '>=', yesterday)
    .get();

  for (const campaign of recentCampaigns.docs) {
    await aggregateCampaignAnalytics(campaign.id);
  }

  console.log(`Synced ${recentCampaigns.size} completed campaigns`);
});

// Daily at midnight - Global stats
exports.syncGlobalStats = functions.pubsub.schedule('0 0 * * *').timeZone('America/New_York').onRun(async (context) => {
  const yesterday = new Date();
  yesterday.setDate(yesterday.getDate() - 1);

  await aggregateGlobalStats(yesterday);

  console.log(`Synced global stats for ${yesterday.toISOString()}`);
});
```

---

## 📊 Frontend Integration

### React Query Hooks

**File**: `frontend/src/hooks/useAnalytics.js`

```javascript
import { useQuery } from '@tanstack/react-query';
import axiosInstance from '../utils/axios';

// Hook: Campaign analytics
export const useCampaignAnalytics = (campaignId) => {
  return useQuery({
    queryKey: ['analytics', 'campaign', campaignId],
    queryFn: async () => {
      const res = await axiosInstance.get(`/api/analytics/campaign/${campaignId}`);
      return res.data;
    },
    enabled: !!campaignId,
    staleTime: 5 * 60 * 1000, // 5 minutes
    refetchInterval: 5 * 60 * 1000 // Auto-refresh every 5 minutes
  });
};

// Hook: User analytics
export const useUserAnalytics = (userId) => {
  return useQuery({
    queryKey: ['analytics', 'user', userId],
    queryFn: async () => {
      const res = await axiosInstance.get(`/api/analytics/user/${userId}`);
      return res.data;
    },
    enabled: !!userId,
    staleTime: 60 * 60 * 1000, // 1 hour
    refetchInterval: 60 * 60 * 1000 // Auto-refresh every hour
  });
};

// Hook: Dashboard summary
export const useDashboardAnalytics = () => {
  return useQuery({
    queryKey: ['analytics', 'dashboard'],
    queryFn: async () => {
      const res = await axiosInstance.get('/api/analytics/dashboard');
      return res.data;
    },
    staleTime: 5 * 60 * 1000, // 5 minutes
    refetchInterval: 5 * 60 * 1000 // Auto-refresh every 5 minutes
  });
};
```

---

## 🎯 Implementation Roadmap

### Phase 6A1: Schema & Service (Week 1)

**Tasks**:
1. Create `/analytics` collection structure in Firestore
2. Implement `analyticsService.js` with core functions
3. Add Firestore security rules
4. Deploy to staging

**Deliverables**:
- `backend/services/analyticsService.js` (~400 lines)
- Firestore rules update
- Unit tests

**Testing**:
- Manual aggregation for sample campaign
- Verify incremental updates
- Check security rules

---

### Phase 6A2: API Endpoints (Week 1)

**Tasks**:
1. Create `/api/analytics` routes
2. Implement GET endpoints (campaign, user, dashboard, global)
3. Add authentication middleware
4. Deploy to staging

**Deliverables**:
- `backend/routes/analytics.js` (~300 lines)
- API tests

**Testing**:
- Postman/curl tests for all endpoints
- Load testing (100 concurrent requests)

---

### Phase 6A3: Scheduled Jobs (Week 2)

**Tasks**:
1. Implement Cloud Functions for scheduled aggregation
2. Configure Cloud Scheduler
3. Add monitoring and alerting
4. Deploy to production

**Deliverables**:
- `backend/functions/scheduledAnalytics.js` (~200 lines)
- Cloud Scheduler configuration

**Testing**:
- Manual trigger of scheduled functions
- Verify aggregation runs correctly
- Monitor logs for errors

---

### Phase 6A4: Frontend Integration (Week 2)

**Tasks**:
1. Create React Query hooks for analytics
2. Update Dashboard to use analytics API
3. Update Analytics page to use analytics API
4. Add real-time updates

**Deliverables**:
- `frontend/src/hooks/useAnalytics.js` (~150 lines)
- Dashboard updates
- Analytics page updates

**Testing**:
- End-to-end testing
- Performance testing
- User acceptance testing

---

## 📈 Performance Optimization

### Caching Strategy

**Frontend** (React Query):
- Campaign analytics: 5-minute stale time
- User analytics: 1-hour stale time
- Dashboard: 5-minute stale time
- Auto-refresh for active campaigns

**Backend** (Firestore):
- Read from `/analytics` (pre-aggregated)
- Avoid querying `/sendLog` directly
- Use Firestore caching (1-hour TTL)

**Expected Performance**:
- **Read Cost**: -90% (pre-aggregated vs raw logs)
- **Response Time**: <100ms (vs 1-2s for raw aggregation)
- **Real-time Updates**: 5-minute latency (acceptable)

---

## 💰 Cost Analysis

### Firestore Costs

**Before Analytics Layer**:
- Dashboard query: 100 sendLog reads per campaign
- 10 campaigns: 1,000 reads per page load
- 1,000 page loads/month: 1,000,000 reads/month
- **Cost**: $0.36/month ($0.36 per million reads)

**After Analytics Layer**:
- Dashboard query: 1 analytics read per campaign
- 10 campaigns: 10 reads per page load
- 1,000 page loads/month: 10,000 reads/month
- Aggregation: 10,000 writes/month
- **Cost**: $0.004 (reads) + $0.018 (writes) = $0.022/month

**Savings**: $0.34/month per 1,000 page loads (**-94%**)

---

## ✅ Success Criteria

### Phase 6A Success Metrics

**Functional**:
- [x] Analytics schema designed
- [ ] Service implemented and tested
- [ ] API endpoints deployed
- [ ] Scheduled jobs running
- [ ] Frontend integrated

**Performance**:
- [ ] Dashboard load time < 500ms
- [ ] Analytics query time < 100ms
- [ ] Real-time updates within 5 minutes
- [ ] 99.9% uptime for scheduled jobs

**Cost**:
- [ ] Firestore read cost reduced by 90%
- [ ] Total analytics cost < $1/month (1,000 users)

---

## 🛡️ Safety & Rollback

### Safety Measures

**Development**:
- ✅ All changes in separate branch: `phase6a-analytics`
- ✅ Staging deployment first
- ✅ A/B testing (10% of users)
- ✅ Gradual rollout (10% → 50% → 100%)

**Monitoring**:
- ✅ Error tracking (Sentry)
- ✅ Performance monitoring (Firebase Performance)
- ✅ Cost monitoring (Firestore usage)
- ✅ Alerting (PagerDuty/email)

**Rollback Plan**:
1. Disable scheduled jobs (Cloud Scheduler)
2. Revert frontend to legacy analytics
3. Delete `/analytics` collection (if needed)
4. Git revert all Phase 6A commits

---

## 🎯 Cross-App Parity

### MEO + AFC Analytics

**Shared Schema**: ✅ Both apps use identical `/analytics` structure  
**Shared Service**: ✅ Both apps use same `analyticsService.js`  
**Shared API**: ✅ Both apps use same `/api/analytics` endpoints  
**Shared Rules**: ✅ Both apps use same Firestore security rules

**Benefits**:
- 📊 Consistent analytics across platforms
- 🔄 Easy to compare MEO vs AFC performance
- 💰 Single analytics infrastructure
- 🚀 Faster implementation (shared code)

---

## 📝 Next Steps

### After This Document

1. **Review & Approve**: User reviews this plan
2. **Implement Service**: Build `analyticsService.js`
3. **Deploy to Staging**: Test in isolated environment
4. **Frontend Integration**: Update Dashboard/Analytics
5. **Production Deployment**: Gradual rollout

---

**Phase 6A: Unified Analytics Layer — PLANNING COMPLETE ✅**

**Status**: 📋 Ready for implementation  
**Estimated Time**: 2 weeks  
**Risk Level**: LOW (read-only analytics layer)  
**Next Action**: User approval + service implementation


