// Only Cron and the single-concurrency private queue invoke the scanner.
//
// What the archive keeps (docs/production/comic-artwork-backups.md):
//  - Scope: Comic Studio artwork in both buckets, reference photos and uploads included (they are part of a comic's
//    book). Never quarantine (`q/…`: moderators only, on a 90-day hold the archive must not outlive) or Image Studio
//    pictures (`u/<id>/standalone/…`). The manifest SQL leaves them out; this filter holds until that SQL is applied,
//    and the sweep removes copies made before it.
//  - Retention: a source object that disappears gets a `gone-<ms>.json` marker beside its manifests; the first scan
//    RETENTION_MS after the marker deletes every archived version. An object seen again drops its marker. A photo
//    someone added to a comic (the ref lane: reference photos, a handmade book's photos and the pages cut from them)
//    gets a `gone-<ms>-photo.json` marker and goes at the next scan that still finds it gone, not 30 days later:
//    "Remove the photos of the book" means the family's photos leave the archive too.
//  - Failures: an object whose source read keeps failing no longer stalls every later backup. From a page's
//    SKIP_AFTER_ATTEMPTS-th delivery it is recorded in the scan's failures and the checkpoint moves past it; status
//    reads 'failed' once one object has failed PERSISTENT_SCANS scans in a row, and a scan still running reads no
//    better than the last completed one. Archive-side and security errors still stop the page.
const SOURCE_ORIGIN = 'https://bdjfmxfmhqhzvgrhbbzm.supabase.co';
const BUCKETS = ['comic-assets', 'comic-private'];
const BATCH = 30;
const SIX_HOURS = 6 * 60 * 60_000;
export const RETENTION_MS = 30 * 24 * 60 * 60_000;
export const SKIP_AFTER_ATTEMPTS = 3;
export const PERSISTENT_SCANS = 3;
/** Sweep reads, writes and delete calls one batch may spend; the rest waits for the next scan. */
export const SWEEP_ACTIONS = 100;
const SWEEP_LIST_PAGES = 10;
const FAILURE_LIST_MAX = 500;
const OUT_OF_SCOPE = /^(?:q\/|u\/[^/]+\/standalone\/)/;
/** True for a source object the archive keeps. */
export const inScope = name => typeof name === 'string' && name !== '' && !OUT_OF_SCOPE.test(name);
// A source-side failure of one object: recorded and skipped from the third delivery. Anything else stops the page.
const ITEM_ERRORS = new Set(['source_read','source_changed','size','source_transport','source_buffer','upstream_request','upstream_timeout','manifest','manifest_shape','manifest_json']);
const itemErrorCode = error => error instanceof BackupError && ITEM_ERRORS.has(error.message) ? error.message : null;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const VERSION_LEAF = /^[0-9a-f]{64}\.json$/;
const GONE_LEAF = /^gone-(\d{1,15})(-photo)?\.json$/;
/** The ref lane: photos people add to a comic and what is cut from them (a handmade book's photos and page flats). */
const PHOTO_LANE = /^u\/[^/]+\/p\/[^/]+\/ref\//;
/** True for an archived name whose copies go at the next scan that still finds it gone. */
export const isPhoto = name => typeof name === 'string' && PHOTO_LANE.test(name);
const STATE = 'control/state.json';
const STATUS = 'control/status.json';
const CHECKSUM = /^[0-9a-f]{64}$/;
const encoder = new TextEncoder();
const hex = bytes => [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2,'0')).join('');
const sha = async value => hex(await crypto.subtle.digest('SHA-256',encoder.encode(value)));
const normalizedEtag = value => typeof value === 'string' ? value.replace(/^W\//,'').replace(/^"|"$/g,'').toLowerCase() : '';
const jsonOptions = { httpMetadata: {contentType:'application/json',cacheControl:'no-store'} };
class BackupError extends Error { constructor(code) { super(code); this.name='BackupError'; } }
const ERRORS = new Set(['manifest','manifest_shape','origin','source_read','source_changed','size','archive','integrity','verification','checkpoint','manifest_transport','source_transport','source_buffer','digest','r2_write','r2_read','manifest_write','control_write','manifest_fetch','manifest_json','source_http','upstream_request','upstream_timeout']);

async function stage(code, action) {
  try { return await action(); }
  catch (err) { throw err instanceof BackupError ? err : new BackupError(code); }
}

async function checksum(body) {
  const sink = new crypto.DigestStream('SHA-256');
  await body.pipeTo(sink);
  return hex(await sink.digest);
}

// An R2 body must have a known length. Backpressure lets large originals stream
// within the Worker memory limit. Both paths consume the same source bytes.
async function storeAndHash(r2, key, body, size, contentType) {
  const fixed = new FixedLengthStream(size);
  const digest = new crypto.DigestStream('SHA-256');
  const reader=body.getReader(), output=fixed.writable.getWriter(), hasher=digest.getWriter();
  const copy = async () => {
    for (;;) {
      const part=await reader.read();
      if (part.done) break;
      // Wait for both destinations before reading the next chunk. ReadableStream.tee()
      // could otherwise buffer an entire large object behind the slower R2 writer.
      await Promise.all([output.write(part.value),hasher.write(part.value)]);
    }
    await Promise.all([output.close(),hasher.close()]);
  };
  try {
    await Promise.all([copy(),r2.put(key,fixed.readable,{httpMetadata:{contentType}})]);
    return hex(await digest.digest);
  } catch (error) {
    await Promise.allSettled([reader.cancel(),output.abort(),hasher.abort()]);
    throw error;
  }
}

function sourceAddress(item) {
  let target;
  try { target=new URL(item.signedUrl); } catch { throw new BackupError('origin'); }
  if (target.origin!==SOURCE_ORIGIN || target.username || target.password || !target.pathname.startsWith('/storage/v1/object/sign/'+item.bucket+'/')) {
    throw new BackupError('origin');
  }
  return target.href;
}

async function boundedBuffer(body,expected) {
  const out=new Uint8Array(expected);
  const reader=body.getReader();
  let length=0;
  for (;;) {
    const part=await reader.read();
    if (part.done) break;
    if (length+part.value.length>expected) { await reader.cancel(); throw new BackupError('size'); }
    out.set(part.value,length);
    length+=part.value.length;
  }
  if (length!==expected) throw new BackupError('size');
  return out;
}
async function hashArchive(obj) {
  if (obj.size>4*1024*1024) return checksum(obj.body);
  return hex(await crypto.subtle.digest('SHA-256',await boundedBuffer(obj.body,obj.size)));
}

async function sourceFetch(url, options, timeoutMs) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),timeoutMs);
  try { return await fetch(url,{...options,redirect:'manual',signal:controller.signal}); }
  catch { throw new BackupError(controller.signal.aborted?'upstream_timeout':'upstream_request'); }
  finally { clearTimeout(timer); }
}

