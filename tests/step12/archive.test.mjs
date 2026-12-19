import assert from 'node:assert/strict';
import test from 'node:test';
import { createHash, randomUUID } from 'node:crypto';
import { cp, mkdir, readFile, rm, stat, unlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fixture, NodeConnection } from '../step1/sqlite-harness.mjs';
import { configureConnection, LocalDatabase } from '../../.expo/step1-tests/core/database/database.js';
import { getOrCreateVault } from '../../.expo/step1-tests/core/database/vault.js';
import { createPortableExport, inspectPortableRestore, publishPortableExport, restorePortableArchive } from '../../.expo/step1-tests/services/archive/portable.js';
import { mediaPath } from '../../.expo/step1-tests/core/media/files.js';
import { OrsCredentialStore } from '../../.expo/step1-tests/features/routing-credentials/credential-store.js';
import { PhotoMemoryRepository } from '../../.expo/step1-tests/features/map/photo-memory-repository.js';

class NodeIO {
  async createRoot(root){await mkdir(root,{recursive:false});}
  async removeRoot(root){await rm(root,{recursive:true,force:true});}
  async writeText(root,path,value){const target=join(root,path);await mkdir(dirname(target),{recursive:true});await writeFile(target,value,'utf8');}
  async readText(root,path){return readFile(join(root,path),'utf8');}
  async copyFromUri(source,root,path){const target=join(root,path);await mkdir(dirname(target),{recursive:true});await cp(source.replace('file://',''),target);}
  async copyTree(source,destination){await cp(source,destination,{recursive:true,errorOnExist:true});}
  async exists(root,path){try{return(await stat(join(root,path))).isFile();}catch{return false;}}
  async size(root,path){return (await stat(join(root,path))).size;}
  fileUri(root,path){return join(root,path);}
  async sha256Text(value){return createHash('sha256').update(value).digest('hex');}
  async verifyFile(root,path,hash,bytes){try{const value=await readFile(join(root,path));return value.length===bytes&&createHash('sha256').update(value).digest('hex')===hash;}catch{return false;}}
}
class MediaFiles {
  constructor(root){this.root=root;this.failCopy=false;this.removed=[];}
  uri(path){return join(this.root,path);}
  async copy(source,path){if(this.failCopy)throw Error('INTERRUPTED_RESTORE');const target=this.uri(path);await mkdir(dirname(target),{recursive:true});await cp(source.replace('file://',''),target);}
  async inspect(){throw Error('unused');}
  async verify(path,hash,bytes){try{const value=await readFile(this.uri(path));return value.length===bytes&&createHash('sha256').update(value).digest('hex')===hash;}catch{return false;}}
  async publish(source,target,hash,bytes){await mkdir(dirname(this.uri(target)),{recursive:true});if(await this.exists(target)){if(!await this.verify(target,hash,bytes))throw Error('ORIGINAL_CONFLICT');}else{await cp(this.uri(source),this.uri(target));}}
  async derive(){throw Error('unused');}
  async exists(path){try{return(await stat(this.uri(path))).isFile();}catch{return false;}}
  async removeStaging(path){this.removed.push(path);if(await this.exists(path))await unlink(this.uri(path));}
}
const stamp='2026-09-30T08:30:00.000Z';
const unknown={start:{precision:'unknown'},end:null,certainty:'unknown',source:'user'};
const approximate={start:{precision:'year',value:'2009'},end:null,certainty:'approximate',source:'user',label:'College year'};

