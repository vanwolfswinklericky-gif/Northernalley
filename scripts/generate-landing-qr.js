// Generates the QR codes shown on the landing page (public/qr-*.svg).
// Usage: node scripts/generate-landing-qr.js
// Update the URLs below once the store listings are live, then re-run.
const fs = require('fs');
const path = require('path');
const QRCode = require('qrcode');

const TARGETS = {
  'qr-ios.svg': 'https://apps.apple.com/app/northernalley/id0000000000', // TODO: final App Store URL
  'qr-android.svg': 'https://play.google.com/store/apps/details?id=com.northernalley.app',
};

(async () => {
  for (const [file, url] of Object.entries(TARGETS)) {
    const svg = await QRCode.toString(url, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 1,
      color: { dark: '#111827', light: '#FFFFFF' },
    });
    fs.writeFileSync(path.join(__dirname, '..', 'public', file), svg);
    console.log(`${file} -> ${url}`);
  }
})();