async function getPage(env, bucket, afterId, limit=BATCH) {
  const response = await sourceFetch(SOURCE_ORIGIN+'/functions/v1/comic-artwork-backup-source', {
    method:'POST',
    headers:{'content-type':'application/json',Authorization:'Bearer '+env.SOURCE_ANON_KEY,'X-Backup-Token':env.BACKUP_TOKEN},
    body:JSON.stringify({bucket,afterId,limit})
  },25_000);
  if (!response.ok) throw new BackupError('manifest');
  const data=await stage('manifest_json',()=>response.json());
  if (!Array.isArray(data.items) || data.items.length>limit) throw new BackupError('manifest_shape');
  let prev=afterId??'';
  for (const item of data.items) {
    if (!item || item.bucket!==bucket || !/^[0-9a-f-]{36}$/.test(item.id) || item.id<=prev || typeof item.name!=='string' || !item.name || typeof item.updatedAt!=='string') throw new BackupError('manifest_shape');
    prev=item.id;
  }
  return data.items;
}

async function verifySourceRevision(env,item) {
  const id=BigInt('0x'+item.id.replaceAll('-',''));
  const priorId=id===0n ? null : (id-1n).toString(16).padStart(32,'0').replace(/^(........)(....)(....)(....)(............)$/,'$1-$2-$3-$4-$5');
  const [observed]=await getPage(env,item.bucket,priorId,1);
  if (!observed || observed.id!==item.id || observed.version!==item.version || observed.updatedAt!==item.updatedAt ||
    observed.name!==item.name || observed.size!==item.size || observed.etag!==item.etag) throw new BackupError('source_changed');
}