async function seed(f,mediaFiles,extension="jpg"){
  const c=f.connection,v=f.vault.id;
  const ids=Object.fromEntries(['trip','trashedTrip','place','unmapped','day','stop','trashStop','media','placement','companion','membership','chapter','chapterLink','dream','dreamPlace','dreamVisit','run','suggestion'].map(key=>[key,randomUUID()]));
  await c.runAsync(`INSERT INTO trips(id,vault_id,title,status,dates_json,sort_date,sort_precision,created_at,updated_at) VALUES(?,?,?,'saved',?,'2009-01-01','year',?,?)`,ids.trip,v,'College trip',JSON.stringify(approximate),stamp,stamp);
  await c.runAsync(`INSERT INTO trips(id,vault_id,title,status,dates_json,sort_date,sort_precision,created_at,updated_at) VALUES(?,?,?,'saved',?,NULL,'unknown',?,?)`,ids.trashedTrip,v,'Old deleted trip',JSON.stringify(unknown),stamp,stamp);
  await c.runAsync(`INSERT INTO places(id,vault_id,name,latitude,longitude,coordinate_precision,source,provenance_json,aliases_json,created_at,updated_at) VALUES(?,?,?,31.1048,77.1734,'point','user','{}','[]',?,?)`,ids.place,v,'Shimla',stamp,stamp);
  await c.runAsync(`INSERT INTO places(id,vault_id,name,coordinate_precision,source,provenance_json,aliases_json,created_at,updated_at) VALUES(?,?,?,'unknown','user','{}','[]',?,?)`,ids.unmapped,v,'Unknown village',stamp,stamp);
  await c.runAsync(`INSERT INTO trip_days(id,vault_id,trip_id,position,label,dates_json,created_at,updated_at) VALUES(?,?,?,0,'Arrival',?,?,?)`,ids.day,v,ids.trip,JSON.stringify(approximate),stamp,stamp);
  await c.runAsync(`INSERT INTO stops(id,vault_id,trip_id,place_id,day_id,position,kind,visit_confirmed,detail_certainty,source,dates_json,note,created_at,updated_at) VALUES(?,?,?,?,?,0,'stay',1,'approximate','user',?,'First visit',?,?)`,ids.stop,v,ids.trip,ids.place,ids.day,JSON.stringify(approximate),stamp,stamp);
  await c.runAsync(`INSERT INTO stops(id,vault_id,trip_id,place_id,position,kind,visit_confirmed,detail_certainty,source,created_at,updated_at) VALUES(?,?,?,?,0,'visit',1,'unknown','user',?,?)`,ids.trashStop,v,ids.trashedTrip,ids.place,stamp,stamp);
  const bytes=Buffer.from('original-photo-bytes\n');const hash=createHash('sha256').update(bytes).digest('hex');const relative=mediaPath(hash,extension);await mkdir(dirname(mediaFiles.uri(relative)),{recursive:true});await writeFile(mediaFiles.uri(relative),bytes);
  await c.runAsync(`INSERT INTO media(id,vault_id,sha256,byte_size,mime_type,extension,width,height,original_filename,source_fidelity,source_metadata_json,parser_version,created_at,updated_at) VALUES(?,?,?,?,?,?,10,10,'memory.jpg','original_confirmed','{}',1,?,?)`,ids.media,v,hash,bytes.length,extension==='jpg'?'image/jpeg':`image/${extension}`,extension,stamp,stamp);
  await c.runAsync(`INSERT INTO local_media_files(media_id,vault_id,variant,relative_path,state,bytes,pinned,last_access_at,checksum,width,height) VALUES(?,?,'original',?,'available',?,1,?,?,10,10)`,ids.media,v,relative,bytes.length,stamp,hash);
  await c.runAsync(`INSERT INTO trip_media(id,vault_id,trip_id,media_id,day_id,stop_id,position,caption,is_favourite,created_at,updated_at) VALUES(?,?,?,?,?,?,0,'At the ridge',1,?,?)`,ids.placement,v,ids.trip,ids.media,ids.day,ids.stop,stamp,stamp);
  await c.runAsync(`INSERT INTO companions(id,vault_id,label,note,created_at,updated_at) VALUES(?,?,?,'College friend',?,?)`,ids.companion,v,'Aman',stamp,stamp);
  await c.runAsync(`INSERT INTO trip_companions(id,vault_id,trip_id,companion_id,created_at,updated_at) VALUES(?,?,?,?,?,?)`,ids.membership,v,ids.trip,ids.companion,stamp,stamp);
  await c.runAsync(`INSERT INTO chapters(id,vault_id,name,normalized_name,description,position,created_at,updated_at) VALUES(?,?,?,'college years','Studies',0,?,?)`,ids.chapter,v,'College Years',stamp,stamp);
  await c.runAsync(`INSERT INTO trip_chapters(id,vault_id,trip_id,chapter_id,position,created_at,updated_at) VALUES(?,?,?,?,0,?,?)`,ids.chapterLink,v,ids.trip,ids.chapter,stamp,stamp);
  await c.runAsync(`INSERT INTO places(id,vault_id,name,coordinate_precision,source,provenance_json,aliases_json,created_at,updated_at) VALUES(?,?,?,'unknown','user','{}','[]',?,?)`,ids.dreamPlace,v,'Ladakh dream',stamp,stamp);
  await c.runAsync(`INSERT INTO dream_destinations(id,vault_id,place_id,added_dates_json,note,location_text,created_at,updated_at) VALUES(?,?,?,?,?,'North India',?,?)`,ids.dream,v,ids.dreamPlace,JSON.stringify({start:{precision:'day',value:'2026-09-30'},end:null,certainty:'exact',source:'user'}),'Someday',stamp,stamp);
  await c.runAsync(`INSERT INTO dream_visits(id,vault_id,dream_id,stop_id,linked_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?)`,ids.dreamVisit,v,ids.dream,ids.stop,stamp,stamp,stamp);
  await c.runAsync(`INSERT INTO draft_suggestions(id,vault_id,trip_id,kind,payload_json,evidence_json,algorithm_version,state,created_at,updated_at) VALUES(?,?,?,'run','{}','{}',1,'pending',?,?)`,ids.run,v,ids.trip,stamp,stamp);
  await c.runAsync(`INSERT INTO draft_suggestions(id,vault_id,trip_id,run_id,kind,payload_json,evidence_json,algorithm_version,state,resolution_json,created_at,updated_at) VALUES(?,?,?,?,'section','{}','{}',1,'accepted','{}',?,?)`,ids.suggestion,v,ids.trip,ids.run,stamp,stamp);
  await f.trips.trashTrip(ids.trashedTrip);
  return {...ids,hash,relative,bytes};
}
async function exported(t){const f=await fixture(t);const io=new NodeIO();const sourceMedia=new MediaFiles(join(dirname(f.path),'source-vault'));const ids=await seed(f,sourceMedia);const staging=join(dirname(f.path),'stage');const published=join(dirname(f.path),'published');const result=await createPortableExport({database:f.database,vaultId:f.vault.id,io,mediaFiles:sourceMedia,stagingRoot:staging,now:()=>stamp});await publishPortableExport(io,staging,published);return{f,io,sourceMedia,ids,staging,published,result};}
function stripTags(m){ for(const key of ['tags','trip_tags','memory_tags'])delete m.counts[key];m.files=m.files.filter(f=>!['data/tags.json','data/trip-tags.json','data/memory-tags.json'].includes(f.path)); }
async function rewriteManifest(io,root,mutate){const manifest=JSON.parse(await io.readText(root,'manifest.json'));mutate(manifest);const text=JSON.stringify(manifest,null,2)+'\n';await io.writeText(root,'manifest.json',text);await io.writeText(root,'COMPLETE.json',JSON.stringify({manifest_sha256:await io.sha256Text(text)},null,2)+'\n');}
async function rewriteData(io,root,path,mutate){const value=JSON.parse(await io.readText(root,path));mutate(value);const text=JSON.stringify(value,null,2)+'\n';await io.writeText(root,path,text);await rewriteManifest(io,root,m=>{const file=m.files.find(x=>x.path===path);file.bytes=Buffer.byteLength(text);file.sha256=createHash('sha256').update(text).digest('hex');});}

