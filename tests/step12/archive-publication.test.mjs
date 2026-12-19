import assert from 'node:assert/strict';
import test from 'node:test';
import { copyArchiveRoot } from '../../.expo/step1-tests/services/archive/portable.js';

const marker = { name: 'COMPLETE.json' };
const manifest = { name: 'manifest.json' };
const media = { name: 'media' };

test('the archive marker follows every payload regardless of directory order', async () => {
  for (const entries of [[marker, manifest, media], [media, marker, manifest], [manifest, media, marker]]) {
    const copied = [];
    await copyArchiveRoot(entries, async entry => {
      if (entry === media) await new Promise(resolve => setImmediate(resolve));
      copied.push(entry);
    });
    assert.deepEqual(copied, [...entries.filter(entry => entry !== marker), marker]);
  }
});

test('an interrupted nested copy leaves no completion marker', async () => {
  const started = [];
  await assert.rejects(copyArchiveRoot([marker, manifest, media], async entry => {
    started.push(entry.name);
    if (entry === media) throw new Error('ENOSPC');
  }), /ENOSPC/);
  assert.deepEqual(started, ['manifest.json', 'media']);
});

test('reject a missing or ambiguous marker before creating destination files', async () => {
  for (const entries of [[manifest], [marker, manifest, { ...marker }]]) {
    await assert.rejects(copyArchiveRoot(entries, async () => assert.fail('unexpected copy')), /one archive completion marker/);
  }
});