async function copyObject(env,item) {
  const r2=env.BACKUP;
  const identity = await stage('digest',()=>sha(JSON.stringify([item.bucket,item.id,item.name,item.version,item.updatedAt,item.etag,item.size])));
  const relative=item.bucket+'/'+item.id+'/'+identity;
  const archive='art/'+relative;
  const manifest='manifests/'+relative+'.json';
  const recorded=await stage('r2_read',()=>r2.get(manifest));
  // An unreadable earlier manifest is rewritten by this copy rather than stopping the scan.
  const previous=recorded ? await recorded.json().catch(()=>null) : null;
  if (previous) {
    const data=await r2.head(archive);
    const storedHash=data?.checksums?.sha256;
    if (data && data.size===previous.size && CHECKSUM.test(previous.sha256) && (!storedHash || hex(storedHash)===previous.sha256)) {
      return {archive,sha256:previous.sha256,size:previous.size,copied:false};
    }
  }
  const response=await stage('source_transport',()=>sourceFetch(sourceAddress(item),{},100_000));
  if (!response.ok || !response.body) throw new BackupError('source_read');
  const headerSize=response.headers.get('content-length');
  const size=item.size ?? (headerSize===null ? NaN : Number(headerSize));
  if (!Number.isSafeInteger(size) || size<0 || size>5_000_000_000) throw new BackupError('size');
  const actualTag=normalizedEtag(response.headers.get('etag'));
  const expectedTag=normalizedEtag(item.etag);
  if (expectedTag && actualTag && expectedTag!==actualTag) throw new BackupError('source_changed');
  const contentType=(response.headers.get('content-type')||'application/octet-stream').slice(0,200);
  let sourceHash;
  if (size<=4*1024*1024) {
    // Fixed-size, bounded reads allow R2 to verify its SHA-256 checksum during upload.
    const bytes=await stage('source_buffer',()=>boundedBuffer(response.body,size));
    const digest=await stage('digest',()=>crypto.subtle.digest('SHA-256',bytes));
    await stage('r2_write',()=>r2.put(archive,bytes,{sha256:digest,httpMetadata:{contentType}}));
    sourceHash=hex(digest);
  } else {
    sourceHash=await stage('r2_write',()=>storeAndHash(r2,archive,response.body,size,contentType));
  }
  try {
    const stored=await stage('r2_read',()=>r2.get(archive));
    if (!stored || stored.size!==size || await stage('integrity',()=>hashArchive(stored))!==sourceHash) throw new BackupError('integrity');
    if (!expectedTag || !actualTag) await verifySourceRevision(env,item);
    // The source name stays in the private manifest. Signed URLs and credentials never do.
    const entry={schema:1,bucket:item.bucket,id:item.id,name:item.name,version:item.version??null,updatedAt:item.updatedAt,
      etag:item.etag??null,size,sha256:sourceHash,archive,contentType,copiedAt:new Date().toISOString()};
    await stage('manifest_write',()=>r2.put(manifest,JSON.stringify(entry),jsonOptions));
  } catch (error) {
    // No manifest seals this copy (a source that changed during capture keeps a new identity next time): take it back
    // out rather than leave content nothing names. The sweep also lists each id's content when it deletes one.
    await r2.delete(archive).catch(()=>{});
    throw error;
  }
  return {archive,sha256:sourceHash,size,copied:true};
}

async function verifyRestore(r2, sample) {
  if (!sample) return {verified:false,reason:'empty'};
  const original=await r2.get(sample.archive);
  if (!original || original.size!==sample.size) throw new BackupError('verification');
  const key='verification/'+crypto.randomUUID();
  try {
    let hash;
    if (original.size<=4*1024*1024) {
      const buffer=await boundedBuffer(original.body,original.size);
      const digest=await crypto.subtle.digest('SHA-256',buffer);
      await r2.put(key,buffer,{sha256:digest});
      hash=hex(digest);
    } else hash=await storeAndHash(r2,key,original.body,original.size,'application/octet-stream');
    const restored=await r2.get(key);
    if (hash!==sample.sha256 || !restored || restored.size!==sample.size || await hashArchive(restored)!==hash) throw new BackupError('verification');
    return {verified:true,bytes:restored.size,at:new Date().toISOString()};
  } finally { await r2.delete(key); }
}

