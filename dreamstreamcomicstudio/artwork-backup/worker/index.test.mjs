// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHash, webcrypto } from 'node:crypto';
import worker, { backupBatch, inScope, isPhoto, RETENTION_MS, scanHealth, SKIP_AFTER_ATTEMPTS } from './index.mjs';

const publicBucket='comic-assets', privateBucket='comic-private';
const base='https://bdjfmxfmhqhzvgrhbbzm.supabase.co';
const id='a1111111-2222-4444-8888-999999999999';
const encryptedName='example/story panel.png';
const updatedAt='2026-01-01T01:00:00Z';
const marker={id,bucket:publicBucket,name:encryptedName,version:'one',size:4,etag:'tag',updatedAt,signedUrl:base+'/storage/v1/object/sign/comic-assets/demo?token=short-lived'};
const fromText=s=>new TextEncoder().encode(s);
class FakeR2 {
  memory=new Map();
  writes=0;
  corrupt=false;
  async head(key) {
    const row=this.memory.get(key);
    return row?{size:row.bytes.length,etag:row.etag}:null;
  }
  async get(key) {
    const row=this.memory.get(key);
    if (!row) return null;
    const bytes=this.corrupt && key.startsWith('art/') ? fromText('oops'):row.bytes;
    return {size:bytes.length,etag:row.etag,body:new Response(bytes).body,json:async()=>JSON.parse(new TextDecoder().decode(bytes))};
  }
  async put(key,value,opts) {
    const found=this.memory.get(key);
    const condition=opts?.onlyIf;
    if (condition?.etagMatches && condition.etagMatches!==found?.etag || condition?.etagDoesNotMatch==='*' && found) return null;
    const bytes=new Uint8Array(await new Response(value).arrayBuffer());
    this.memory.set(key,{bytes,etag:String(++this.writes)});
    return {};
  }
  async delete(keys) { for (const key of [].concat(keys)) this.memory.delete(key); }
  // R2's listing: byte-ordered keys under a prefix, from startAfter or an opaque cursor, at most `limit` at a time.
  async list({prefix='',limit=1000,startAfter,cursor}={}) {
    const keys=[...this.memory.keys()].filter(k=>k.startsWith(prefix)).sort();
    let from=cursor!==undefined ? Number(cursor) : startAfter!==undefined ? keys.findIndex(k=>k>startAfter) : 0;
    if (from<0) from=keys.length;
    const page=keys.slice(from,from+limit), next=from+page.length;
    return {objects:page.map(key=>({key})),truncated:next<keys.length,...(next<keys.length?{cursor:String(next)}:{})};
  }
}
let state,items,privateItems,download,clock;
beforeEach(()=>{
  vi.stubGlobal('crypto',webcrypto);
  state={BACKUP:new FakeR2(),TASKS:{send:vi.fn()},BACKUP_TOKEN:'test-reader',SOURCE_ANON_KEY:'test-anon'};
  items=[marker];
  privateItems=[];
  download=vi.fn(()=>new Response(fromText('abcd'),{headers:{etag:'"tag"','content-length':'4'}}));
  vi.stubGlobal('fetch',vi.fn(async (url,opts)=>{
    if(!String(url).includes('/functions/'))return download(url,opts);
    const request=JSON.parse(opts.body);
    expect(opts.headers['X-Backup-Token']).toBe('test-reader');
    // Like the manifest RPC: ids after the cursor, in id order, at most `limit`.
    const listed=(request.bucket===publicBucket ? items:privateItems).filter(item=>!request.afterId || item.id>request.afterId);
    return Response.json({items:listed.slice(0,request.limit)});
  }));
  clock=vi.spyOn(Date,'now').mockReturnValue(Date.parse('2026-01-02T00:00:00Z'));
});
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});

