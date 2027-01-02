import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

function runPreflight(url, healthy = true) {
  const mock = `globalThis.fetch = async () => ({ ok: ${healthy}, json: async () => ({ status: '${healthy ? 'UP' : 'DOWN'}' }) });`;
  const env = { ...process.env };
  if (url === undefined) delete env.EXPO_PUBLIC_API_URL;
  else env.EXPO_PUBLIC_API_URL = url;
  return spawnSync(process.execPath, [
    '--import', 'data:text/javascript,' + encodeURIComponent(mock),
    fileURLToPath(new URL('./release-preflight.mjs', import.meta.url)),
  ], { env, encoding: 'utf8' });
}

test('rejects missing and insecure API configuration', () => {
  for (const url of [undefined, 'http://example.com', 'https://localhost', 'https://user:pass@example.com']) {
    assert.notEqual(runPreflight(url).status, 0);
  }
});

test('requires a healthy HTTPS API', () => {
  assert.equal(runPreflight('https://api.example.com').status, 0);
  assert.notEqual(runPreflight('https://api.example.com', false).status, 0);
});