function sweepTally() { return {excluded:0,removed:0,marked:0,purged:0}; }

function freshState(previous) {
  // The previous scan's failures, so an object failing again counts consecutive scans.
  const lastFailures={};
  for (const f of previous?.failures ?? []) lastFailures[f.bucket+'/'+f.id]=f.scans;
  return {schema:1,startedAt:Date.now(),completedAt:null,bucketIndex:0,afterId:null,sample:null,
    counts:Object.fromEntries(BUCKETS.map(b=>[b,{seen:0,copied:0,reused:0,bytes:0}])),
    failures:[],failureCount:0,lastFailures,lastHealth:previous ? scanHealth(previous).state : null,
    sweep:Object.fromEntries(BUCKETS.map(b=>[b,sweepTally()]))};
}

// A checkpoint written before failures and the sweep existed.
function upgrade(state) {
  state.failures??=[];
  state.failureCount??=state.failures.length;
  state.lastFailures??={};
  state.lastHealth??=null;
  state.sweep??={};
  for (const b of BUCKETS) state.sweep[b]??=sweepTally();
  return state;
}

/**
 * The archive's version manifests and gone markers for source ids in (afterId, upperId] (upperId null: to the end),
 * by id. R2 lists keys in byte order and the source lists ids in UUID order, which is the same order, so one listing
 * walks the same range as the page. A marker sorts after its id's versions, so an id whose marker was listed was
 * listed whole.
 */
async function archivedIn(r2,prefix,afterId,upperId) {
  const groups=new Map();
  let cursor;
  for (let page=0;page<SWEEP_LIST_PAGES;page++) {
    const options={prefix,limit:1000,...(cursor ? {cursor} : afterId ? {startAfter:prefix+afterId+'/~'} : {})};
    const listing=await stage('r2_read',()=>r2.list(options));
    let beyond=false;
    for (const {key} of listing.objects) {
      const rest=key.slice(prefix.length);
      const id=rest.slice(0,36), leaf=rest.slice(37);
      if (rest[36]!=='/' || !UUID.test(id)) continue;
      if (upperId && id>upperId) { beyond=true; break; }
      const group=groups.get(id) ?? {versions:[],markers:[]};
      const gone=GONE_LEAF.exec(leaf);
      if (gone) group.markers.push({key,at:Number(gone[1]),photo:!!gone[2]});
      else if (VERSION_LEAF.test(leaf)) group.versions.push(key);
      else continue;
      groups.set(id,group);
    }
    if (beyond || !listing.truncated || !listing.cursor) break;
    cursor=listing.cursor;
  }
  return groups;
}

/**
 * Every archived key of one source id: its manifests and markers, the content they name, and any other content under
 * `art/<bucket>/<id>/` (a copy interrupted between its content and its manifest names none). One R2 list.
 */
async function archiveKeys(r2,bucket,id,group) {
  const keys=new Set([
    ...group.versions.flatMap(key=>[key,'art/'+bucket+'/'+id+'/'+key.slice(key.lastIndexOf('/')+1,-'.json'.length)]),
    ...group.markers.map(m=>m.key)
  ]);
  let cursor;
  for (let page=0;page<SWEEP_LIST_PAGES;page++) {
    const listing=await stage('r2_read',()=>r2.list({prefix:'art/'+bucket+'/'+id+'/',limit:1000,...(cursor ? {cursor} : {})}));
    for (const {key} of listing.objects) keys.add(key);
    if (!listing.truncated || !listing.cursor) break;
    cursor=listing.cursor;
  }
  return [...keys];
}

/** The original name in an archived manifest; null when it cannot be read. */
async function archivedName(r2,key) {
  try { const object=await r2.get(key); const entry=object ? await object.json() : null; return typeof entry?.name==='string' ? entry.name : null; }
  catch { return null; }
}

