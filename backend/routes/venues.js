const express = require("express");
const router = express.Router();
const db = require("../db/connect");
const { body, validationResult } = require("express-validator");

// Corrected default cities to match UK venues
const defaultCities = [
  "London",
  "Manchester",
  "Birmingham",
  "Glasgow",
  "Liverpool",
  "Edinburgh",
  "Bristol",
  "Leeds",
  "Brighton",
  "Newcastle"
];

// Get all cities
router.get("/cities", async (req, res) => {
  try {
    console.log("Fetching cities...");
    const cities = new Set(defaultCities);
    
    const venuesSnapshot = await db.collection("venues")
      .select("city")
      .get();
    
    venuesSnapshot.forEach(doc => {
      const venue = doc.data();
      if (venue.city) {
        cities.add(venue.city);
      }
    });

    const sortedCities = Array.from(cities).sort();
    console.log("Available cities:", sortedCities);
    
    res.json({ cities: sortedCities });
  } catch (error) {
    console.error("Error fetching cities:", error);
    res.status(500).json({ error: "Failed to fetch cities" });
  }
});

// Get venues by city
// Get venues by city (returning only emails)
router.get("/by-city/:city", async (req, res) => {
  try {
    const { city } = req.params;
    console.log("Fetching venues for city:", city);

    const venuesSnapshot = await db.collection("venues")
      .where("city", "==", city)
      .get();

    // Only return emails
    const venueEmails = venuesSnapshot.docs
      .map(doc => doc.data().email)
      .filter(Boolean);

    console.log(`Found ${venueEmails.length} venue emails for ${city}`);
    res.json({ venues: venueEmails });
  } catch (error) {
    console.error("Error fetching venue emails:", error);
    res.status(500).json({ error: "Failed to fetch venue emails" });
  }
});

// Add a new venue
router.post("/", 
  body("name").notEmpty().trim(),
  body("email").isEmail().normalizeEmail(),
  body("city").notEmpty().trim(),
  async (req, res) => {
    const errors = validationResult(req);
    if (!errors.isEmpty()) {
      return res.status(400).json({ errors: errors.array() });
    }

    try {
      const { name, email, city, address = "", phone = "" } = req.body;
      
      const venueRef = await db.collection("venues").add({
        name,
        email,
        city,
        address,
        phone,
        createdAt: new Date()
      });

      res.status(201).json({
        id: venueRef.id,
        name,
        email,
        city,
        address,
        phone
      });
    } catch (error) {
      console.error("Error creating venue:", error);
      res.status(500).json({ error: "Failed to create venue" });
    }
});

module.exports = router;
