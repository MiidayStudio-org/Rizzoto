/*
 * YEH FILE KYA KARTI HAI: Tests: har KOT apne kitchen station ke printer par jaata hai. Koi alag
 *   function nahi hai.
 */

const assert = require('node:assert/strict');
const { test } = require('node:test');
const path = require('node:path');
const Module = require('node:module');
const { buildSync } = require('esbuild');

const { outputFiles } = buildSync({
  entryPoints: [path.resolve(__dirname, '../src/config.ts')],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  external: ['electron'],
  write: false,
});
const compiled = new Module(__filename, module);
// only the app's folders come from Electron, and this test needs none
compiled.require = (id) => (id === 'electron' ? { app: {} } : require(id));
compiled._compile(outputFiles[0].text, __filename);
const { printerFor } = compiled.exports;

test('kitchen tickets go to their station, or to the shared kitchen printer', () => {
  const config = {
    billPrinter: 'Counter',
    kotPrinter: 'Kitchen',
    stationPrinters: { Bar: 'Bar printer', Tandoor: '' },
  };
  assert.equal(printerFor(config, 'bill', 'Bar'), 'Counter');
  assert.equal(printerFor(config, 'kot', 'Bar'), 'Bar printer');
  assert.equal(printerFor(config, 'kot', 'Tandoor'), 'Kitchen');
  assert.equal(printerFor(config, 'kot', 'New station'), 'Kitchen');
  assert.equal(printerFor(config, 'kot', 'constructor'), 'Kitchen');
  assert.equal(printerFor(config, 'kot'), 'Kitchen');
});
