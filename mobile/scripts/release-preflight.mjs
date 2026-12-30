import { readFileSync } from 'node:fs';

const read = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const pkg = read('../package.json');
const app = read('../app.json').expo;
if (!/^\d+\.\d+\.\d+$/.test(pkg.version) || app.version !== pkg.version) {
  throw new Error('Package and Expo versions must match and use X.Y.Z.');
}
if (!app.ios?.bundleIdentifier || !app.android?.package) {
  throw new Error('Both store application identifiers are required.');
}
let url;
try {
  url = new URL(process.env.EXPO_PUBLIC_API_URL ?? '');
} catch {
  throw new Error('Set EXPO_PUBLIC_API_URL in the EAS production environment.');
}
if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash ||
    ['localhost', '127.0.0.1', '0.0.0.0', '[::1]'].includes(url.hostname)) {
  throw new Error('The production API must use a public HTTPS URL without credentials.');
}
const health = new URL(url.toString().replace(/\/+$/, '') + '/actuator/health');
const response = await fetch(health, { signal: AbortSignal.timeout(90000) });
if (!response.ok || (await response.json()).status !== 'UP') {
  throw new Error('Production API health check failed.');
}
console.log(`Release configuration valid for ${pkg.version}; API health UP.`);
