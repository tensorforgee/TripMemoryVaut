import type { ArchiveIO, PortableManifest } from '../../src/services/archive/portable';

// Only for synthetic QA exports. The journal and other non-data files remain
// the current writer's output. Exercise the older reader inputs independently.
const schema = { 1: 10, 2: 11, 3: 12, 4: 14 } as const;
const introduced = new Map<string, number>([
  ['road_route_segments', 2], ['photo_memory_pins', 3],
  ['memories', 4], ['memory_media', 4],
  ['tags', 5], ['trip_tags', 5], ['memory_tags', 5],
]);

export async function makeLegacyFixture(io: ArchiveIO, source: string, target: string, version: keyof typeof schema) {
  const manifest: PortableManifest = JSON.parse(await io.readText(source, 'manifest.json'));
  if (manifest.format_version !== 5 || manifest.schema_version !== 15) {
    throw new Error('Review the legacy fixture matrix for this new writer');
  }
  await io.createRoot(target);
  const files = [];
  for (const entry of manifest.files) {
    if (entry.kind === 'data') {
      const data = JSON.parse(await io.readText(source, entry.path));
      if ((introduced.get(data.entity) ?? 1) > version) continue;
      data.format_version = version;
      const text = JSON.stringify(data) + '\n';
      await io.writeText(target, entry.path, text);
      entry.bytes = await io.size(target, entry.path);
      entry.sha256 = await io.sha256Text(text);
    } else {
      await io.copyFromUri(io.fileUri(source, entry.path), target, entry.path);
    }
    files.push(entry);
  }
  const counts = Object.fromEntries(Object.entries(manifest.counts)
    .filter(([entity]) => (introduced.get(entity) ?? 1) <= version));
  const text = JSON.stringify({ ...manifest, format_version: version, schema_version: schema[version], counts, files }) + '\n';
  await io.writeText(target, 'manifest.json', text);
  await io.writeText(target, 'COMPLETE.json', JSON.stringify({ manifest_sha256: await io.sha256Text(text) }));
}
