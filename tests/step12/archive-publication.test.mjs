import assert from 'node:assert/strict';
import test from 'node:test';
import { exportNotice } from '../../src/features/archive/export-notice.ts';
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

test('export notice reports the provider-assigned name after a retry', async () => {
  const destination = 'content://provider/document/42';
  const message = await exportNotice(destination, async uri => {
    assert.equal(uri, destination);
    return 'Trip-Memory-Vault (1)';
  });
  assert.equal(message, 'Export verified and saved as Trip-Memory-Vault (1).');
});

test('missing folder metadata cannot turn a verified export into an error', async () => {
  for (const readName of [async () => null, async () => ' ', async () => { throw Error('offline'); }]) {
    assert.equal(await exportNotice('content://provider/document/42', readName),
      'Export verified and saved in the selected location.');
  }
});