test('format v5 export is deterministic, structured, complete and excludes device/import state',async t=>{
  const x=await exported(t);const second=join(dirname(x.f.path),'stage-two');const again=await createPortableExport({database:x.f.database,vaultId:x.f.vault.id,io:x.io,mediaFiles:x.sourceMedia,stagingRoot:second,now:()=>stamp});
  assert.equal(await x.io.readText(x.staging,'manifest.json'),await x.io.readText(second,'manifest.json'));
  assert.equal(again.manifest.format_version,5);assert.equal(again.manifest.vault.id,x.f.vault.id);assert.equal(again.manifest.counts.trips,2);assert.equal(again.manifest.counts.reconstruction_history,2);
  const trips=JSON.parse(await x.io.readText(x.staging,'data/trips.json')).records;assert.deepEqual(trips.find(r=>r.id===x.ids.trip).dates,approximate);assert.ok(trips.find(r=>r.id===x.ids.trashedTrip).deleted_at);
  const media=await readFile(join(x.staging,'media','originals',x.ids.hash.slice(0,2),`${x.ids.hash}.original`));assert.deepEqual(media,x.ids.bytes);assert.equal(createHash('sha256').update(media).digest('hex'),x.ids.hash);
  const all=(await Promise.all(again.manifest.files.filter(f=>f.kind==='data').map(f=>x.io.readText(second,f.path)))).join('');assert.doesNotMatch(all,/source_uri|staging_relative_path|cache|content:\/\//);
});

test('routing credential is absent from SQLite and every portable export payload',async t=>{
  const secret='eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhcmNoaXZlLWxlYWstdGVzdCJ9.secret-signature-123456';
  const secureValues=new Map();
  const secureStorage={getItemAsync:async key=>secureValues.get(key)??null,setItemAsync:async(key,value)=>{secureValues.set(key,value);},deleteItemAsync:async key=>{secureValues.delete(key);}};
  await new OrsCredentialStore(secureStorage).save(secret);
  const x=await exported(t);
  const textFiles=x.result.manifest.files.filter(file=>file.kind!=='media-original');
  const payloads=[await x.io.readText(x.staging,'manifest.json'),await x.io.readText(x.staging,'COMPLETE.json'),
    ...await Promise.all(textFiles.map(file=>x.io.readText(x.staging,file.path)))];
  assert.doesNotMatch(payloads.join('\n'),new RegExp(secret));
  const tables=await x.f.connection.getAllAsync("SELECT name FROM sqlite_master WHERE type='table'");
  for(const {name} of tables){
    const rows=await x.f.connection.getAllAsync(`SELECT * FROM "${name.replaceAll('"','""')}"`);
    assert.doesNotMatch(JSON.stringify(rows),new RegExp(secret),name);
  }
  assert.equal(await new OrsCredentialStore(secureStorage).read(),secret);
});

test('round trip into a fresh vault preserves IDs, relationships, uncertainty, tombstones and original bytes',async t=>{
  const x=await exported(t);const fresh=await fixture(t);const destination=new MediaFiles(join(dirname(fresh.path),'restored-vault'));
  const restored=await restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io:x.io,archiveRoot:x.published,destinationMedia:destination,newStagingId:randomUUID});
  assert.equal(restored.vaultId,x.f.vault.id);assert.equal((await fresh.connection.getFirstAsync('SELECT id FROM vaults')).id,x.f.vault.id);
  const semantic=rows=>rows.map(row=>Object.fromEntries(Object.entries(row).map(([key,value])=>[key,key.endsWith('_json')&&value!==null?JSON.parse(value):value])));
  for(const table of ['trips','trip_days','places','stops','media','trip_media','companions','trip_companions','chapters','trip_chapters','dream_destinations','dream_visits','draft_suggestions']){
    assert.deepEqual(semantic(await fresh.connection.getAllAsync(`SELECT * FROM ${table} ORDER BY id`)),semantic(await x.f.connection.getAllAsync(`SELECT * FROM ${table} ${table==='draft_suggestions'?"WHERE state!='pending' OR kind='run'":''} ORDER BY id`)),table);
  }
  assert.deepEqual(JSON.parse((await fresh.connection.getFirstAsync('SELECT dates_json FROM trips WHERE id=?',x.ids.trip)).dates_json),approximate);
  assert.deepEqual(await readFile(destination.uri(x.ids.relative)),x.ids.bytes);assert.deepEqual(await fresh.connection.getAllAsync('PRAGMA foreign_key_check'),[]);
  assert.equal((await fresh.connection.getAllAsync("SELECT variant FROM local_media_files")).length,1);
});

test('missing or altered originals fail closed and never claim a complete export',async t=>{
  const f=await fixture(t);const io=new NodeIO();const media=new MediaFiles(join(dirname(f.path),'source'));const ids=await seed(f,media);await unlink(media.uri(ids.relative));const root=join(dirname(f.path),'failed-stage');
  await assert.rejects(createPortableExport({database:f.database,vaultId:f.vault.id,io,mediaFiles:media,stagingRoot:root}),/missing|SHA-256/);assert.equal(await io.exists(root,'COMPLETE.json'),false);
});

test('restore rejects checksum mismatch, unsupported version, missing files and path traversal before mutation',async t=>{
  const x=await exported(t);
  await writeFile(join(x.published,'data/trips.json'),'corrupt');await assert.rejects(inspectPortableRestore(x.io,x.published),/Checksum mismatch/);
  await cp(x.staging,x.published,{recursive:true,force:true});await rewriteManifest(x.io,x.published,m=>{m.format_version=99;});await assert.rejects(inspectPortableRestore(x.io,x.published),/Unsupported/);
  await rm(x.published,{recursive:true});await cp(x.staging,x.published,{recursive:true});await unlink(join(x.published,'data/stops.json'));await assert.rejects(inspectPortableRestore(x.io,x.published),/missing/);
  await rm(x.published,{recursive:true});await cp(x.staging,x.published,{recursive:true});await rewriteManifest(x.io,x.published,m=>{m.files[0].path='../escape';});await assert.rejects(inspectPortableRestore(x.io,x.published),/unsafe path/);
});

test('duplicate IDs and broken foreign keys are rejected during read-only validation',async t=>{
  const x=await exported(t);const duplicate=join(dirname(x.f.path),'duplicate');await cp(x.staging,duplicate,{recursive:true});
  await rewriteData(x.io,duplicate,'data/stops.json',value=>value.records.push({...value.records[0]}));await rewriteManifest(x.io,duplicate,m=>{m.counts.stops++;});
  await assert.rejects(inspectPortableRestore(x.io,duplicate),/duplicate ID/);
  const broken=join(dirname(x.f.path),'broken');await cp(x.staging,broken,{recursive:true});
  await rewriteData(x.io,broken,'data/stops.json',value=>{value.records[0].place_id=randomUUID();});await assert.rejects(inspectPortableRestore(x.io,broken),/Broken reference/);
});