describe('private versioned archive',()=>{
  it('archives and verifies bytes, restores a temporary copy, hides paths from status, and retains files after source deletion',async()=>{
    await backupBatch(state);
    await backupBatch(state);
    const checked=await (await state.BACKUP.get('control/status.json')).json();
    expect(checked.counts[publicBucket]).toEqual({seen:1,copied:1,reused:0,bytes:4});
    expect(checked.counts[privateBucket].seen).toBe(0);
    expect(checked.restore).toMatchObject({verified:true,bytes:4});
    expect(JSON.stringify(checked)).not.toContain(encryptedName);
    const keys=[...state.BACKUP.memory.keys()];
    expect(keys.some(k=>k.startsWith('verification/'))).toBe(false);
    const manifest=await (await state.BACKUP.get(keys.find(k=>k.startsWith('manifests/')))).json();
    expect(manifest.name).toBe(encryptedName);
    expect(manifest.sha256).toHaveLength(64);
    expect(JSON.stringify(manifest)).not.toContain('short-lived');
    await backupBatch(state);
    expect(download).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(Date.parse('2026-01-02T07:00:00Z'));
    items=[];
    await backupBatch(state);
    await backupBatch(state);
    expect(await state.BACKUP.head(manifest.archive)).toMatchObject({size:4});
  });

  it('reuses unchanged copies, creates new independent source versions, and preserves a previous revision',async()=>{
    await backupBatch(state); await backupBatch(state);
    clock.mockReturnValue(Date.parse('2026-01-02T07:00:00Z'));
    await backupBatch(state); await backupBatch(state);
    expect((await (await state.BACKUP.get('control/status.json')).json()).counts[publicBucket].reused).toBe(1);
    expect(download).toHaveBeenCalledTimes(1);
    clock.mockReturnValue(Date.parse('2026-01-02T14:00:00Z'));
    items=[{...marker, version:'two',etag:'next'}];
    download.mockImplementation(()=>new Response(fromText('efgh'),{headers:{etag:'next'}}));
    await backupBatch(state);
    expect([...state.BACKUP.memory.keys()].filter(k=>k.startsWith('art/'))).toHaveLength(2);
  });

  it('does not advance the cursor for corrupt read-back and logs only a fixed error code',async()=>{
    state.BACKUP.corrupt=true;
    const retryAll=vi.fn();
    await worker.queue({ackAll:vi.fn(),retryAll},state);
    expect(retryAll).toHaveBeenCalled();
    expect(await state.BACKUP.get('control/state.json')).toBeNull();
    const error=await (await state.BACKUP.get('control/last-error.json')).json();
    expect(error.code).toBe('integrity');
    expect(Object.keys(error).sort()).toEqual(['at','code']);
    expect([...state.BACKUP.memory.keys()].some(k=>k.startsWith('manifests/'))).toBe(false);
  });

  it('can archive a synthetic private reference into the private archive when the source bucket has an object',async()=>{
    items=[];
    privateItems=[{...marker,bucket:privateBucket,signedUrl:base+'/storage/v1/object/sign/comic-private/test?token=short-lived'}];
    await backupBatch(state); await backupBatch(state);
    const result=await (await state.BACKUP.get('control/status.json')).json();
    expect(result.counts[privateBucket]).toEqual({seen:1,copied:1,reused:0,bytes:4});
    expect(result.restore.verified).toBe(true);
    expect([...state.BACKUP.memory.keys()].some(k=>k.startsWith('art/comic-private/'))).toBe(true);
  });

  it('streams larger originals through both verification and a private restore roundtrip',async()=>{
    class DigestSink extends WritableStream {
      constructor() {
        const hash=createHash('sha256');
        let finish;
        const digest=new Promise(resolve=>{finish=resolve;});
        super({write:bytes=>{hash.update(bytes);},close:()=>finish(hash.digest())});
        this.digest=digest;
      }
    }
    vi.stubGlobal('crypto',{subtle:webcrypto.subtle,getRandomValues:values=>webcrypto.getRandomValues(values),randomUUID:()=>webcrypto.randomUUID(),DigestStream:DigestSink});
    vi.stubGlobal('FixedLengthStream',class extends TransformStream { constructor() { super(); } });
    const bytes=new Uint8Array(4*1024*1024+17);
    bytes[bytes.length-1]=17;
    items=[{...marker,size:bytes.length}];
    download.mockImplementation(()=>new Response(bytes,{headers:{etag:'tag'}}));
    await backupBatch(state); await backupBatch(state);
    expect((await (await state.BACKUP.get('control/status.json')).json()).restore).toMatchObject({verified:true,bytes:bytes.length});
  });

  it('rechecks a missing source ETag before sealing a version and retries if the source changed during capture',async()=>{
    items=[{...marker,etag:null}];
    download.mockImplementation(()=>{items=[{...items[0],version:'newer'}];return new Response(fromText('abcd'));});
    await expect(backupBatch(state)).rejects.toThrow('source_changed');
    expect(await state.BACKUP.get('control/state.json')).toBeNull();
    expect([...state.BACKUP.memory.keys()].some(k=>k.startsWith('manifests/'))).toBe(false);
    // The content written before the recheck is taken back out: no manifest names it, so nothing else would.
    expect([...state.BACKUP.memory.keys()].some(k=>k.startsWith('art/'))).toBe(false);
  });

  it('refuses cross-origin signed links, leaves source untouched, and has no HTTP control route',async()=>{
    items=[{...marker,signedUrl:'https://example.test/private'}];
    await expect(backupBatch(state)).rejects.toThrow('origin');
    expect(download).not.toHaveBeenCalled();
    expect((await worker.fetch(new Request('https://example.test/run'))).status).toBe(404);
    expect(state.TASKS.send).not.toHaveBeenCalled();
  });
});

