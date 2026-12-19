import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { openVaultDatabase, type VaultDatabase } from '../../src/core/database/open';
import { nativeMediaFiles } from '../../src/core/media/native-adapter';
import { MediaRepository } from '../../src/features/media/repository';
import { nativeArchiveIO } from '../../src/services/archive/native';
import { createPortableExport, restorePortableArchive } from '../../src/services/archive/portable';
import { ImportPipeline } from '../../src/services/import/pipeline';

const checkpoint = () => new File(Paths.document, 'restore-fault-checkpoint.json');
const archive = (id: string) => new Directory(Paths.document, `restore-fault-${id}`).uri;
const target = (id: string) => openVaultDatabase(`restore-fault-target-${id}.sqlite`);

function check(value: unknown, message: string): asserts value {
  if (!value) throw new Error(message);
}

async function checkEmpty(db: VaultDatabase, initialId: string) {
  await db.database.run(async c => {
    check((await c.getFirstAsync<{ id: string }>('SELECT id FROM vaults'))?.id === initialId, 'Vault changed');
    const row = await c.getFirstAsync<{ n: number }>(
      'SELECT (SELECT count(*) FROM trips) + (SELECT count(*) FROM media) n');
    check(row?.n === 0, 'Partial restore survived');
  });
}

// Only the disposable audit entry point calls these functions. No app database
// or caller-supplied path is accepted. Source and destination use separate files.
export async function pauseRestoreBeforeCommit() {
  const id = randomUUID(), source = await openVaultDatabase(`restore-fault-source-${id}.sqlite`);
  const photo = new File(Paths.cache, `restore-fault-${id}.png`);
  photo.write(Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='), c => c.charCodeAt(0)));
  const trip = await source.trips.createTripDraft({ title: 'Synthetic restore interruption' });
  const media = new MediaRepository(source.database, source.vault.id, randomUUID);
  const sourceFiles = nativeMediaFiles(randomUUID());
  await media.select(trip.id, [{ uri: photo.uri, filename: 'fault.png' }]);
  await new ImportPipeline(media, sourceFiles).run();
  const asset = (await media.assets())[0];
  check(asset, 'Missing test original');
  const vaultId = source.vault.id, io = nativeArchiveIO(), archiveRoot = archive(id);
  await createPortableExport({ database: source.database, vaultId, io, mediaFiles: sourceFiles, stagingRoot: archiveRoot });
  await source.close();

  const db = await target(id), destinationMedia = nativeMediaFiles(vaultId);
  check(!await destinationMedia.exists(asset.relative_path), 'Expected a fresh original path');
  checkpoint().write(JSON.stringify({ id, vaultId, initialId: db.vault.id, tripId: trip.id, asset }));
  const transaction = db.database.transaction.bind(db.database);
  db.database.transaction = task => transaction(async c => {
    await task(c);
    check(await destinationMedia.verify(asset.relative_path, asset.sha256, asset.byte_size), 'Original missing before commit');
    check(await c.getFirstAsync('SELECT id FROM trips WHERE id=?', trip.id), 'Trip not inserted');
    console.log('RESTORE_QA READY: original verified, transaction open');
    // Hold the transaction until the test runner force-stops this process.
    return new Promise<never>(() => {});
  });
  await restorePortableArchive({ database: db.database, currentVaultId: db.vault.id, io, archiveRoot,
    destinationMedia, newStagingId: randomUUID });
}

export async function retryInterruptedRestore() {
  const { id, initialId, vaultId, tripId, asset } = JSON.parse(await checkpoint().text());
  check(/^[0-9a-f-]{36}$/.test(id), 'Invalid test checkpoint');
  const db = await target(id), files = nativeMediaFiles(vaultId);
  await checkEmpty(db, initialId);
  check(await files.verify(asset.relative_path, asset.sha256, asset.byte_size), 'Lost published original');
  console.log('RESTORE_QA Rollback and original verified after restart');
  const input = { database: db.database, currentVaultId: initialId, io: nativeArchiveIO(), archiveRoot: archive(id),
    destinationMedia: { ...files, copy: async () => { throw new Error('Unexpected second copy'); } },
    newStagingId: randomUUID };

  // Bound only this test database. The trigger demands a page allocation
  // during restore without exhausting the emulator or host filesystem.
  const previous = await db.database.run(async c => {
    const limit = await c.getFirstAsync<{ max_page_count: number }>('PRAGMA max_page_count');
    await c.execAsync(`CREATE TABLE qa_pressure(payload BLOB);
      CREATE TRIGGER qa_fill AFTER INSERT ON trips BEGIN
        INSERT INTO qa_pressure VALUES(zeroblob(1048576));
      END;`);
    const pages = await c.getFirstAsync<{ page_count: number }>('PRAGMA page_count');
    check(limit && pages, 'Missing page limits');
    await c.execAsync(`PRAGMA max_page_count=${pages.page_count}`);
    return limit.max_page_count;
  });
  let failure: unknown;
  try {
    await restorePortableArchive(input);
  } catch (error) {
    failure = error;
  } finally {
    await db.database.run(c => c.execAsync(
      `PRAGMA max_page_count=${previous}; DROP TRIGGER qa_fill; DROP TABLE qa_pressure;`));
  }
  check(failure instanceof Error && /free up space/i.test(failure.message), `Expected storage error, got ${String(failure)}`);
  await checkEmpty(db, initialId);
  console.log('RESTORE_QA Storage limit hit, empty target verified');
  await restorePortableArchive(input);
  await db.close();
  const restored = await target(id);
  try {
    check(restored.vault.id === vaultId && await restored.trips.getTripById(tripId), 'Retry lost identity');
    check(await files.verify(asset.relative_path, asset.sha256, asset.byte_size), 'Retry lost original');
    await restored.database.run(async c => {
      check((await c.getFirstAsync<{ integrity_check: string }>('PRAGMA integrity_check'))?.integrity_check === 'ok', 'SQLite integrity failed');
      check((await c.getAllAsync('PRAGMA foreign_key_check')).length === 0, 'Foreign keys failed');
      check((await c.getFirstAsync<{ n: number }>('SELECT count(*) n FROM media'))?.n === 1, 'Media count changed');
    });
  } finally { await restored.close(); }
}