test('failed/interrupted restore and nonempty-vault rejection leave existing data unchanged',async t=>{
  const x=await exported(t);const fresh=await fixture(t);const destination=new MediaFiles(join(dirname(fresh.path),'interrupt'));destination.failCopy=true;
  await assert.rejects(restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io:x.io,archiveRoot:x.staging,destinationMedia:destination,newStagingId:randomUUID}),/INTERRUPTED/);
  assert.equal((await fresh.connection.getFirstAsync('SELECT count(*) count FROM trips')).count,0);assert.equal((await fresh.connection.getFirstAsync('SELECT id FROM vaults')).id,fresh.vault.id);
  const existing=await fresh.trips.createTripDraft({title:'Do not overwrite'});destination.failCopy=false;
  await assert.rejects(restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io:x.io,archiveRoot:x.staging,destinationMedia:destination,newStagingId:randomUUID}),/fresh, empty vault/);
  assert.equal((await fresh.trips.getTripById(existing.id)).title,'Do not overwrite');
});

test('repeated fresh restores remain identical through FTS use, close and reopen', async t => {
  const x = await exported(t);
  for (let cycle = 0; cycle < 3; cycle++) {
    const fresh = await fixture(t);
    const files = new MediaFiles(join(dirname(fresh.path), 'restored-media'));
    await restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io:x.io,archiveRoot:x.staging,destinationMedia:files,newStagingId:randomUUID});
    await fresh.database.run(async c => {
      assert.ok((await c.getAllAsync("SELECT rowid FROM search_fts WHERE search_fts MATCH 'College'")).length);
      await c.runAsync("INSERT INTO search_fts(search_fts,rank) VALUES('integrity-check',1)");
    });
    await fresh.database.close();
    const connection = new NodeConnection(fresh.path);
    try {
      await configureConnection(connection);
      const db = new LocalDatabase(connection);
      assert.equal((await getOrCreateVault(db,randomUUID)).id,x.f.vault.id);
      assert.equal((await connection.getFirstAsync('PRAGMA integrity_check')).integrity_check,'ok');
      assert.deepEqual(await connection.getAllAsync('PRAGMA foreign_key_check'),[]);
      assert.deepEqual(await readFile(files.uri(x.ids.relative)),x.ids.bytes);
      const reexport = join(dirname(fresh.path),'reexport');
      await createPortableExport({database:db,vaultId:x.f.vault.id,io:x.io,mediaFiles:files,stagingRoot:reexport,now:()=>stamp});
      assert.equal(await x.io.readText(reexport,'manifest.json'),await x.io.readText(x.staging,'manifest.json'));
      await db.close();
    } finally { await connection.closeAsync(); }
  }
});

for (const boundary of ['insert', 'commit']) test(`restore ${boundary} failure rolls back; verified orphan original survives and retries after reopen`, async t => {
  const x = await exported(t), fresh = await fixture(t);
  const files = new MediaFiles(join(dirname(fresh.path),'restored-media'));
  const originalRun = fresh.connection.runAsync.bind(fresh.connection);
  const originalExec = fresh.connection.execAsync.bind(fresh.connection);
  let injected = false;
  fresh.connection.runAsync = async (sql,...args) => {
    if (boundary === 'insert' && sql.startsWith('INSERT INTO trip_media(')) { injected = true; throw Error('INJECTED_INSERT'); }
    return originalRun(sql,...args);
  };
  fresh.connection.execAsync = async sql => {
    if (boundary === 'commit' && sql === 'COMMIT') { injected = true; throw Error('INJECTED_COMMIT'); }
    return originalExec(sql);
  };
  await assert.rejects(restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io:x.io,archiveRoot:x.staging,destinationMedia:files,newStagingId:randomUUID}),/INJECTED_/);
  assert.equal(injected,true);
  fresh.connection.runAsync = originalRun; fresh.connection.execAsync = originalExec;
  assert.equal((await fresh.connection.getFirstAsync('SELECT id FROM vaults')).id,fresh.vault.id);
  assert.equal((await fresh.connection.getFirstAsync('SELECT count(*) n FROM trips')).n,0);
  assert.equal((await fresh.connection.getFirstAsync('SELECT count(*) n FROM search_documents')).n,0);
  assert.equal((await fresh.connection.getFirstAsync('SELECT count(*) n FROM local_media_files')).n,0);
  assert.ok(files.removed.length);
  for (const path of files.removed) assert.equal(await files.exists(path),false);
  assert.deepEqual(await readFile(files.uri(x.ids.relative)),x.ids.bytes);
  await fresh.database.close();
  const connection = new NodeConnection(fresh.path);
  try {
    await configureConnection(connection);
    const db = new LocalDatabase(connection);
    assert.equal((await getOrCreateVault(db,randomUUID)).id,fresh.vault.id);
    files.failCopy = true; // Retry must verify/reuse the complete orphan, not recopy it.
    await restorePortableArchive({database:db,currentVaultId:fresh.vault.id,io:x.io,archiveRoot:x.staging,destinationMedia:files,newStagingId:randomUUID});
    assert.equal((await connection.getFirstAsync('PRAGMA integrity_check')).integrity_check,'ok');
    assert.deepEqual(await connection.getAllAsync('PRAGMA foreign_key_check'),[]);
    await connection.runAsync("INSERT INTO search_fts(search_fts,rank) VALUES('integrity-check',1)");
    assert.equal((await getOrCreateVault(db,randomUUID)).id,x.f.vault.id);
    await db.close();
  } finally { await connection.closeAsync(); }
});