/**
 * Retention for the page's id range. `listed` is everything the source returned for the page (out-of-scope objects
 * too, until the manifest SQL drops them). Archived ids the source no longer lists get a marker, or are deleted RETENTION_MS
 * after it; a photo's (isPhoto) are deleted by the first later scan that still finds it gone, so two scans agree before
 * anything goes; out-of-scope copies are deleted now. Idempotent: a retried page repeats nothing it already did.
 */
async function sweep(env,state,bucket,listed,lastPage) {
  const r2=env.BACKUP;
  // A bucket that reads empty from its first page may be a source that answers wrongly: its ids are marked, but
  // nothing is deleted for being gone until a scan in which the bucket lists something again.
  const mayPurge=!!state.afterId || listed.length>0;
  const tally=state.sweep[bucket];
  const present=new Set(listed.filter(item=>inScope(item.name)).map(item=>item.id));
  const excluded=new Set(listed.filter(item=>!inScope(item.name)).map(item=>item.id));
  const prefix='manifests/'+bucket+'/';
  const groups=await archivedIn(r2,prefix,state.afterId,lastPage || !listed.length ? null : listed.at(-1).id);
  let budget=SWEEP_ACTIONS;
  const doomed=[];
  for (const [id,group] of groups) {
    if (budget<=0) break;
    if (present.has(id)) {
      // Back in the source (or a marker from a read that went wrong): keep its versions.
      if (group.markers.length) { await stage('r2_write',()=>r2.delete(group.markers.map(m=>m.key))); budget--; }
      continue;
    }
    let outOfScope=excluded.has(id);
    let name=null;
    if (!outOfScope && !group.markers.length && group.versions.length) {
      name=await archivedName(r2,group.versions[0]);
      budget--;
      outOfScope=name!==null && !inScope(name);
    }
    if (outOfScope) { doomed.push(...await archiveKeys(r2,bucket,id,group)); budget--; tally.removed++; continue; }
    if (!group.markers.length) {
      const goneAt=Date.now();
      const photo=isPhoto(name);
      await stage('r2_write',()=>r2.put(prefix+id+'/gone-'+goneAt+(photo ? '-photo' : '')+'.json',JSON.stringify({schema:1,goneAt:new Date(goneAt).toISOString()}),jsonOptions));
      budget--;
      tally.marked++;
      continue;
    }
    const since=Math.min(...group.markers.map(m=>m.at));
    // A photo: marked by an earlier scan and still gone. Anything else: RETENTION_MS after its marker.
    const due=group.markers.some(m=>m.photo) ? since<state.startedAt : Date.now()-since>=RETENTION_MS;
    if (mayPurge && due) {
      doomed.push(...await archiveKeys(r2,bucket,id,group));
      budget--;
      tally.purged++;
    }
  }
  for (let i=0;i<doomed.length;i+=1000) await stage('r2_write',()=>r2.delete(doomed.slice(i,i+1000)));
}

function recordFailure(state,bucket,item,code) {
  state.failureCount++;
  if (state.failures.length>=FAILURE_LIST_MAX) return;
  const scans=(state.lastFailures[bucket+'/'+item.id] ?? 0)+1;
  state.failures.push({bucket,id:item.id,code,scans});
}

const HEALTH_RANK={ok:0,incomplete:1,failed:2};

/**
 * The scan's health: 'failed' once an object has failed PERSISTENT_SCANS scans running, 'incomplete' with any failure.
 * A scan still running starts with no failures of its own, so until it completes it reads no better than the last
 * completed scan: a persistent failure does not read 'ok' until the scan reaches that object again. `failures` counts
 * this scan's only.
 */
export function scanHealth(state) {
  const failures=state.failures ?? [];
  const persistent=failures.filter(f=>f.scans>=PERSISTENT_SCANS).length;
  const codes={};
  for (const f of failures) codes[f.code]=(codes[f.code] ?? 0)+1;
  const items=state.failureCount ?? failures.length;
  const own=persistent ? 'failed' : items ? 'incomplete' : 'ok';
  const last=state.completedAt ? null : state.lastHealth;
  return {state:HEALTH_RANK[last]>HEALTH_RANK[own] ? last : own,failures:{items,persistent,codes}};
}