const DAY=24*60*60_000;
const T0=Date.parse('2026-01-02T00:00:00Z');
const idOf=n=>'b2222222-3333-4444-8888-'+String(n).padStart(12,'0');
const privateItem=(n,name)=>({...marker,id:idOf(n),bucket:privateBucket,name,
  signedUrl:base+'/storage/v1/object/sign/comic-private/x?token=short-lived'});
const publicItem=(n,name=`u/demo/p/demo/img/${n}.webp`)=>({...marker,id:idOf(n),name,signedUrl:base+'/storage/v1/object/sign/comic-assets/x?token=short-lived'});
const keysUnder=(r2,prefix)=>[...r2.memory.keys()].filter(k=>k.startsWith(prefix)).sort();
const status=async()=>(await state.BACKUP.get('control/status.json')).json();
/** One whole scan (public then private), started `at`. */
const scan=async at=>{ clock.mockReturnValue(at); for (let i=0;i<4;i++) await backupBatch(state); };

describe('scope: quarantine and Image Studio pictures are never archived',()=>{
  it('names the scope',()=>{
    expect(inScope('u/owner/p/project/ref/one.webp')).toBe(true);
    expect(inScope('u/owner/p/project/img/draft-v1-x.webp')).toBe(true);
    expect(inScope('pub/abc/cover.webp')).toBe(true);
    expect(inScope('q/owner/project/one.webp')).toBe(false);
    expect(inScope('u/owner/standalone/one.webp')).toBe(false);
    expect(inScope('')).toBe(false);
  });

  it('skips q/ and standalone objects the source still lists, and archives reference photos',async()=>{
    items=[];
    privateItems=[privateItem(1,'q/owner/project/blocked.webp'),privateItem(2,'u/owner/p/project/ref/face.webp'),privateItem(3,'u/owner/standalone/pic.webp')];
    await scan(T0);
    const checked=await status();
    expect(checked.counts[privateBucket]).toEqual({seen:1,copied:1,reused:0,bytes:4});
    expect(checked.sweep[privateBucket].excluded).toBe(2);
    expect(keysUnder(state.BACKUP,'art/comic-private/')).toHaveLength(1);
    expect(keysUnder(state.BACKUP,'art/comic-private/'+idOf(2))).toHaveLength(1);
    expect(download).toHaveBeenCalledTimes(1);
  });

  it('removes copies made before the filter, whether the source still lists them or not',async()=>{
    items=[];
    // An older worker archived a quarantined object and an Image Studio picture.
    privateItems=[privateItem(1,'q/owner/project/blocked.webp'),privateItem(3,'u/owner/standalone/pic.webp'),privateItem(4,'u/owner/p/project/ref/face.webp')];
    for (const item of privateItems) {
      const relative=privateBucket+'/'+item.id+'/'+'a'.repeat(64);
      await state.BACKUP.put('art/'+relative,'abcd');
      await state.BACKUP.put('manifests/'+relative+'.json',JSON.stringify({schema:1,bucket:privateBucket,id:item.id,name:item.name}));
    }
    // Unpatched SQL: the quarantined one is still listed. Patched SQL: the picture is not listed at all.
    privateItems=[privateItems[0],privateItems[2]];
    await scan(T0);
    expect(keysUnder(state.BACKUP,'manifests/comic-private/'+idOf(1))).toEqual([]);
    expect(keysUnder(state.BACKUP,'art/comic-private/'+idOf(1))).toEqual([]);
    expect(keysUnder(state.BACKUP,'manifests/comic-private/'+idOf(3))).toEqual([]);
    expect(keysUnder(state.BACKUP,'art/comic-private/'+idOf(3))).toEqual([]);
    expect(keysUnder(state.BACKUP,'art/comic-private/'+idOf(4)).length).toBeGreaterThan(0);
    expect((await status()).sweep[privateBucket].removed).toBe(2);
  });
});

