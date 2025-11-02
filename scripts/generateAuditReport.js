#!/usr/bin/env node

/**
 * COMPREHENSIVE AUDIT REPORT GENERATOR
 * 
 * Generates detailed markdown report comparing MEO vs AFC
 */

const fs = require('fs');
const path = require('path');

const auditData = JSON.parse(fs.readFileSync('./CODEBASE_AUDIT_RESULTS.json', 'utf8'));

const report = [];

function addSection(title, content = '') {
  report.push(`\n## ${title}\n`);
  if (content) report.push(content + '\n');
}

function addTable(headers, rows) {
  // Generate markdown table
  const headerRow = '| ' + headers.join(' | ') + ' |';
  const separatorRow = '| ' + headers.map(() => '---').join(' | ') + ' |';
  
  report.push(headerRow);
  report.push(separatorRow);
  
  rows.forEach(row => {
    report.push('| ' + row.join(' | ') + ' |');
  });
  report.push('');
}

// Title and metadata
report.push('# 🔍 BIDIRECTIONAL CODEBASE AUDIT');
report.push('## MEO (Musician Email Outreach) vs AFC (Automated Fan Creator)\n');
report.push(`**Generated**: ${new Date(auditData.timestamp).toLocaleString()}`);
report.push(`**Total Files Analyzed**: ${auditData.meo.backend.files.length + auditData.meo.frontend.files.length + auditData.afc.backend.files.length + auditData.afc.frontend.files.length}\n`);

// Executive Summary
addSection('📊 EXECUTIVE SUMMARY');

const meoTotal = auditData.meo.backend.totalLines + auditData.meo.frontend.totalLines;
const afcTotal = auditData.afc.backend.totalLines + auditData.afc.frontend.totalLines;
const commonBackend = auditData.backendComparison.common.length;
const commonFrontend = auditData.frontendComparison.common.length;

addTable(
  ['Metric', 'MEO', 'AFC', 'Difference'],
  [
    ['**Total Files**', auditData.meo.backend.files.length + auditData.meo.frontend.files.length, auditData.afc.backend.files.length + auditData.afc.frontend.files.length, (auditData.meo.backend.files.length + auditData.meo.frontend.files.length) - (auditData.afc.backend.files.length + auditData.afc.frontend.files.length)],
    ['**Total Lines**', meoTotal.toLocaleString(), afcTotal.toLocaleString(), (meoTotal - afcTotal).toLocaleString()],
    ['**Backend Files**', auditData.meo.backend.files.length, auditData.afc.backend.files.length, auditData.meo.backend.files.length - auditData.afc.backend.files.length],
    ['**Backend Lines**', auditData.meo.backend.totalLines.toLocaleString(), auditData.afc.backend.totalLines.toLocaleString(), (auditData.meo.backend.totalLines - auditData.afc.backend.totalLines).toLocaleString()],
    ['**Frontend Files**', auditData.meo.frontend.files.length, auditData.afc.frontend.files.length, auditData.meo.frontend.files.length - auditData.afc.frontend.files.length],
    ['**Frontend Lines**', auditData.meo.frontend.totalLines.toLocaleString(), auditData.afc.frontend.totalLines.toLocaleString(), (auditData.meo.frontend.totalLines - auditData.afc.frontend.totalLines).toLocaleString()],
  ]
);

// File Overlap Analysis
addSection('📁 FILE OVERLAP ANALYSIS');

addTable(
  ['Category', 'Count', 'Percentage'],
  [
    ['Common Backend Files', commonBackend, `${((commonBackend / Math.max(auditData.meo.backend.files.length, auditData.afc.backend.files.length)) * 100).toFixed(1)}%`],
    ['Common Frontend Files', commonFrontend, `${((commonFrontend / Math.max(auditData.meo.frontend.files.length, auditData.afc.frontend.files.length)) * 100).toFixed(1)}%`],
    ['MEO-Only Backend', auditData.backendComparison.meoOnly.length, `${((auditData.backendComparison.meoOnly.length / auditData.meo.backend.files.length) * 100).toFixed(1)}%`],
    ['MEO-Only Frontend', auditData.frontendComparison.meoOnly.length, `${((auditData.frontendComparison.meoOnly.length / auditData.meo.frontend.files.length) * 100).toFixed(1)}%`],
    ['AFC-Only Backend', auditData.backendComparison.afcOnly.length, `${((auditData.backendComparison.afcOnly.length / auditData.afc.backend.files.length) * 100).toFixed(1)}%`],
    ['AFC-Only Frontend', auditData.frontendComparison.afcOnly.length, `${((auditData.frontendComparison.afcOnly.length / auditData.afc.frontend.files.length) * 100).toFixed(1)}%`],
  ]
);

// Common Files Comparison (Backend)
addSection('🔄 COMMON BACKEND FILES — LINE COUNT COMPARISON');

