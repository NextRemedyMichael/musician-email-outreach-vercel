const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const bodyParser = require('body-parser');
const session = require('express-session');
require('dotenv').config();

const app = express();

// ✅ CORS configuration - support multiple production domains + development
const allowedOrigins = [
  'http://localhost:3000',                     // Development
  'https://app.venues.nextremedy.net',         // Production frontend
  'https://api.venues.nextremedy.net',         // Production API (self-reference)
  'https://venues.nextremedy.net',             // Additional production domain
  process.env.FRONTEND_URL                     // Environment override
].filter(Boolean);  // Remove undefined values

console.log('🔒 CORS: Allowed origins:', allowedOrigins);

app.use(cors({
  origin: allowedOrigins,
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS', 'PATCH'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'Accept']
}));

// ✅ Handle OPTIONS preflight requests explicitly
app.options('*', cors());

// Security middleware
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: false
}));

// Body parser middleware
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// Session middleware
app.use(session({
  secret: process.env.SESSION_SECRET || 'your-secret-key',
  resave: false,
  saveUninitialized: false,
  cookie: {
    secure: process.env.NODE_ENV === 'production',
    httpOnly: true,
    maxAge: 24 * 60 * 60 * 1000 // 24 hours
  }
}));

// Routes
const emailCampaignsRouter = require('./routes/emailCampaigns');
app.use('/api/emailCampaigns', emailCampaignsRouter);

const subscribeRouter = require('./routes/subscribepage');
const paymentRouter = require('./routes/paymentPage');

app.use('/api/subscribe', subscribeRouter);
app.use('/api/payment', paymentRouter);

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Error:', err);
  res.status(err.status || 500).json({
    error: err.message || 'Something went wrong!',
    details: process.env.NODE_ENV === 'development' ? err.stack : undefined
  });
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});

module.exports = app;
