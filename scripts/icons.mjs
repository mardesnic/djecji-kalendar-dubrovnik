// Renders PNG app icons from the SVG logo (run once: node scripts/icons.mjs).
import sharp from 'sharp';
const dir = new URL('../web/public/icons/', import.meta.url).pathname;
const jobs = [
  ['logo.svg', 'icon-192.png', 192], ['logo.svg', 'icon-512.png', 512],
  ['maskable.svg', 'maskable-512.png', 512], ['maskable.svg', 'apple-touch-icon.png', 180],
  ['logo.svg', 'badge-96.png', 96], ['logo.svg', 'favicon-32.png', 32],
];
for (const [src, out, size] of jobs) await sharp(dir + src, { density: 300 }).resize(size, size).png().toFile(dir + out);
console.log('icons ok');