const commonBackendSorted = auditData.backendComparison.common
  .sort((a, b) => Math.abs(b.meoLines - b.afcLines) - Math.abs(a.meoLines - a.afcLines))
  .slice(0, 20);

addTable(
  ['File', 'MEO Lines', 'AFC Lines', 'Difference', '% Diff'],
  commonBackendSorted.map(file => [
    file.path,
    file.meoLines,
    file.afcLines,
    file.meoLines - file.afcLines,
    `${(((file.meoLines - file.afcLines) / Math.max(file.meoLines, file.afcLines)) * 100).toFixed(1)}%`
  ])
);

// Common Files Comparison (Frontend)
addSection('🔄 COMMON FRONTEND FILES — LINE COUNT COMPARISON');

const commonFrontendSorted = auditData.frontendComparison.common
  .sort((a, b) => Math.abs(b.meoLines - b.afcLines) - Math.abs(a.meoLines - a.afcLines))
  .slice(0, 20);

addTable(
  ['File', 'MEO Lines', 'AFC Lines', 'Difference', '% Diff'],
  commonFrontendSorted.map(file => [
    file.path,
    file.meoLines,
    file.afcLines,
    file.meoLines - file.afcLines,
    `${(((file.meoLines - file.afcLines) / Math.max(file.meoLines, file.afcLines)) * 100).toFixed(1)}%`
  ])
);

// MEO-Only Files (Large ones)
addSection('📌 MEO-ONLY FILES (Potential Redundancy)');

const meoOnlyLarge = [
  ...auditData.backendComparison.meoOnly,
  ...auditData.frontendComparison.meoOnly
]
  .filter(f => f.lines > 100)
  .sort((a, b) => b.lines - a.lines)
  .slice(0, 30);

addTable(
  ['File', 'Lines', 'Type', 'Notes'],
  meoOnlyLarge.map(file => [
    file.path,
    file.lines,
    file.path.includes('backend') ? 'Backend' : 'Frontend',
    file.lines > 500 ? '🔴 Large' : file.lines > 300 ? '🟡 Medium' : '🟢 Small'
  ])
);

// AFC-Only Files (Large ones)
addSection('📌 AFC-ONLY FILES (Potential Missing Features)');

const afcOnlyLarge = [
  ...auditData.backendComparison.afcOnly,
  ...auditData.frontendComparison.afcOnly
]
  .filter(f => f.lines > 100)
  .sort((a, b) => b.lines - a.lines)
  .slice(0, 30);

addTable(
  ['File', 'Lines', 'Type', 'Notes'],
  afcOnlyLarge.map(file => [
    file.path,
    file.lines,
    file.path.includes('backend') ? 'Backend' : 'Frontend',
    file.lines > 500 ? '🔴 Large' : file.lines > 300 ? '🟡 Medium' : '🟢 Small'
  ])
);

// Redundancy Analysis
addSection('🗑️ REDUNDANCY ANALYSIS');

report.push('### Estimated Redundant Lines\n');

const meoOnlyLines = auditData.backendComparison.meoOnly.reduce((sum, f) => sum + f.lines, 0) +
                     auditData.frontendComparison.meoOnly.reduce((sum, f) => sum + f.lines, 0);

const afcOnlyLines = auditData.backendComparison.afcOnly.reduce((sum, f) => sum + f.lines, 0) +
                     auditData.frontendComparison.afcOnly.reduce((sum, f) => sum + f.lines, 0);

const commonDiff = auditData.backendComparison.common.reduce((sum, f) => sum + Math.abs(f.meoLines - f.afcLines), 0) +
                   auditData.frontendComparison.common.reduce((sum, f) => sum + Math.abs(f.meoLines - f.afcLines), 0);

addTable(
  ['Category', 'Lines', 'Percentage of MEO'],
  [
    ['MEO-Only Files (potentially redundant)', meoOnlyLines.toLocaleString(), `${((meoOnlyLines / meoTotal) * 100).toFixed(1)}%`],
    ['Line Count Differences in Common Files', commonDiff.toLocaleString(), `${((commonDiff / meoTotal) * 100).toFixed(1)}%`],
    ['**Estimated Total Redundancy**', (meoOnlyLines + commonDiff * 0.5).toLocaleString(), `${(((meoOnlyLines + commonDiff * 0.5) / meoTotal) * 100).toFixed(1)}%`],
  ]
);

// Write report
const outputPath = './CODEBASE_AUDIT_REPORT.md';
fs.writeFileSync(outputPath, report.join('\n'));

console.log(`\n✅ Comprehensive audit report generated: ${outputPath}\n`);
console.log(`📊 Total redundancy estimated: ${((meoOnlyLines + commonDiff * 0.5) / meoTotal * 100).toFixed(1)}% of MEO codebase`);
console.log(`📈 Potential line reduction: ${(meoOnlyLines + commonDiff * 0.5).toLocaleString()} lines\n`);