export async function backupBatch(env, {attempt=1}={}) {
  const r2=env.BACKUP;
  const prior=await r2.get(STATE);
  let state=prior ? upgrade(await prior.json()) : freshState();
  if (state.completedAt) {
    if (Date.now()-state.completedAt < SIX_HOURS-5*60_000) return;
    state=freshState(state);
  }
  const bucket=BUCKETS[state.bucketIndex];
  const listed=await stage('manifest_transport',()=>getPage(env,bucket,state.afterId));
  const items=listed.filter(item=>inScope(item.name));
  state.sweep[bucket].excluded+=listed.length-items.length;
  const counts=state.counts[bucket];
  // Bound concurrent source downloads/R2 streams; checkpoint advances only after
  // the entire page is verified or, from the third delivery, recorded as failed.
  // Replays reuse immutable version objects.
  for (let i=0;i<items.length;i+=3) {
    const group=items.slice(i,i+3);
    const results=await Promise.allSettled(group.map(item=>copyObject(env,item)));
    results.forEach((result,k)=>{
      if (result.status!=='fulfilled') {
        const code=itemErrorCode(result.reason);
        if (!code || attempt<SKIP_AFTER_ATTEMPTS) throw result.reason;
        recordFailure(state,bucket,group[k],code);
        return;
      }
      const file=result.value;
      counts.seen++;
      counts[file.copied?'copied':'reused']++;
      counts.bytes+=file.size;
      // Reservoir sampling gives every verified source record a chance at the
      // independent restore drill, including on scans where all bytes were reused.
      const random=crypto.getRandomValues(new Uint32Array(1))[0]/2**32;
      if (!state.sample || random < 1/(state.counts[BUCKETS[0]].seen+state.counts[BUCKETS[1]].seen)) {
        state.sample={archive:file.archive,sha256:file.sha256,size:file.size};
      }
    });
  }
  const lastPage=listed.length<BATCH;
  await sweep(env,state,bucket,listed,lastPage);
  if (lastPage) { state.bucketIndex++; state.afterId=null; }
  else state.afterId=listed.at(-1).id;
  if (state.bucketIndex===BUCKETS.length) {
    const restore=await verifyRestore(r2,state.sample);
    state.completedAt=Date.now();
    state.restore=restore;
    state.sample=null;
  }
  const condition=prior?{etagMatches:prior.etag}:{etagDoesNotMatch:'*'};
  const saved=await stage('control_write',()=>r2.put(STATE,JSON.stringify(state),{...jsonOptions,onlyIf:condition}));
  if (!saved) throw new BackupError('checkpoint');
  const health=scanHealth(state);
  // Counts, ids-free failure totals and sweep tallies only: no names, paths or ids.
  const status={schema:1,startedAt:state.startedAt,completedAt:state.completedAt,checkedAt:Date.now(),counts:state.counts,
    restore:state.restore??null,state:health.state,lastScanState:state.lastHealth??null,failures:health.failures,sweep:state.sweep};
  await r2.put(STATUS,JSON.stringify(status),jsonOptions);
  if (!state.completedAt) await env.TASKS.send({scan:true});
  else console.log(JSON.stringify({event:'artwork_backup_complete',counts:state.counts,restore:state.restore.verified,state:health.state,failures:health.failures.items}));
}

export default {
  async scheduled(_event, env) { await env.TASKS.send({scan:true}); },
  async queue(batch, env) {
    // The delivery's attempt (1 on first delivery): from the third, failing objects are recorded and skipped.
    const attempt=Math.max(1,...(batch.messages ?? []).map(message=>Number(message?.attempts) || 1));
    try { await backupBatch(env,{attempt}); batch.ackAll(); }
    catch (error) {
      const code=error instanceof BackupError && ERRORS.has(error.message) ? error.message : 'archive';
      console.warn(JSON.stringify({event:'artwork_backup_retry',code}));
      await env.BACKUP.put('control/last-error.json',JSON.stringify({code,at:Date.now()}),jsonOptions);
      batch.retryAll({delaySeconds:60});
    }
  },
  // No routing, source reads, or restore interface through HTTP.
  fetch() { return new Response(null,{status:404}); }
};
