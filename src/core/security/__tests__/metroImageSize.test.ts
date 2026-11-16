import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

// Run parsers in a disposable process: a dependency regression must fail the
// test rather than hang the entire suite. All image bytes below are fixtures.
const PARSER_TIMEOUT_MS = 2_000;
const TEST_TIMEOUT_MS = 10_000;
const FIXTURE_PREFIX = 'studentkare-metro-image-';
const fixtureRoot = mkdtempSync(join(tmpdir(), FIXTURE_PREFIX));
const metroImport = "require('metro/src/Assets')";

function runNode(script: string, ...args: string[]): string {
  const result = spawnSync(process.execPath, ['-e', script, ...args], {
    cwd: process.cwd(),
    encoding: 'utf8',
    timeout: PARSER_TIMEOUT_MS,
    windowsHide: true,
  });
  expect(result.error, result.error?.message).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim();
}

afterAll(() => {
  // Only remove the temporary directory created by this test file.
  expect(dirname(resolve(fixtureRoot))).toBe(resolve(tmpdir()));
  expect(fixtureRoot.split(/[\\/]/).pop()?.startsWith(FIXTURE_PREFIX)).toBe(true);
  rmSync(fixtureRoot, { recursive: true, force: true });
});

const bmpHeader = Buffer.alloc(26);
bmpHeader.write('BM');
bmpHeader.writeUInt32LE(13, 18);
bmpHeader.writeInt32LE(7, 22);

const images = [
  {
    type: 'png', width: 1, height: 1,
    bytes: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWQAAAABJRU5ErkJggg==', 'base64'),
  },
  {
    type: 'gif', width: 1, height: 1,
    bytes: Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'),
  },
  { type: 'svg', width: 13, height: 7, bytes: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="13" height="7"/>') },
  // Minimal dimension-bearing headers exercise the parser, not image decoding.
  { type: 'bmp', width: 13, height: 7, bytes: bmpHeader },
  { type: 'jpg', width: 13, height: 7, bytes: Buffer.from('ffd8ffe00002ffc00011080007000d03011100021100031100ffd9', 'hex') },
];

// Reduced public advisory reproductions: GHSA-5p2g-fcmc-qvqq and
// GHSA-w3rx-r6r6-pgpr. The JXL fixture has an ftyp and a zero-length jxlp box.
const malformed = [
  { type: 'heif', hex: '00000010667479706176696600000000000000246d657461000000000000000869707270000000146970636f000000006973706500000000000000000000000000000000' },
  { type: 'jxl', hex: '0000000c4a584c200d0a870a00000010667479706a786c2000000000000000006a786c7000000000' },
  { type: 'icns', hex: '69636e73000000106973333200000000' },
];

describe('patched Metro image parser', () => {
  it.each(images)('reads $type buffer dimensions through Metro', ({ type, width, height, bytes }) => {
    const actual = runNode(`
      const { getAssetSize } = ${metroImport};
      console.log(JSON.stringify(getAssetSize(process.argv[1], Buffer.from(process.argv[2], 'hex'), 'fixture')));
    `, type, bytes.toString('hex'));
    expect(actual).toBe(JSON.stringify({ width, height }));
  }, TEST_TIMEOUT_MS);

  it.each(images)('reads $type files through Metro', ({ type, width, height, bytes }) => {
    const filename = join(fixtureRoot, `image.${type}`);
    writeFileSync(filename, bytes);
    const actual = runNode(`
      const { getAssetData } = ${metroImport};
      getAssetData(process.argv[1], '', [], 'android', '/assets').then(({ width, height, scales }) => {
        console.log(JSON.stringify({ width, height, scales }));
      }).catch((error) => { console.error(error); process.exitCode = 1; });
    `, filename);
    expect(actual).toBe(JSON.stringify({ width, height, scales: [1] }));
  }, TEST_TIMEOUT_MS);

  it('preserves resolution variants and archive-like asset paths', () => {
    const archiveRoot = join(fixtureRoot, 'assets.zip');
    mkdirSync(archiveRoot);
    writeFileSync(join(archiveRoot, 'scaled@2x.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="26" height="14"/>');
    writeFileSync(join(archiveRoot, 'scaled@3x.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="39" height="21"/>');
    const actual = runNode(`
      const { getAssetData } = ${metroImport};
      getAssetData(process.argv[1], '', [], 'ios', '/assets').then(({ width, height, scales }) => {
        console.log(JSON.stringify({ width, height, scales }));
      }).catch((error) => { console.error(error); process.exitCode = 1; });
    `, join(archiveRoot, 'scaled@2x.svg'));
    expect(actual).toBe(JSON.stringify({ width: 13, height: 7, scales: [2, 3] }));
  }, TEST_TIMEOUT_MS);

  it.each(malformed)('rejects the malformed $type parser input without hanging', ({ hex }) => {
    const actual = runNode(`
      const assert = require('node:assert/strict');
      const { imageSize } = require('image-size');
      assert.equal(typeof imageSize, 'function');
      assert.throws(() => imageSize(Buffer.from(process.argv[1], 'hex')));
      console.log('rejected');
    `, hex);
    expect(actual).toBe('rejected');
  }, TEST_TIMEOUT_MS);

  it.each(malformed)('rejects malformed $type content even with a .png extension', ({ type, hex }) => {
    const filename = join(fixtureRoot, `malformed-${type}.png`);
    writeFileSync(filename, Buffer.from(hex, 'hex'));
    const actual = runNode(`
      const assert = require('node:assert/strict');
      const { getAssetData } = ${metroImport};
      assert.rejects(getAssetData(process.argv[1], '', [], 'android', '/assets')).then(() => {
        console.log('rejected');
      }).catch((error) => { console.error(error); process.exitCode = 1; });
    `, filename);
    expect(actual).toBe('rejected');
  }, TEST_TIMEOUT_MS);

  it('keeps empty image assets as errors', () => {
    const filename = join(fixtureRoot, 'empty.png');
    writeFileSync(filename, Buffer.alloc(0));
    expect(runNode(`
      const assert = require('node:assert/strict');
      const { getAssetSize, getAssetData } = ${metroImport};
      assert.throws(() => getAssetSize('png', Buffer.alloc(0), process.argv[1]));
      assert.rejects(getAssetData(process.argv[1], '', [], 'ios', '/assets')).then(() => {
        console.log('rejected');
      }).catch((error) => { console.error(error); process.exitCode = 1; });
    `, filename)).toBe('rejected');
  }, TEST_TIMEOUT_MS);

  it('pins every image-size installation to the named Metro override', () => {
    const manifest: unknown = JSON.parse(readFileSync('package.json', 'utf8'));
    const lockfile: unknown = JSON.parse(readFileSync('package-lock.json', 'utf8'));
    const record = (value: unknown): Record<string, unknown> => {
      if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected a manifest object');
      return value as Record<string, unknown>;
    };
    const expected = record(record(record(manifest).overrides).metro)['image-size'];
    expect(expected).toMatch(/^2\./);
    const installed = Object.entries(record(record(lockfile).packages))
      .filter(([name]) => name.endsWith('/image-size'));
    expect(installed).toHaveLength(1);
    for (const [, value] of installed) expect(record(value).version).toBe(expected);
  });
});
