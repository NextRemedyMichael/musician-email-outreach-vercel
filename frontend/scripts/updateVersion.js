const fs = require('fs');
const path = require('path');
const filePath = path.join(__dirname, '../src/config/appVersion.js');
const version = '6.1.0';
const buildId = Math.random().toString(36).substring(2, 10);
const content = `export const APP_VERSION = '${version}';\nexport const BUILD_ID = '${buildId}';\nexport const BUILD_DATE = '${new Date().toISOString()}';\n`;
fs.writeFileSync(filePath, content);
console.log(`✅ Updated build version: ${version} (${buildId})`);

