#!/usr/bin/env node

/**
 * BIDIRECTIONAL CODEBASE AUDIT SCRIPT
 * 
 * Purpose: Compare MEO (Musician Email Outreach) vs AFC (Automated Fan Creator)
 * 
 * Analysis includes:
 * 1. File structure comparison
 * 2. Line count analysis
 * 3. Redundant/duplicate code detection
 * 4. Missing parity identification
 * 5. Refactor opportunities
 */

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const MEO_ROOT = process.cwd();
const AFC_ROOT = path.join(MEO_ROOT, '_ref/fan-creator-backend-main');

const results = {
  timestamp: new Date().toISOString(),
  meo: {
    backend: { files: 0, lines: 0, structure: {} },
    frontend: { files: 0, lines: 0, structure: {} }
  },
  afc: {
    backend: { files: 0, lines: 0, structure: {} },
    frontend: { files: 0, lines: 0, structure: {} }
  },
  comparison: {
    common: [],
    meoOnly: [],
    afcOnly: [],
    duplicates: []
  }
};

/**
 * Count lines in a file
 */
function countLines(filePath) {
  try {
    const content = fs.readFileSync(filePath, 'utf8');
    return content.split('\n').length;
  } catch (error) {
    return 0;
  }
}

/**
 * Recursively scan directory for JS/JSX files
 */
function scanDirectory(dir, baseDir, relativePath = '') {
  const result = { files: [], totalLines: 0, structure: {} };
  
  if (!fs.existsSync(dir)) {
    return result;
  }
  
  const items = fs.readdirSync(dir);
  
  for (const item of items) {
    // Skip node_modules, build, .git, etc.
    if (['node_modules', 'build', '.git', '.firebase', 'uploads'].includes(item)) {
      continue;
    }
    
    const fullPath = path.join(dir, item);
    const stats = fs.statSync(fullPath);
    const itemRelativePath = path.join(relativePath, item);
    
    if (stats.isDirectory()) {
      const subResult = scanDirectory(fullPath, baseDir, itemRelativePath);
      result.files.push(...subResult.files);
      result.totalLines += subResult.totalLines;
      result.structure[item] = subResult;
    } else if (stats.isFile() && (item.endsWith('.js') || item.endsWith('.jsx'))) {
      const lines = countLines(fullPath);
      result.files.push({
        name: item,
        path: itemRelativePath,
        lines: lines
      });
      result.totalLines += lines;
    }
  }
  
  return result;
}

/**
 * Analyze a codebase section
 */
function analyzeSection(rootDir, section) {
  const dir = path.join(rootDir, section);
  console.log(`  Scanning ${section}...`);
  return scanDirectory(dir, rootDir);
}

/**
 * Find common file paths
 */
function findCommonFiles(meoFiles, afcFiles) {
  const common = [];
  const meoOnly = [];
  const afcOnly = [];
  
  const meoSet = new Set(meoFiles.map(f => f.path));
  const afcSet = new Set(afcFiles.map(f => f.path));
  
  for (const file of meoFiles) {
    if (afcSet.has(file.path)) {
      const afcFile = afcFiles.find(f => f.path === file.path);
      common.push({
        path: file.path,
        meoLines: file.lines,
        afcLines: afcFile ? afcFile.lines : 0
      });
    } else {
      meoOnly.push(file);
    }
  }
  
  for (const file of afcFiles) {
    if (!meoSet.has(file.path)) {
      afcOnly.push(file);
    }
  }
  
  return { common, meoOnly, afcOnly };
}

/**
 * Main execution
 */
function main() {
  console.log('\n╔═══════════════════════════════════════════════════════════════╗');
  console.log('║  BIDIRECTIONAL CODEBASE AUDIT: MEO vs AFC                    ║');
  console.log('╚═══════════════════════════════════════════════════════════════╝\n');
  
  console.log(`MEO Root: ${MEO_ROOT}`);
  console.log(`AFC Root: ${AFC_ROOT}\n`);
  
  // Check if AFC exists
  if (!fs.existsSync(AFC_ROOT)) {
    console.error(`❌ AFC directory not found at: ${AFC_ROOT}`);
    process.exit(1);
  }
  
  // Scan MEO
  console.log('📊 Scanning MEO (Musician Email Outreach)...');
  results.meo.backend = analyzeSection(MEO_ROOT, 'backend');
  results.meo.frontend = analyzeSection(MEO_ROOT, 'frontend');
  
  // Scan AFC
  console.log('\n📊 Scanning AFC (Automated Fan Creator)...');
  results.afc.backend = analyzeSection(AFC_ROOT, 'backend');
  results.afc.frontend = analyzeSection(AFC_ROOT, 'frontend');
  
  // Compare backend files
  console.log('\n🔍 Comparing backend files...');
  const backendComparison = findCommonFiles(
    results.meo.backend.files,
    results.afc.backend.files
  );
  
  // Compare frontend files
  console.log('🔍 Comparing frontend files...');
  const frontendComparison = findCommonFiles(
    results.meo.frontend.files,
    results.afc.frontend.files
  );
  
  // Generate report
  console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');
  console.log('📊 SUMMARY\n');
  
  console.log('MEO (Musician Email Outreach):');
  console.log(`  Backend:  ${results.meo.backend.files.length} files, ${results.meo.backend.totalLines.toLocaleString()} lines`);
  console.log(`  Frontend: ${results.meo.frontend.files.length} files, ${results.meo.frontend.totalLines.toLocaleString()} lines`);
  console.log(`  Total:    ${results.meo.backend.files.length + results.meo.frontend.files.length} files, ${(results.meo.backend.totalLines + results.meo.frontend.totalLines).toLocaleString()} lines`);
  
  console.log('\nAFC (Automated Fan Creator):');
  console.log(`  Backend:  ${results.afc.backend.files.length} files, ${results.afc.backend.totalLines.toLocaleString()} lines`);
  console.log(`  Frontend: ${results.afc.frontend.files.length} files, ${results.afc.frontend.totalLines.toLocaleString()} lines`);
  console.log(`  Total:    ${results.afc.backend.files.length + results.afc.frontend.files.length} files, ${(results.afc.backend.totalLines + results.afc.frontend.totalLines).toLocaleString()} lines`);
  
  console.log('\nFile Comparison:');
  console.log(`  Common backend files:  ${backendComparison.common.length}`);
  console.log(`  Common frontend files: ${frontendComparison.common.length}`);
  console.log(`  MEO-only backend:      ${backendComparison.meoOnly.length}`);
  console.log(`  MEO-only frontend:     ${frontendComparison.meoOnly.length}`);
  console.log(`  AFC-only backend:      ${backendComparison.afcOnly.length}`);
  console.log(`  AFC-only frontend:     ${frontendComparison.afcOnly.length}`);
  
  // Save detailed results
  const outputPath = './CODEBASE_AUDIT_RESULTS.json';
  const detailedResults = {
    ...results,
    backendComparison,
    frontendComparison
  };
  
  fs.writeFileSync(outputPath, JSON.stringify(detailedResults, null, 2));
  console.log(`\n📄 Detailed results saved to: ${outputPath}`);
  
  console.log('\n✅ Audit complete!\n');
}

// Run
try {
  main();
} catch (error) {
  console.error('\n❌ Error during audit:', error.message);
  console.error(error.stack);
  process.exit(1);
}

