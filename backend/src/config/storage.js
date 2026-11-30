const fs = require('fs');
const path = require('path');
require('dotenv').config();

// Where uploaded files live. Locally that's the backend folder itself; on a host
// with one persistent disk (Railway), FILES_DIR points at that disk so uploads
// survive redeploys.
const backendRoot = path.join(__dirname, '../..');
const filesRoot = process.env.FILES_DIR ? path.resolve(process.env.FILES_DIR) : backendRoot;

function storageDirectory(name) {
  const directory = path.join(filesRoot, name);
  fs.mkdirSync(directory, { recursive: true });
  return directory;
}

// The official ELEVATE training-design PDFs ship with the code; copy them onto
// the disk the first time so topic modules can open them.
if (filesRoot !== backendRoot) {
  const bundled = path.join(backendRoot, 'module-resources');
  const target = storageDirectory('module-resources');
  for (const file of fs.readdirSync(bundled).filter((name) => /^elevate-phase-\d+\.pdf$/.test(name))) {
    if (!fs.existsSync(path.join(target, file))) fs.copyFileSync(path.join(bundled, file), path.join(target, file));
  }
}

module.exports = { storageDirectory };
