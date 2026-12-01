import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const [browser, signingKey] = process.argv.slice(2);
if (!browser || !signingKey) {
  console.error('Usage: npm run pack:crx -- <Chromium executable> <existing signing key>');
  process.exit(1);
}
fs.accessSync(signingKey, fs.constants.R_OK);

const release = path.resolve('release');
const staging = fs.mkdtempSync(path.join(release, '.crx-'));
try {
  const extension = path.join(staging, 'extension');
  fs.cpSync('dist/extension', extension, { recursive: true });
  execFileSync(path.resolve(browser), [
    `--user-data-dir=${path.join(staging, 'profile')}`,
    `--pack-extension=${extension}`,
    `--pack-extension-key=${path.resolve(signingKey)}`,
  ], { stdio: 'inherit', windowsHide: true });

  const packed = `${extension}.crx`;
  if (fs.readFileSync(packed).subarray(0, 4).toString('ascii') !== 'Cr24') {
    throw new Error('Chromium did not produce a valid CRX header');
  }
  fs.renameSync(packed, path.join(release, 'anigamer-redesign.crx'));
  console.log('Packed release/anigamer-redesign.crx');
} finally {
  fs.rmSync(staging, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 });
}