test('legacy format v1 restores through the current schema and survives FTS close/reopen', async t => {
  const x = await exported(t), fresh = await fixture(t);
  const legacy = join(dirname(x.f.path),'legacy-v1');
  await cp(x.staging,legacy,{recursive:true});
  const manifest = JSON.parse(await x.io.readText(legacy,'manifest.json'));
  for (const file of manifest.files.filter(file=>file.kind==='data' && file.path!=='data/road-route-segments.json' && file.path!=='data/photo-memory-pins.json')) {
    await rewriteData(x.io,legacy,file.path,data=>{data.format_version=1;});
  }
  await rewriteManifest(x.io,legacy,m=>{
    stripTags(m);m.format_version=1;m.schema_version=10;delete m.counts.road_route_segments;delete m.counts.photo_memory_pins;delete m.counts.memories;delete m.counts.memory_media;
    m.files=m.files.filter(f=>!['data/memories.json','data/memory-media.json'].includes(f.path)).filter(file=>file.path!=='data/road-route-segments.json' && file.path!=='data/photo-memory-pins.json');
  });
  await unlink(join(legacy,'data/road-route-segments.json'));
  const files = new MediaFiles(join(dirname(fresh.path),'legacy-media'));
  await restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io:x.io,archiveRoot:legacy,destinationMedia:files,newStagingId:randomUUID});
  await fresh.database.close();
  const connection = new NodeConnection(fresh.path);
  try {
    assert.equal((await connection.getFirstAsync('SELECT id FROM vaults')).id,x.f.vault.id);
    assert.equal((await connection.getFirstAsync('SELECT count(*) n FROM road_route_segments')).n,0);
    assert.equal((await connection.getFirstAsync('PRAGMA user_version')).user_version,15);
    assert.equal((await connection.getFirstAsync('PRAGMA integrity_check')).integrity_check,'ok');
    assert.deepEqual(await connection.getAllAsync('PRAGMA foreign_key_check'),[]);
    assert.deepEqual(await readFile(files.uri(x.ids.relative)),x.ids.bytes);
  } finally { await connection.closeAsync(); }
});

 test('v3 photo memories roundtrip with shared bytes, tombstones, pin-only trips and escaped journal text',async t=>{
  const f=await fixture(t),io=new NodeIO(),files=new MediaFiles(join(dirname(f.path),'pin-source')),ids=await seed(f,files);
  const pins=new PhotoMemoryRepository(f.database,f.vault.id,randomUUID),trip=await f.trips.createTripDraft({title:'Pin only'});
  const a=await pins.save(trip.id,{mediaId:ids.media,coordinate:[0,0],note:'<script>private memory</script>'});
  const b=await pins.save(ids.trip,{mediaId:ids.media,coordinate:[180,90],note:null});await pins.remove(ids.trip,b);
  await pins.save(ids.trashedTrip,{mediaId:ids.media,coordinate:[77,31],note:null}).then(()=>assert.fail('trashed trip accepted'),()=>{});
  const root=join(dirname(f.path),'pins-export');const result=await createPortableExport({database:f.database,vaultId:f.vault.id,io,mediaFiles:files,stagingRoot:root});
  assert.equal(result.manifest.counts.photo_memory_pins,2);assert.equal(result.manifest.media_count,1);
  assert.equal(result.manifest.files.filter(f=>f.kind==='media-original').length,1);
  const geo=JSON.parse(await io.readText(root,'routes/routes.geojson')).features.filter(f=>f.properties.kind==='photo_memory');
  assert.equal(geo.length,1);assert.deepEqual(geo[0].geometry.coordinates,[0,0]);assert.equal(geo[0].properties.media_id,ids.media);
  const html=await io.readText(root,'journal/index.html');assert.match(html,/&lt;script&gt;private memory/);assert.doesNotMatch(html,/<script>private memory/);
  const fresh=await fixture(t),dest=new MediaFiles(join(dirname(fresh.path),'pins-restored'));
  await restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io,archiveRoot:root,destinationMedia:dest,newStagingId:randomUUID});
  assert.deepEqual(await fresh.connection.getAllAsync('SELECT * FROM photo_memory_pins ORDER BY id'),await f.connection.getAllAsync('SELECT * FROM photo_memory_pins ORDER BY id'));
  assert.deepEqual(await readFile(dest.uri(ids.relative)),ids.bytes);
  const reopened=new PhotoMemoryRepository(fresh.database,f.vault.id,randomUUID);assert.equal((await reopened.list(trip.id))[0].id,a);
  await reopened.remove(trip.id,a);assert.deepEqual(await readFile(dest.uri(ids.relative)),ids.bytes);
 });

 test('v3 pin validation rejects dangling/cross-vault references, invalid coordinates, oversized notes and older-format smuggling',async t=>{
  const x=await exported(t);const template={id:randomUUID(),vault_id:x.f.vault.id,trip_id:x.ids.trip,media_id:x.ids.media,longitude:77,latitude:31,note:null,created_at:stamp,updated_at:stamp,deleted_at:null};
  const mutations=[r=>r.media_id=randomUUID(),r=>r.trip_id=randomUUID(),r=>r.vault_id=randomUUID(),r=>r.longitude=181,r=>r.latitude=null,r=>r.note='x'.repeat(10001),r=>r.created_at='not a date',r=>r.stop_id=x.ids.stop];
  for(const [i,mutate] of mutations.entries()){
    const root=join(dirname(x.f.path),`bad-pin-${i}`);await cp(x.staging,root,{recursive:true});const pin={...template};mutate(pin);
    await rewriteData(x.io,root,'data/photo-memory-pins.json',d=>d.records=[pin]);await rewriteManifest(x.io,root,m=>m.counts.photo_memory_pins=1);
    await assert.rejects(inspectPortableRestore(x.io,root));
  }
  await rewriteManifest(x.io,x.published,m=>{stripTags(m);m.format_version=2;m.schema_version=11;delete m.counts.memories;delete m.counts.memory_media;m.files=m.files.filter(f=>!['data/memories.json','data/memory-media.json'].includes(f.path));});
  await assert.rejects(inspectPortableRestore(x.io,x.published),/require portable format v3/);
 });

 test('v2 archives restore with no invented pins through schema 13',async t=>{
  const x=await exported(t),manifest=JSON.parse(await x.io.readText(x.staging,'manifest.json'));
  for(const file of manifest.files.filter(f=>f.kind==='data'&&f.path!=='data/photo-memory-pins.json')) await rewriteData(x.io,x.staging,file.path,d=>d.format_version=2);
  await rewriteManifest(x.io,x.staging,m=>{stripTags(m);m.format_version=2;m.schema_version=11;delete m.counts.photo_memory_pins;delete m.counts.memories;delete m.counts.memory_media;m.files=m.files.filter(f=>!['data/memories.json','data/memory-media.json'].includes(f.path)).filter(f=>f.path!=='data/photo-memory-pins.json');});
  const fresh=await fixture(t),dest=new MediaFiles(join(dirname(fresh.path),'legacy-v2'));
  await restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io:x.io,archiveRoot:x.staging,destinationMedia:dest,newStagingId:randomUUID});
  assert.deepEqual(await fresh.connection.getAllAsync('SELECT * FROM photo_memory_pins'),[]);
  assert.deepEqual(await readFile(dest.uri(x.ids.relative)),x.ids.bytes);
 });