describe('retention: copies of deleted artwork go 30 days after the source does',()=>{
  it('marks a vanished object, keeps it for the retention period, then deletes every version',async()=>{
    items=[publicItem(1),publicItem(2)];
    await scan(T0);
    expect(keysUnder(state.BACKUP,'art/comic-assets/'+idOf(1))).toHaveLength(1);
    // The creator deletes object 1; object 2 stays.
    items=[publicItem(2)];
    await scan(T0+7*60*60_000);
    const folder='manifests/comic-assets/'+idOf(1)+'/';
    expect(keysUnder(state.BACKUP,folder).filter(k=>/gone-\d+\.json$/.test(k))).toHaveLength(1);
    expect(keysUnder(state.BACKUP,'art/comic-assets/'+idOf(1))).toHaveLength(1);
    expect((await status()).sweep[publicBucket]).toMatchObject({marked:1,purged:0});
    // Still inside the retention period: kept, and not marked twice.
    await scan(T0+20*DAY);
    expect(keysUnder(state.BACKUP,folder)).toHaveLength(2);
    await scan(T0+7*60*60_000+RETENTION_MS);
    expect(keysUnder(state.BACKUP,folder)).toEqual([]);
    expect(keysUnder(state.BACKUP,'art/comic-assets/'+idOf(1))).toEqual([]);
    expect(keysUnder(state.BACKUP,'art/comic-assets/'+idOf(2))).toHaveLength(1);
    expect((await status()).sweep[publicBucket].purged).toBe(1);
  });

  it('walks the same id ranges as the source pages, so only the vanished objects are marked',async()=>{
    items=Array.from({length:35},(_,i)=>publicItem(i+1));
    for (let i=0;i<4;i++) { clock.mockReturnValue(T0); await backupBatch(state); }
    expect(keysUnder(state.BACKUP,'art/comic-assets/')).toHaveLength(35);
    const gone=[5,30,31,35];
    items=items.filter((_,i)=>!gone.includes(i+1));
    await scan(T0+7*60*60_000);
    const marked=keysUnder(state.BACKUP,'manifests/comic-assets/').filter(k=>k.includes('/gone-')).map(k=>k.split('/')[2]);
    expect(marked).toEqual(gone.map(idOf));
    expect((await status()).sweep[publicBucket].marked).toBe(4);
  });

  it('an object listed again drops its marker and keeps its versions',async()=>{
    items=[publicItem(1),publicItem(2)];
    await scan(T0);
    items=[publicItem(2)];
    await scan(T0+7*60*60_000);
    items=[publicItem(1),publicItem(2)];
    await scan(T0+14*60*60_000);
    expect(keysUnder(state.BACKUP,'manifests/comic-assets/'+idOf(1)+'/').some(k=>k.includes('/gone-'))).toBe(false);
    await scan(T0+RETENTION_MS+DAY);
    expect(keysUnder(state.BACKUP,'art/comic-assets/'+idOf(1))).toHaveLength(1);
  });

  it('deletes content no manifest names with the rest of a deleted object',async()=>{
    items=[publicItem(1),publicItem(2)];
    await scan(T0);
    // Content an interrupted copy left beside the sealed version (written, then the worker stopped).
    const stray='art/comic-assets/'+idOf(1)+'/'+'c'.repeat(64);
    await state.BACKUP.put(stray,'abcd');
    items=[publicItem(2)];
    await scan(T0+7*60*60_000);
    expect(keysUnder(state.BACKUP,'art/comic-assets/'+idOf(1))).toHaveLength(2);
    await scan(T0+7*60*60_000+RETENTION_MS);
    expect(keysUnder(state.BACKUP,'art/comic-assets/'+idOf(1)+'/')).toEqual([]);
    expect(keysUnder(state.BACKUP,'manifests/comic-assets/'+idOf(1)+'/')).toEqual([]);
    expect(keysUnder(state.BACKUP,'art/comic-assets/'+idOf(2))).toHaveLength(1);
  });

  it('an object that kept changing during capture leaves nothing once it is deleted',async()=>{
    const changing={...publicItem(1),etag:null};
    items=[changing];
    // Each download sees a newer revision than the listing: the recheck fails on every delivery.
    download.mockImplementation(()=>{items=[{...items[0],updatedAt:new Date(Date.now()+Math.random()*1e6).toISOString()}];return new Response(fromText('abcd'));});
    clock.mockReturnValue(T0);
    await backupBatch(state,{attempt:SKIP_AFTER_ATTEMPTS});
    expect((await (await state.BACKUP.get('control/state.json')).json()).failures).toHaveLength(1);
    expect(keysUnder(state.BACKUP,'art/comic-assets/')).toEqual([]);
    await backupBatch(state);
    expect((await status()).completedAt).not.toBeNull();
    // It settles and is archived by the next scan, then the creator deletes it.
    download.mockImplementation(()=>new Response(fromText('abcd')));
    await scan(T0+7*60*60_000);
    expect(keysUnder(state.BACKUP,'art/comic-assets/'+idOf(1))).toHaveLength(1);
    items=[publicItem(2)];
    await scan(T0+14*60*60_000);
    await scan(T0+14*60*60_000+RETENTION_MS);
    expect(keysUnder(state.BACKUP,'art/comic-assets/'+idOf(1)+'/')).toEqual([]);
  });

  // Handmade Books: "Remove the photos of the book" deletes the family's photos; the archive must not keep them for 30 days.
  it('a deleted photo (the ref lane) goes at the next scan that still finds it gone; drawn art keeps 30 days',async()=>{
    expect(isPhoto('u/owner/p/project/ref/page.webp')).toBe(true);
    expect(isPhoto('u/owner/p/project/img/draft-v1-x.webp')).toBe(false);
    expect(isPhoto(null)).toBe(false);
    items=[publicItem(9)];
    privateItems=[privateItem(1,'u/owner/p/project/ref/page.webp'),privateItem(2,'u/owner/p/project/img/draft-v1-x.webp'),privateItem(3,'u/owner/p/project/ref/cover.webp')];
    await scan(T0);
    // The family removes the photo of a page; a drawing is deleted too. The cover's photo stays.
    privateItems=[privateItem(3,'u/owner/p/project/ref/cover.webp')];
    await scan(T0+7*60*60_000);
    expect(keysUnder(state.BACKUP,'manifests/comic-private/'+idOf(1)+'/').filter(k=>/gone-\d+-photo\.json$/.test(k))).toHaveLength(1);
    expect(keysUnder(state.BACKUP,'manifests/comic-private/'+idOf(2)+'/').filter(k=>/gone-\d+\.json$/.test(k))).toHaveLength(1);
    // The scan that marks it keeps it (two scans agree before anything goes).
    expect(keysUnder(state.BACKUP,'art/comic-private/'+idOf(1))).toHaveLength(1);
    await scan(T0+14*60*60_000);
    expect(keysUnder(state.BACKUP,'art/comic-private/'+idOf(1)+'/')).toEqual([]);
    expect(keysUnder(state.BACKUP,'manifests/comic-private/'+idOf(1)+'/')).toEqual([]);
    expect(keysUnder(state.BACKUP,'art/comic-private/'+idOf(2))).toHaveLength(1);
    expect(keysUnder(state.BACKUP,'art/comic-private/'+idOf(3))).toHaveLength(1);
    expect((await status()).sweep[privateBucket]).toMatchObject({purged:1});
    await scan(T0+7*60*60_000+RETENTION_MS);
    expect(keysUnder(state.BACKUP,'art/comic-private/'+idOf(2)+'/')).toEqual([]);
  });

  it('a photo listed again before the next scan keeps its copy',async()=>{
    items=[publicItem(9)];
    privateItems=[privateItem(1,'u/owner/p/project/ref/page.webp'),privateItem(3,'u/owner/p/project/ref/cover.webp')];
    await scan(T0);
    privateItems=[privateItem(3,'u/owner/p/project/ref/cover.webp')];
    await scan(T0+7*60*60_000);
    privateItems=[privateItem(1,'u/owner/p/project/ref/page.webp'),privateItem(3,'u/owner/p/project/ref/cover.webp')];
    await scan(T0+14*60*60_000);
    await scan(T0+21*60*60_000);
    expect(keysUnder(state.BACKUP,'art/comic-private/'+idOf(1))).toHaveLength(1);
    expect(keysUnder(state.BACKUP,'manifests/comic-private/'+idOf(1)+'/').some(k=>k.includes('/gone-'))).toBe(false);
  });

  it('a bucket that reads empty marks its ids but deletes nothing for being gone',async()=>{
    items=[publicItem(1)];
    await scan(T0);
    items=[];
    await scan(T0+7*60*60_000);
    await scan(T0+RETENTION_MS+DAY);
    expect(keysUnder(state.BACKUP,'art/comic-assets/'+idOf(1))).toHaveLength(1);
    expect((await status()).sweep[publicBucket].purged).toBe(0);
    // A photo too: an empty answer never deletes it.
    privateItems=[privateItem(1,'u/owner/p/project/ref/page.webp')];
    await scan(T0+RETENTION_MS+2*DAY);
    privateItems=[];
    await scan(T0+RETENTION_MS+3*DAY);
    await scan(T0+RETENTION_MS+4*DAY);
    expect(keysUnder(state.BACKUP,'art/comic-private/'+idOf(1))).toHaveLength(1);
  });
});

