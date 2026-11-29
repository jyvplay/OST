#!/usr/bin/env node
// Advisory diagnostic only: never substitutes for the gate's real browser test.
const base = process.argv[2] || process.env.BASE;
if (!base) { console.error('Usage: node scripts/check-gate-framing.mjs BASE'); process.exit(2); }
try {
  const endpoint = new URL('/api/embed-probe', base);
  if (!['http:', 'https:'].includes(endpoint.protocol)) throw new Error('BASE must be http(s)');
  endpoint.searchParams.set('url', 'https://github.com/');
  const response = await fetch(endpoint, { signal: AbortSignal.timeout(12000), redirect: 'error' });
  if (!response.ok) throw new Error(`probe endpoint returned HTTP ${response.status}`);
  const result = await response.json();
  if (result.verdict === 'unknown') {
    console.error(`Framing check inconclusive: ${String(result.reason || 'unknown cause')}`);
    if (/certificate|cert_|self.signed|unable to verify/i.test(String(result.reason))) {
      console.error('Check the application SERVER trust store; configuring only the test runner does not configure the server. Do not disable TLS verification.');
    }
    process.exitCode = 1;
  } else if (result.ok === true && Number.isInteger(result.status) && result.status >= 100 && result.status <= 599 && ['embeddable', 'deny', 'sameorigin', 'csp-restricted'].includes(result.verdict)) {
    console.log(`Framing probe observed HTTP ${result.status}: ${result.verdict}. The browser suite must still run.`);
  } else {
    console.error('Framing check returned an invalid or unsuccessful response.'); process.exitCode = 1;
  }
} catch (error) {
  console.error(`Framing check failed: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1;
}