test('v4 written memories roundtrip dates, context, shared originals and independent tombstones',async t=>{
  const {MemoryRepository}=await import('../../.expo/step1-tests/features/memories/repository.js');
  const {SearchRepository}=await import('../../.expo/step1-tests/features/search/repository.js');
  const f=await fixture(t),io=new NodeIO(),source=new MediaFiles(join(dirname(f.path),'written-source')),ids=await seed(f,source);
  const repo=new MemoryRepository(f.database,f.vault.id,randomUUID);
  const input={title:'<Memory> & friends',body:'An orchard recollection.\nSecond paragraph.',dates:approximate,dayId:ids.day,stopId:null,mediaIds:[ids.media]};
  await repo.save(ids.trip,input);
  const removed=await repo.save(ids.trip,{...input,title:'Removed written memory',dates:null});await repo.remove(ids.trip,removed);
  await f.trips.restoreTrip(ids.trashedTrip);
  await repo.save(ids.trashedTrip,{...input,title:'Trashed trip recollection',dates:unknown,dayId:null,stopId:ids.trashStop});
  await f.trips.trashTrip(ids.trashedTrip);
  const root=join(dirname(f.path),'written-export');const result=await createPortableExport({database:f.database,vaultId:f.vault.id,io,mediaFiles:source,stagingRoot:root});
  assert.equal(result.manifest.format_version,5);assert.equal(result.manifest.counts.memories,3);assert.equal(result.manifest.media_count,1);
  const html=await io.readText(root,'journal/index.html');assert.match(html,/&lt;Memory&gt; &amp; friends/);assert.match(html,/orchard recollection/);assert.match(html,/~2009/);
  const fresh=await fixture(t),dest=new MediaFiles(join(dirname(fresh.path),'written-restored'));
  await restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io,archiveRoot:root,destinationMedia:dest,newStagingId:randomUUID});
  for(const table of ['memories','memory_media']) {
    const normalize=rows=>rows.map(r=>({...r,...('dates_json' in r?{dates_json:r.dates_json?JSON.parse(r.dates_json):null}:{})}));
    assert.deepEqual(normalize(await fresh.connection.getAllAsync('SELECT * FROM '+table+' ORDER BY id')),normalize(await f.connection.getAllAsync('SELECT * FROM '+table+' ORDER BY id')));
  }
  const restored=new MemoryRepository(fresh.database,f.vault.id,randomUUID),search=new SearchRepository(fresh.database,f.vault.id);
  assert.equal((await restored.list(ids.trip)).length,1);assert.deepEqual(await restored.list(ids.trashedTrip),[]);assert.equal((await search.search('orchard')).length,1);
  assert.deepEqual(await readFile(dest.uri(ids.relative)),ids.bytes);
});

test('legacy v3 restores photo pins and no invented written memories',async t=>{
  const x=await exported(t),legacy=join(dirname(x.f.path),'legacy-v3');await cp(x.staging,legacy,{recursive:true});
  const pin={id:randomUUID(),vault_id:x.f.vault.id,trip_id:x.ids.trip,media_id:x.ids.media,longitude:0,latitude:0,note:'Legacy v3 pin',created_at:stamp,updated_at:stamp,deleted_at:null};
  await rewriteData(x.io,legacy,'data/photo-memory-pins.json',d=>d.records=[pin]);await rewriteManifest(x.io,legacy,m=>m.counts.photo_memory_pins=1);
  const manifest=JSON.parse(await x.io.readText(legacy,'manifest.json'));
  for(const file of manifest.files.filter(f=>f.kind==='data'&&!['data/memories.json','data/memory-media.json'].includes(f.path)))await rewriteData(x.io,legacy,file.path,d=>d.format_version=3);
  await rewriteManifest(x.io,legacy,m=>{stripTags(m);m.format_version=3;m.schema_version=12;delete m.counts.memories;delete m.counts.memory_media;m.files=m.files.filter(f=>!['data/memories.json','data/memory-media.json'].includes(f.path));});
  const fresh=await fixture(t),files=new MediaFiles(join(dirname(fresh.path),'v3-media'));
  await restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io:x.io,archiveRoot:legacy,destinationMedia:files,newStagingId:randomUUID});
  assert.deepEqual(await fresh.connection.getAllAsync('SELECT * FROM memories'),[]);assert.deepEqual(await fresh.connection.getAllAsync('SELECT * FROM memory_media'),[]);
  assert.equal((await fresh.connection.getFirstAsync('SELECT id FROM photo_memory_pins')).id,pin.id);
  assert.deepEqual(await readFile(files.uri(x.ids.relative)),x.ids.bytes);
});