describe('one unreadable object no longer stops every later backup',()=>{
  const failing=idOf(1);
  // Each object has its own signed address, so a download is told apart by what it asks for, never by call order:
  // a page's copies run side by side, and which one reaches the network first is up to the digest that runs before it.
  const addressed=n=>({...publicItem(n),signedUrl:base+`/storage/v1/object/sign/comic-assets/${n}?token=short-lived`});
  beforeEach(()=>{ items=[addressed(1),addressed(2)]; });
  // Object 1's download fails on every delivery; object 2's succeeds.
  const brokenFirst=()=>{
    download.mockImplementation((url)=>(String(url).includes('/comic-assets/1?') ? new Response(null,{status:404}) : new Response(fromText('abcd'),{headers:{etag:'"tag"'}})));
  };

  it('retries the page on its first deliveries, then records the object and moves the checkpoint past it',async()=>{
    brokenFirst();
    await expect(backupBatch(state,{attempt:1})).rejects.toThrow('source_read');
    expect(await state.BACKUP.get('control/state.json')).toBeNull();
    const ackAll=vi.fn(), retryAll=vi.fn();
    await worker.queue({messages:[{attempts:SKIP_AFTER_ATTEMPTS}],ackAll,retryAll},state);
    expect(ackAll).toHaveBeenCalled();
    expect(retryAll).not.toHaveBeenCalled();
    const saved=await (await state.BACKUP.get('control/state.json')).json();
    expect(saved.bucketIndex).toBe(1);
    expect(saved.failures).toEqual([{bucket:publicBucket,id:failing,code:'source_read',scans:1}]);
    expect(saved.counts[publicBucket].seen).toBe(1);
    expect(state.TASKS.send).toHaveBeenCalledWith({scan:true});
    const checked=await status();
    expect(checked.state).toBe('incomplete');
    expect(checked.failures).toEqual({items:1,persistent:0,codes:{source_read:1}});
    expect(JSON.stringify(checked)).not.toContain(failing);
  });

  it("status reads 'failed' once the same object fails three scans running, and 'ok' when it recovers",async()=>{
    for (let n=0;n<3;n++) {
      brokenFirst();
      clock.mockReturnValue(T0+n*7*60*60_000);
      await backupBatch(state,{attempt:SKIP_AFTER_ATTEMPTS});
      await backupBatch(state,{attempt:SKIP_AFTER_ATTEMPTS});
    }
    expect((await status()).state).toBe('failed');
    expect((await status()).failures.persistent).toBe(1);
    download.mockImplementation(()=>new Response(fromText('abcd'),{headers:{etag:'"tag"'}}));
    await scan(T0+3*7*60*60_000);
    expect((await status()).state).toBe('ok');
  });

  it("a new scan reads no better than the last one until it completes",async()=>{
    for (let n=0;n<3;n++) {
      brokenFirst();
      clock.mockReturnValue(T0+n*7*60*60_000);
      await backupBatch(state,{attempt:SKIP_AFTER_ATTEMPTS});
      await backupBatch(state,{attempt:SKIP_AFTER_ATTEMPTS});
    }
    expect((await status()).state).toBe('failed');
    // The next scan's first page has not reached a failure yet: it still reads 'failed', not 'ok'.
    items=[publicItem(2)];
    download.mockImplementation(()=>new Response(fromText('abcd'),{headers:{etag:'"tag"'}}));
    clock.mockReturnValue(T0+3*7*60*60_000);
    await backupBatch(state);
    const midway=await status();
    expect(midway.completedAt).toBeNull();
    expect(midway.state).toBe('failed');
    expect(midway.lastScanState).toBe('failed');
    expect(midway.failures.items).toBe(0);
    await backupBatch(state);
    const done=await status();
    expect(done.completedAt).not.toBeNull();
    expect(done.state).toBe('ok');
  });

  it('an archive-side failure still stops the page, whatever the delivery',async()=>{
    state.BACKUP.corrupt=true;
    await expect(backupBatch(state,{attempt:5})).rejects.toThrow('integrity');
    expect(await state.BACKUP.get('control/state.json')).toBeNull();
  });

  it('a checkpoint from before failures and the sweep existed carries on',async()=>{
    const legacy={schema:1,startedAt:T0,completedAt:null,bucketIndex:0,afterId:null,sample:null,
      counts:{[publicBucket]:{seen:0,copied:0,reused:0,bytes:0},[privateBucket]:{seen:0,copied:0,reused:0,bytes:0}}};
    await state.BACKUP.put('control/state.json',JSON.stringify(legacy));
    download.mockImplementation(()=>new Response(fromText('abcd'),{headers:{etag:'"tag"'}}));
    await backupBatch(state); await backupBatch(state);
    expect(scanHealth(await (await state.BACKUP.get('control/state.json')).json()).state).toBe('ok');
    expect((await status()).completedAt).not.toBeNull();
  });
});
