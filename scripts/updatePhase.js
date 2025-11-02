#!/usr/bin/env node

/**
 * PHASE VERSION TRACKING SCRIPT
 * 
 * Purpose: Track phase completion and history for the unified campaign data project
 * Usage: node scripts/updatePhase.js <phase> <status> [notes]
 * 
 * Example:
 *   node scripts/updatePhase.js 3 "complete" "All parity fixes applied and verified"
 *   node scripts/updatePhase.js 4 "in-progress" "Flags enabled for Dashboard"
 */

const fs = require('fs');
const path = require('path');

const PHASE_FILE = path.join(__dirname, '../PHASE_VERSION.json');

/**
 * Update phase status
 * @param {string|number} phase - Phase number (1-6A)
 * @param {string} status - Status: "pending", "in-progress", "complete", "blocked"
 * @param {string} notes - Optional notes about the phase
 */
function updatePhase(phase, status, notes = '') {
  // Read existing data or create new structure
  let data = { phases: {}, history: [] };
  
  if (fs.existsSync(PHASE_FILE)) {
    try {
      data = JSON.parse(fs.readFileSync(PHASE_FILE, 'utf8'));
    } catch (error) {
      console.warn('⚠️ Could not parse existing PHASE_VERSION.json, creating new');
    }
  }
  
  // Validate status
  const validStatuses = ['pending', 'in-progress', 'complete', 'blocked', 'partial'];
  if (!validStatuses.includes(status.toLowerCase())) {
    console.error(`❌ Invalid status: ${status}`);
    console.error(`   Valid options: ${validStatuses.join(', ')}`);
    process.exit(1);
  }
  
  // Create phase entry
  const entry = {
    phase: String(phase),
    status: status.toLowerCase(),
    timestamp: new Date().toISOString(),
    notes: notes
  };
  
  // Update phases object
  data.phases[String(phase)] = entry;
  
  // Add to history
  data.history.push(entry);
  
  // Write back to file
  fs.writeFileSync(PHASE_FILE, JSON.stringify(data, null, 2), 'utf8');
  
  console.log(`✅ Updated Phase ${phase} → ${status}`);
  if (notes) {
    console.log(`   Notes: ${notes}`);
  }
  console.log(`   File: ${PHASE_FILE}`);
}

/**
 * Display current phase status
 */
function displayStatus() {
  if (!fs.existsSync(PHASE_FILE)) {
    console.log('ℹ️  No phase tracking file found');
    console.log('   Run: node scripts/updatePhase.js <phase> <status> [notes]');
    return;
  }
  
  const data = JSON.parse(fs.readFileSync(PHASE_FILE, 'utf8'));
  
  console.log('\n📊 PHASE STATUS\n');
  console.log('═'.repeat(70));
  
  const phases = ['1', '2', '3', '4', '5', '6A'];
  phases.forEach(phase => {
    const entry = data.phases[phase];
    if (entry) {
      const icon = {
        'complete': '✅',
        'in-progress': '🔄',
        'pending': '⏳',
        'blocked': '❌',
        'partial': '⚠️'
      }[entry.status] || '❓';
      
      console.log(`${icon} Phase ${phase.padEnd(3)} | ${entry.status.toUpperCase().padEnd(15)} | ${entry.timestamp}`);
      if (entry.notes) {
        console.log(`   ${entry.notes}`);
      }
    } else {
      console.log(`⏳ Phase ${phase.padEnd(3)} | PENDING`);
    }
  });
  
  console.log('═'.repeat(70));
  
  // Show recent history
  if (data.history && data.history.length > 0) {
    console.log('\n📜 RECENT HISTORY (Last 5)\n');
    const recent = data.history.slice(-5);
    recent.forEach((entry, idx) => {
      const timestamp = new Date(entry.timestamp).toLocaleString();
      console.log(`${idx + 1}. Phase ${entry.phase}: ${entry.status} - ${timestamp}`);
      if (entry.notes) {
        console.log(`   ${entry.notes}`);
      }
    });
  }
  
  console.log();
}

// CLI execution
if (require.main === module) {
  const args = process.argv.slice(2);
  
  if (args.length === 0 || args[0] === 'status' || args[0] === '--status') {
    displayStatus();
  } else if (args.length >= 2) {
    const [phase, status, ...notesParts] = args;
    const notes = notesParts.join(' ');
    updatePhase(phase, status, notes);
  } else {
    console.log('Usage:');
    console.log('  node scripts/updatePhase.js <phase> <status> [notes]');
    console.log('  node scripts/updatePhase.js status');
    console.log();
    console.log('Examples:');
    console.log('  node scripts/updatePhase.js 3 complete "All parity fixes applied"');
    console.log('  node scripts/updatePhase.js 4 in-progress "Dashboard flag enabled"');
    console.log('  node scripts/updatePhase.js status');
    console.log();
    console.log('Valid statuses: pending, in-progress, complete, blocked, partial');
  }
}

module.exports = { updatePhase, displayStatus };