test('v4 memory validation rejects invalid dates, cross-trip context, dangling photos and version smuggling',async t=>{
  const x=await exported(t),memory={id:randomUUID(),vault_id:x.f.vault.id,trip_id:x.ids.trip,kind:'memory',title:'Validated',body:'Written text',dates:null,day_id:null,stop_id:null,created_at:stamp,updated_at:stamp,deleted_at:null};
  const cases=[{...memory,title:''},{...memory,dates:{...approximate,start:{precision:'day',value:'2009-02-30'}}},{...memory,day_id:x.ids.day,stop_id:x.ids.stop},{...memory,stop_id:x.ids.trashStop},{...memory,vault_id:randomUUID()},{...memory,updated_at:'yesterday'}];
  for(const [index,value] of cases.entries()) {
    const root=join(dirname(x.f.path),'bad-memory-'+index);await cp(x.staging,root,{recursive:true});await rewriteData(x.io,root,'data/memories.json',d=>d.records=[value]);await rewriteManifest(x.io,root,m=>m.counts.memories=1);
    await assert.rejects(inspectPortableRestore(x.io,root));
  }
  const root=join(dirname(x.f.path),'bad-attachment');await cp(x.staging,root,{recursive:true});
  await rewriteData(x.io,root,'data/memories.json',d=>d.records=[memory]);await rewriteData(x.io,root,'data/memory-media.json',d=>d.records=[{id:randomUUID(),vault_id:x.f.vault.id,memory_id:memory.id,media_id:randomUUID(),created_at:stamp,updated_at:stamp,deleted_at:null}]);
  await rewriteManifest(x.io,root,m=>{m.counts.memories=1;m.counts.memory_media=1;});await assert.rejects(inspectPortableRestore(x.io,root),/Broken reference/);
  await rewriteManifest(x.io,x.published,m=>{stripTags(m);m.format_version=3;m.schema_version=12;});await assert.rejects(inspectPortableRestore(x.io,x.published),/require portable format v4/);
});

test('v5 HEIC and HEIF originals survive export/restore byte-identically',async t=>{
  for(const ext of ['heic','heif']) {
    const f=await fixture(t),io=new NodeIO(),files=new MediaFiles(join(dirname(f.path),'heic-source')),ids=await seed(f,files,ext);
    const root=join(dirname(f.path),'heic-export');const exported=await createPortableExport({database:f.database,vaultId:f.vault.id,io,mediaFiles:files,stagingRoot:root});
    assert.equal(exported.manifest.format_version,5);assert.equal(exported.manifest.schema_version,15);
    const inspected=await inspectPortableRestore(io,root);assert.equal(inspected.manifest.media_count,1);
    const fresh=await fixture(t),restored=new MediaFiles(join(dirname(fresh.path),'heic-restored'));
    await restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io,archiveRoot:root,destinationMedia:restored,newStagingId:randomUUID});
    assert.deepEqual(await readFile(restored.uri(ids.relative)),ids.bytes);
    assert.ok(await restored.verify(ids.relative,ids.hash,ids.bytes.length));
    assert.equal((await fresh.connection.getFirstAsync('SELECT extension FROM media')).extension,ext);
  }
});

test('pre-HEIC v4 schema 13 archives still restore',async t=>{
  const x=await exported(t);
  for(const f of x.result.manifest.files.filter(f=>f.kind==='data'))await rewriteData(x.io,x.published,f.path,d=>d.format_version=4);
  await rewriteManifest(x.io,x.published,m=>{stripTags(m);m.format_version=4;m.schema_version=13;});
  const fresh=await fixture(t),files=new MediaFiles(join(dirname(fresh.path),'v4-schema13'));
  await restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io:x.io,archiveRoot:x.published,destinationMedia:files,newStagingId:randomUUID});
  assert.deepEqual(await readFile(files.uri(x.ids.relative)),x.ids.bytes);
});


test('v5 tags roundtrip stable memberships, parent trash and independent deletion; journal escapes names',async t=>{
 const x=await exported(t);const {TagRepository}=await import('../../.expo/step1-tests/features/tags/repository.js');
 const {MemoryRepository}=await import('../../.expo/step1-tests/features/memories/repository.js');
 const tags=new TagRepository(x.f.database,x.f.vault.id,randomUUID),memories=new MemoryRepository(x.f.database,x.f.vault.id,randomUUID);
 const memory=await memories.save(x.ids.trip,{title:'Tagged memory',body:'Written history',dates:null,dayId:null,stopId:null,mediaIds:[x.ids.media]});
 const a=await tags.create('<Hiking>'),b=await tags.create('Removed'),c=await tags.create('Detached');
 for(const g of [a,b,c])for(const target of [{kind:'trip',id:x.ids.trip},{kind:'memory',id:memory}])await tags.setAttached(target,g.id,true);
 await tags.remove(b.id);await tags.setAttached({kind:'memory',id:memory},c.id,false);await x.f.trips.trashTrip(x.ids.trip);
 const root=join(dirname(x.f.path),'tags-export');await createPortableExport({database:x.f.database,vaultId:x.f.vault.id,io:x.io,mediaFiles:x.sourceMedia,stagingRoot:root});
 assert.match(await x.io.readText(root,'journal/index.html'),/&lt;Hiking&gt;/);
 const fresh=await fixture(t),files=new MediaFiles(join(dirname(fresh.path),'tags-media'));
 await restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io:x.io,archiveRoot:root,destinationMedia:files,newStagingId:randomUUID});
 for(const table of ['tags','trip_tags','memory_tags'])assert.deepEqual(await fresh.connection.getAllAsync(`SELECT * FROM ${table} ORDER BY id`),await x.f.connection.getAllAsync(`SELECT * FROM ${table} ORDER BY id`));
 const {TripRepository}=await import('../../.expo/step1-tests/features/trips/repository.js');await new TripRepository(fresh.database,x.f.vault.id,randomUUID).restoreTrip(x.ids.trip);
 assert.deepEqual((await new TagRepository(fresh.database,x.f.vault.id,randomUUID).forTarget({kind:'memory',id:memory})).map(g=>g.id),[a.id]);
 assert.deepEqual(await readFile(files.uri(x.ids.relative)),x.ids.bytes);
});
test('v5 rejects malformed names, duplicate memberships, dangling tags and v4 smuggling before mutation',async t=>{
 const x=await exported(t);const {TagRepository}=await import('../../.expo/step1-tests/features/tags/repository.js');const tags=new TagRepository(x.f.database,x.f.vault.id,randomUUID);
 const g=await tags.create('Original');await tags.setAttached({kind:'trip',id:x.ids.trip},g.id,true);
 const root=join(dirname(x.f.path),'tag-validation');await createPortableExport({database:x.f.database,vaultId:x.f.vault.id,io:x.io,mediaFiles:x.sourceMedia,stagingRoot:root});
 for(const [path,mutate,expected] of [
  ['data/tags.json',d=>d.records[0].normalized_name='forged',/normalized/],
  ['data/trip-tags.json',d=>d.records[0].tag_id=randomUUID(),/Broken reference/],
  ['data/trip-tags.json',d=>d.records.push({...d.records[0],id:randomUUID()}),/Duplicate tag membership/],
 ]){await cp(root,x.published,{recursive:true,force:true});await rewriteData(x.io,x.published,path,mutate);await rewriteManifest(x.io,x.published,m=>{if(path.includes('trip-tags'))m.counts.trip_tags=mutate.toString().includes('push')?2:1;});await assert.rejects(inspectPortableRestore(x.io,x.published),expected);}
 await cp(root,x.published,{recursive:true,force:true});await rewriteManifest(x.io,x.published,m=>{m.format_version=4;m.schema_version=14;});await assert.rejects(inspectPortableRestore(x.io,x.published),/Tags require portable format v5/);
});
test('legacy v4 schema 14 restores HEIC data with empty tags',async t=>{
 const f=await fixture(t),io=new NodeIO(),files=new MediaFiles(join(dirname(f.path),'old-v4')),ids=await seed(f,files,'heic');
 const root=join(dirname(f.path),'v4-heic');const result=await createPortableExport({database:f.database,vaultId:f.vault.id,io,mediaFiles:files,stagingRoot:root});
 for(const file of result.manifest.files.filter(f=>f.kind==='data'))await rewriteData(io,root,file.path,d=>d.format_version=4);
 await rewriteManifest(io,root,m=>{stripTags(m);m.format_version=4;m.schema_version=14;});
 const fresh=await fixture(t),dest=new MediaFiles(join(dirname(fresh.path),'restored'));
 await restorePortableArchive({database:fresh.database,currentVaultId:fresh.vault.id,io,archiveRoot:root,destinationMedia:dest,newStagingId:randomUUID});
 assert.equal((await fresh.connection.getFirstAsync('SELECT count(*) n FROM tags')).n,0);assert.deepEqual(await readFile(dest.uri(ids.relative)),ids.bytes);
});

test('restore refuses a different valid backup at the reviewed location before staging media', async t => {
  const original = await exported(t), replacement = await exported(t);
  const fresh = await fixture(t);
  const destination = new MediaFiles(join(dirname(fresh.path), 'reviewed-vault'));
  const { io, staging } = original;
  const preview = await inspectPortableRestore(io, staging);
  assert.notEqual(preview.manifest.vault.id, replacement.f.vault.id);
  await cp(replacement.staging, staging, { recursive: true });
  const input = {
    database: fresh.database, currentVaultId: fresh.vault.id, io, archiveRoot: staging,
    destinationMedia: destination, newStagingId: randomUUID, expectedToken: preview.token,
  };
  await assert.rejects(restorePortableArchive(input), /changed since review/);
  assert.equal((await fresh.connection.getFirstAsync('SELECT id FROM vaults')).id, fresh.vault.id);
  assert.equal((await fresh.connection.getFirstAsync('SELECT COUNT(*) AS total FROM trips')).total, 0);
  assert.equal(await destination.exists(original.ids.relative), false);
  assert.deepEqual(destination.removed, []);
});

test('restore rejects edited records even when the vault ID and summary are unchanged', async t => {
  const x = await exported(t), fresh = await fixture(t);
  const preview = await inspectPortableRestore(x.io, x.staging);
  await rewriteData(x.io, x.staging, 'data/trips.json', doc => { doc.records[0].title = 'Changed'; });
  const updated = await inspectPortableRestore(x.io, x.staging);
  assert.deepEqual(updated.summary, preview.summary);
  const input = {
    database: fresh.database, currentVaultId: fresh.vault.id, io: x.io, archiveRoot: x.staging,
    destinationMedia: new MediaFiles(join(dirname(fresh.path), 'retry')), newStagingId: randomUUID,
  };
  await assert.rejects(restorePortableArchive({ ...input, expectedToken: preview.token }), /changed since review/);
  const restored = await restorePortableArchive({ ...input, expectedToken: updated.token });
  assert.equal(restored.vaultId, x.f.vault.id);
});

test('inspection verifies the exact entity text it parses after provider verification', async t => {
  const x = await exported(t);
  const read = x.io.readText.bind(x.io);
  x.io.readText = async (root, path) => {
    const contents = await read(root, path);
    return path === 'data/trips.json' ? contents.replace('College trip', 'Altered trip') : contents;
  };
  await assert.rejects(inspectPortableRestore(x.io, x.staging), /Checksum mismatch: data\/trips.json/);
});

test('interrupted restore verifies an already published original before retrying', async t => {
  const x = await exported(t), fresh = await fixture(t);
  const destination = new MediaFiles(join(dirname(fresh.path), 'resume'));
  const preview = await inspectPortableRestore(x.io, x.staging);
  const input = {
    database: fresh.database, currentVaultId: fresh.vault.id, io: x.io, archiveRoot: x.staging,
    destinationMedia: destination, newStagingId: randomUUID, expectedToken: preview.token,
  };
  const publish = destination.publish.bind(destination);
  destination.publish = async (...args) => {
    await publish(...args);
    throw new Error('Interrupted after publication');
  };
  await assert.rejects(restorePortableArchive(input), /Interrupted after publication/);
  assert.equal((await fresh.connection.getFirstAsync('SELECT id FROM vaults')).id, fresh.vault.id);
  assert.equal(await destination.exists(x.ids.relative), true);
  assert.equal(await destination.exists(destination.removed[0]), false);

  // A same-length conflict must not be reused, overwritten, or attached to SQLite.
  const path = destination.uri(x.ids.relative), conflict = Buffer.alloc(x.ids.bytes.length, 1);
  await writeFile(path, conflict);
  await assert.rejects(restorePortableArchive(input), /Existing original conflicts/);
  assert.deepEqual(await readFile(path), conflict);
  assert.equal((await fresh.connection.getFirstAsync('SELECT COUNT(*) AS total FROM media')).total, 0);

  await writeFile(path, x.ids.bytes);
  destination.failCopy = true;
  await restorePortableArchive(input);
  assert.equal((await fresh.connection.getFirstAsync('SELECT sha256 FROM media')).sha256, x.ids.hash);
});
