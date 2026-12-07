// Wayward crowd pack kit 0.4.0. One file: paste it into a Cloudflare Worker (Edit code), or deploy with wrangler.
const VERSION = '0.4.0'
// Runs on the pack owner's own Cloudflare account. It hosts their image pack online
// (packs/<pack>/pack.json plus flat picture files, the layout the game reads) and lets the
// owner publish new revisions from a browser with their owner password. No Cloudflare keys
// are ever sent to a browser: the Worker reaches storage through its R2 binding (PICS).
//
// Routes (every one is a hook, see HOOKS.md in this repo):
//   GET  /                                 owner page (status, check, publish)      guidepost.crowd.ownerPage
//   GET  /api/health                       kit name, version, what is set up        guidepost.crowd.health
//   GET  /api/check                        full check incl. public address + CORS   guidepost.crowd.checkKit
//   GET  /api/packs                        packs published by this kit              guidepost.crowd.packs
//   POST /api/owner/publish/start          owner: list files, get the ones needed   guidepost.crowd.ownerPublish
//   PUT  /api/owner/publish/<id>/file/<n>  owner: send one picture
//   POST /api/owner/publish/<id>/finish    owner: write pack.json, raise revision
//   POST /api/quick-setup                  bucket + PICS link + owner key from a one-time token  guidepost.crowd.quickSetup
//   POST /api/claim                        first owner key; needs the bucket's claim code  guidepost.crowd.claimOwnerKey
//   POST /api/owner/new-key                owner: change the owner key               guidepost.crowd.changeOwnerKey
//   POST /api/owner/public-base            owner: save the bucket's public address   guidepost.crowd.publicBase
//   GET  /packs/<pack>/<file>              serve a published pack file to players   guidepost.crowd.servePack

const PIC_MAX = 1900000
const NAME_RE = /^[A-Za-z0-9._-]{1,200}$/
const PACK_RE = /^[A-Za-z0-9._-]{1,100}$/
const EXT_RE = /\.(webp|png|jpe?g)$/i
const TYPES = { webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' }

const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=utf-8', ...cors(), ...extra } })
const fail = (status, error) => json({ error }, status)
function cors() {
  return {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Sha256',
    'Access-Control-Max-Age': '86400',
  }
}

async function sha256Hex(buf) {
  const d = await crypto.subtle.digest('SHA-256', buf)
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('')
}
function sameText(a, b) {
  // compares without stopping at the first difference
  const x = new TextEncoder().encode(a), y = new TextEncoder().encode(b)
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] || 0) ^ (y[i] || 0)
  return diff === 0
}
function picType(bytes) {
  const b = bytes
  if (b.length > 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) return 'image/webp'
  if (b.length > 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png'
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  return null
}
const extOf = n => (n.match(EXT_RE) || [, ''])[1].toLowerCase()
const storedName = (name, sha) => name.replace(EXT_RE, '') + '-' + sha.slice(0, 10) + '.' + extOf(name).replace('jpeg', 'jpg')
const randomId = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, '0')).join('')

async function readJson(env, key) {
  const o = await env.PICS.get(key)
  if (!o) return null
  try { return JSON.parse(await o.text()) } catch { return null }
}
const putJson = (env, key, data, cache = 'no-cache') =>
  env.PICS.put(key, JSON.stringify(data, null, 1), { httpMetadata: { contentType: 'application/json; charset=utf-8', cacheControl: cache } })

// Owner key: either a Worker secret OWNER_KEY, or a random key the kit makes on first visit ("Make my owner key").
// For the second kind only a SHA-256 of the key is stored (kit-owner.json); the key itself is shown once, to the owner.
const OWNER_FILE = 'kit-owner.json'
const hasSecret = env => !!(env.OWNER_KEY && String(env.OWNER_KEY).length >= 8)
async function claimedSha(env) { const o = env.PICS ? await readJson(env, OWNER_FILE) : null; return o && o.sha256 || null }
async function ownerOk(req, env) {
  const h = req.headers.get('Authorization') || ''
  const given = h.startsWith('Bearer ') ? h.slice(7) : ''
  if (hasSecret(env)) return given && sameText(given, String(env.OWNER_KEY)) ? 'ok' : 'wrong'
  const sha = await claimedSha(env)
  if (!sha) return 'no-key'
  return given && sameText(await sha256Hex(new TextEncoder().encode(given)), sha) ? 'ok' : 'wrong'
}
// Owner asks for a new key (needs the current one). The old key stops working at once.
async function changeOwnerKey(env) {
  if (hasSecret(env)) return fail(409, 'This kit uses a key set in Cloudflare (OWNER_KEY). Change it there: Worker › Settings › Variables and secrets.')
  const key = [...crypto.getRandomValues(new Uint8Array(18))].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 28)
  await putJson(env, OWNER_FILE, { sha256: await sha256Hex(new TextEncoder().encode(key)), at: new Date().toISOString() })
  return json({ ok: true, key })
}
// Claim code: proves the person claiming the key can see the bucket, so a stranger who finds the kit's
// address first can't claim it. The kit writes it to kit-claim-code.txt in the bucket (never served).
// The owner reads it in the R2 dashboard (Open R2 › bucket › the file › Download).
const CLAIM_FILE = 'kit-claim-code.txt'
const CLAIM_ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
async function ensureClaimCode(env) {
  if (!env.PICS || hasSecret(env) || await claimedSha(env)) return
  const code = [...crypto.getRandomValues(new Uint8Array(16))].map(b => CLAIM_ABC[b % CLAIM_ABC.length]).join('').replace(/(.{4})(?!$)/g, '$1-')
  await env.PICS.put(CLAIM_FILE, code + '\n', { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'text/plain', cacheControl: 'no-cache' } })
}
async function claimCodeOk(env, given) {
  const o = await env.PICS.get(CLAIM_FILE)
  const want = o ? (await o.text()).trim().toUpperCase() : ''
  const got = String(given || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  return !!want && !!got && sameText(got, want.replace(/[^A-Z0-9]/g, ''))
}
async function claimOwnerKey(req, env) {
  if (hasSecret(env) || await claimedSha(env)) return fail(409, 'This kit already has an owner key.')
  await ensureClaimCode(env)
  let body = {}
  try { body = await req.json() } catch {}
  if (!(await claimCodeOk(env, body.code))) return fail(403, 'Wrong or missing claim code. Open your bucket in R2, open kit-claim-code.txt and type the code in it.')
  const key = [...crypto.getRandomValues(new Uint8Array(18))].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 28)
  const sha = await sha256Hex(new TextEncoder().encode(key))
  // onlyIf: only writes when the file does not exist yet, so two visitors can never both claim it
  const put = await env.PICS.put(OWNER_FILE, JSON.stringify({ sha256: sha, at: new Date().toISOString() }), { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'application/json', cacheControl: 'no-cache' } })
  if (!put) return fail(409, 'This kit already has an owner key.')
  await env.PICS.delete(CLAIM_FILE).catch(() => {})  // used up; a lost-key reset makes a fresh one
  return json({ ok: true, key })
}

// Quick setup: the owner makes a one-time Cloudflare token (prefilled link: R2 edit + Workers Scripts edit) and pastes it
// on this page. This Worker then, on the owner's own account only, makes the picture bucket, links it as PICS, and makes
// the owner key. The token is used for these calls only: never stored, logged or sent anywhere but api.cloudflare.com.
// Holding a token for the account that runs this very Worker (name + workers.dev subdomain match) proves ownership,
// so no claim code is needed on this route.
const CF_API = 'https://api.cloudflare.com/client/v4'
async function cfApi(env, token, path, opt = {}) {
  const r = await fetch((env.CF_API_BASE || CF_API) + path, { ...opt, headers: { Authorization: 'Bearer ' + token, ...(opt.headers || {}) } })
  const j = await r.json().catch(() => ({}))
  return { ok: r.ok && j.success !== false, status: r.status, j, err: (j.errors || []).map(e => e.message).join('; ') || ('HTTP ' + r.status) }
}
async function findThisWorker(env, token, host) {
  const [worker, sub] = String(host || '').split('.')
  if (!host.endsWith('.workers.dev') || !worker || !sub) return { error: 'Quick setup works on the kit\'s workers.dev address. Open the kit there.' }
  const acc = await cfApi(env, token, '/accounts?per_page=50')
  if (!acc.ok) return { error: 'Cloudflare didn\'t accept the token (' + acc.err + '). Make it again with the link, and copy all of it.' }
  for (const a of acc.j.result || []) {
    const sd = await cfApi(env, token, `/accounts/${a.id}/workers/subdomain`)
    if (sd.ok && sd.j.result && sd.j.result.subdomain === sub) return { account: a.id, worker }
  }
  return { error: 'That token is for a different Cloudflare account than this kit. Log in to the account this kit runs on and make the token there.' }
}
async function quickSetup(req, env, host) {
  let body = {}
  try { body = await req.json() } catch {}
  const token = String(body.token || '').trim()
  if (!/^[A-Za-z0-9_-]{20,200}$/.test(token)) return fail(400, 'Paste the whole token (a long line of letters and numbers).')
  const me = await findThisWorker(env, token, host)
  if (me.error) return fail(403, me.error)
  const base = `/accounts/${me.account}`
  const steps = []
  if (!env.PICS) {
    // 1. bucket (reuse it if the owner ran this before)
    const bucket = (me.worker + '-pics').slice(0, 63)
    const mk = await cfApi(env, token, `${base}/r2/buckets`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: bucket }) })
    if (!mk.ok && !/already exists|10004/i.test(mk.err + JSON.stringify(mk.j.errors || ''))) {
      if (/10042|enable R2|not enabled/i.test(mk.err)) return fail(409, 'R2 isn\'t turned on yet. Turn it on (free, $0 checkout), then press Quick setup again.')
      return fail(502, 'Couldn\'t make the picture bucket: ' + mk.err)
    }
    steps.push(mk.ok ? 'Made the picture bucket ' + bucket + '.' : 'Picture bucket ' + bucket + ' was already there.')
    // 2. link it to this Worker as PICS, keeping every binding it already has
    const cur = await cfApi(env, token, `${base}/workers/scripts/${me.worker}/settings`)
    if (!cur.ok) return fail(502, 'Couldn\'t read this Worker\'s settings: ' + cur.err)
    const keep = ((cur.j.result && cur.j.result.bindings) || []).filter(b => b.name !== 'PICS').map(b => ({ type: 'inherit', name: b.name }))
    const form = new FormData()
    form.append('settings', new Blob([JSON.stringify({ bindings: [...keep, { type: 'r2_bucket', name: 'PICS', bucket_name: bucket }] })], { type: 'application/json' }))
    const link = await cfApi(env, token, `${base}/workers/scripts/${me.worker}/settings`, { method: 'PATCH', body: form })
    if (!link.ok) return fail(502, 'Couldn\'t link the bucket to this Worker: ' + link.err)
    steps.push('Linked it to this kit as PICS.')
    return json({ ok: true, steps, next: 'key' })  // the Worker restarts with PICS; the page calls again for the key
  }
  // 3. owner key (needs PICS, so it runs on the restarted Worker)
  if (hasSecret(env) || await claimedSha(env)) return json({ ok: true, steps: ['This kit already has an owner key.'], next: 'done' })
  const key = [...crypto.getRandomValues(new Uint8Array(18))].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 28)
  const put = await env.PICS.put(OWNER_FILE, JSON.stringify({ sha256: await sha256Hex(new TextEncoder().encode(key)), at: new Date().toISOString() }), { onlyIf: { etagDoesNotMatch: '*' }, httpMetadata: { contentType: 'application/json', cacheControl: 'no-cache' } })
  if (!put) return json({ ok: true, steps: ['This kit already has an owner key.'], next: 'done' })
  await env.PICS.delete(CLAIM_FILE).catch(() => {})
  return json({ ok: true, steps: ['Made your owner key.'], key, next: 'done' })
}

async function kitInfo(env) { return env.PICS ? ((await readJson(env, 'kit-info.json')) || {}) : {} }

async function health(env, origin) {
  const owned = hasSecret(env) || !!(await claimedSha(env).catch(() => null))
  // Until the kit has an owner, keep the bucket's public address private: the claim code sits in the bucket.
  const info = owned ? await kitInfo(env) : {}
  return {
    kit: 'wayward-crowd-kit',
    version: VERSION,
    ownerKeySet: owned,
    ownerKeyFrom: hasSecret(env) ? 'secret' : null,
    storage: !!env.PICS,
    publicBase: info.publicBase || null,
    // Where players load packs from: the bucket's own public address if set, else this Worker itself.
    packBase: info.publicBase || origin || null,
    setup: info.setup || null,
  }
}

async function check(env, host, origin) {
  await ensureClaimCode(env).catch(() => {})
  const h = await health(env, origin)
  const lines = []
  // Direct links into the owner's own Cloudflare dashboard (":account" makes Cloudflare pick their account).
  const worker = String(host || '').split('.')[0] || 'wayward-crowd-kit'
  const dash = 'https://dash.cloudflare.com/?to=/:account/'
  const links = {
    settings: dash + 'workers/services/view/' + worker + '/production/settings',
    r2: dash + 'r2/overview',
  }
  lines.push({ id: 'owner-key', ok: h.ownerKeySet, text: h.ownerKeySet ? 'Owner key is set.' : 'No owner key yet.', fix: 'Use Quick setup at the top of this page (or, by hand, the claim code box under it). Or set your own: Settings link › + Add variable › Secret, name OWNER_KEY, Deploy.', link: links.settings, linkText: 'Open this Worker\'s Settings' })
  let canWrite = false
  try {
    await env.PICS.put('kit-check.txt', 'wayward crowd kit check ' + new Date().toISOString(), { httpMetadata: { contentType: 'text/plain', cacheControl: 'no-cache' } })
    const back = await env.PICS.get('kit-check.txt')
    canWrite = !!back
  } catch (e) { /* reported below */ }
  lines.push({ id: 'storage', ok: canWrite, text: canWrite ? 'Picture storage works (wrote and read a test file).' : 'The Worker cannot write to its picture storage.', fix: 'Turn on R2 first (R2 › Add R2 subscription, free up to 10 GB), then use Quick setup at the top of this page. By hand instead: create a bucket, then in this Worker: Settings › Bindings › + Add binding › R2 bucket, Variable name PICS, pick your bucket, Deploy.', link: links.r2, linkText: 'Open R2' })
  const base = h.publicBase
  if (!base) {
    lines.push({ id: 'public', ok: true, text: 'Players load pictures through this kit (works now, 100,000 loads a day free).', fix: '' })
    lines.push({ id: 'public-tip', ok: true, tip: true, text: 'Optional, for a busy pack: turn on your bucket\'s free public address (R2 › your bucket › Settings › Public Development URL › Allow, and add a CORS rule) and paste the address below.', link: links.r2, linkText: 'Open R2' })
  } else {
    lines.push({ id: 'public', ok: true, text: 'Public address: ' + base, fix: '' })
    let corsOk = false, publicOk = false
    try {
      const r = await fetch(base + '/kit-check.txt', { headers: { Origin: 'https://example.org' }, cf: { cacheTtl: 0 } })
      publicOk = r.ok
      corsOk = (r.headers.get('Access-Control-Allow-Origin') || '') === '*' || (r.headers.get('Access-Control-Allow-Origin') || '') === 'https://example.org'
    } catch (e) { /* reported below */ }
    lines.push({ id: 'public-read', ok: publicOk, text: publicOk ? 'The test file loads from the public address.' : 'The test file does not load from the public address.', fix: 'Open R2 (link), pick your bucket, Settings › Public Development URL: it must say Allowed.', link: links.r2, linkText: 'Open R2' })
    lines.push({ id: 'cors', ok: corsOk, text: corsOk ? 'The game is allowed to read it (CORS rule found).' : 'The game is not allowed to read it yet (no CORS header).', fix: 'Open R2 (link), pick your bucket, Settings › CORS Policy › Add, paste: [{"AllowedOrigins":["*"],"AllowedMethods":["GET","HEAD"]}] and save.', link: links.r2, linkText: 'Open R2' })
  }
  return { ...h, ok: lines.every(l => l.ok), lines }
}

async function publishStart(req, env) {
  let b; try { b = await req.json() } catch { return fail(400, 'That was not readable JSON.') }
  const pack = String(b.pack || '')
  if (!PACK_RE.test(pack)) return fail(400, 'The pack folder name can only use letters, numbers, dot, dash and underscore.')
  const files = Array.isArray(b.files) ? b.files : []
  if (!files.length) return fail(400, 'No pictures were listed.')
  if (files.length > 60000) return fail(413, 'Too many pictures in one pack (60,000 at most).')
  for (const f of files) {
    if (!NAME_RE.test(f.name || '') || !EXT_RE.test(f.name)) return fail(400, 'Bad picture name: ' + String(f.name).slice(0, 80))
    if (!/^[0-9a-f]{64}$/.test(f.sha256 || '')) return fail(400, 'Missing SHA-256 for ' + f.name)
    if (!(f.bytes > 0 && f.bytes <= PIC_MAX)) return fail(413, f.name + ' is too big (1.9 MB at most).')
  }
  const have = (await readJson(env, 'packs/' + pack + '/.files.json')) || {} // sha -> stored name
  const need = files.filter(f => !have[f.sha256]).map(f => f.name)
  const id = randomId()
  await putJson(env, 'uploads/' + id + '.json', { pack, files, at: Date.now() })
  return json({ uploadId: id, need, have: files.length - need.length })
}

async function publishFile(req, env, id, name) {
  const s = await readJson(env, 'uploads/' + id + '.json')
  if (!s) return fail(404, 'This upload has expired. Start again.')
  const f = s.files.find(x => x.name === name)
  if (!f) return fail(400, name + ' was not in the list sent at the start.')
  const buf = await req.arrayBuffer()
  if (buf.byteLength > PIC_MAX) return fail(413, name + ' is too big (1.9 MB at most).')
  const type = picType(new Uint8Array(buf))
  if (!type) return fail(400, name + ' is not a WebP, PNG or JPEG picture.')
  const sha = await sha256Hex(buf)
  if (sha !== f.sha256) return fail(400, name + ' changed while it was being sent. Start again.')
  const key = storedName(name, sha)
  await env.PICS.put('packs/' + s.pack + '/' + key, buf, { httpMetadata: { contentType: type, cacheControl: 'public, max-age=31536000, immutable' } })
  return json({ ok: true, stored: key })
}

async function publishFinish(req, env, id, origin) {
  const s = await readJson(env, 'uploads/' + id + '.json')
  if (!s) return fail(404, 'This upload has expired. Start again.')
  let b; try { b = await req.json() } catch { return fail(400, 'That was not readable JSON.') }
  const pj = b.packJson
  if (!pj || typeof pj !== 'object' || !pj.entries || typeof pj.entries !== 'object') return fail(400, 'pack.json has no entries.')
  const dir = 'packs/' + s.pack + '/'
  const have = (await readJson(env, dir + '.files.json')) || {}
  const byName = new Map(s.files.map(f => [f.name, f]))
  const entries = {}, missing = []
  let changed = 0
  for (const [key, local] of Object.entries(pj.entries)) {
    const f = byName.get(local)
    if (!f) { missing.push(local); continue }
    const stored = have[f.sha256] || storedName(f.name, f.sha256)
    if (!have[f.sha256]) {
      const head = await env.PICS.head(dir + stored)
      if (!head) { missing.push(local); continue }
      have[f.sha256] = stored
      changed++
    }
    entries[key] = stored
  }
  if (missing.length) return fail(400, missing.length + ' pictures named in pack.json were not sent, for example ' + missing.slice(0, 3).join(', '))
  const old = await readJson(env, dir + 'pack.json')
  const revision = ((old && old.revision) || 0) + 1
  const credits = Array.isArray(b.credits) ? b.credits.filter(c => c && typeof c.name === 'string').map(c => ({ name: c.name.slice(0, 60), pictures: Array.isArray(c.pictures) ? c.pictures.filter(k => k in entries) : [] })) : (old && old.credits) || []
  const out = { ...pj, entries, entryCount: Object.keys(entries).length, revision, credits, publishedAt: new Date().toISOString(), publishedWith: 'wayward-crowd-kit ' + VERSION }
  await putJson(env, dir + 'pack.json', out)
  await putJson(env, dir + '.files.json', have)
  const index = (await readJson(env, 'packs/index.json')) || { packs: {} }
  index.packs[s.pack] = { name: pj.name || s.pack, revision, pictures: out.entryCount, at: out.publishedAt }
  await putJson(env, 'packs/index.json', index)
  await env.PICS.delete('uploads/' + id + '.json')
  const info = await kitInfo(env)
  return json({ ok: true, revision, pictures: out.entryCount, newPictures: changed, url: (info.publicBase || origin) + '/' + dir + 'pack.json' })
}

// Serves published pack files (pack.json and pictures) straight from the bucket, with CORS, so no public
// bucket address is needed. On a custom domain, Cloudflare's cache keeps repeat loads off the bucket.
async function servePackFile(req, env, p) {
  const m = p.match(/^\/packs\/([A-Za-z0-9._-]{1,100})\/([A-Za-z0-9._-]{1,200})$/)
  if (!m || m[2].startsWith('.')) return fail(404, 'Nothing here.')
  const cache = caches.default
  const hit = req.method === 'GET' ? await cache.match(req) : null
  if (hit) return hit
  const o = await env.PICS.get('packs/' + m[1] + '/' + m[2])
  if (!o) return fail(404, 'Nothing here.')
  const headers = new Headers(cors())
  o.writeHttpMetadata(headers)
  headers.set('ETag', o.httpEtag)
  const res = new Response(req.method === 'HEAD' ? null : o.body, { headers })
  if (req.method === 'GET' && /immutable/.test(headers.get('Cache-Control') || '')) await cache.put(req, res.clone())
  return res
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    const p = url.pathname
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors() })
    try {
      if (req.method === 'GET' && (p === '/' || p === '/index.html')) return new Response(OWNER_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
      if (req.method === 'GET' && p === '/api/health') return json(await health(env, url.origin))
      if (req.method === 'GET' && p === '/api/check') return json(await check(env, url.hostname, url.origin))
      if ((req.method === 'GET' || req.method === 'HEAD') && p.startsWith('/packs/')) return servePackFile(req, env, p)
      if (req.method === 'GET' && p === '/api/packs') return json((await readJson(env, 'packs/index.json')) || { packs: {} })
      if (req.method === 'POST' && p === '/api/claim') return claimOwnerKey(req, env)
      if (req.method === 'POST' && p === '/api/quick-setup') return quickSetup(req, env, url.hostname)
      if (p.startsWith('/api/owner/')) {
        const a = await ownerOk(req, env)
        if (a === 'no-key') return fail(401, 'This kit has no owner key yet. Press Make my owner key at the top of this page.')
        if (a !== 'ok') return fail(401, 'Wrong owner password.')
        if (req.method === 'POST' && p === '/api/owner/new-key') return changeOwnerKey(env)
        if (req.method === 'POST' && p === '/api/owner/publish/start') return publishStart(req, env)
        let m = p.match(/^\/api\/owner\/publish\/([0-9a-f]{24})\/file\/([^/]+)$/)
        if (req.method === 'PUT' && m) return publishFile(req, env, m[1], decodeURIComponent(m[2]))
        m = p.match(/^\/api\/owner\/publish\/([0-9a-f]{24})\/finish$/)
        if (req.method === 'POST' && m) return publishFinish(req, env, m[1], url.origin)
        if (req.method === 'POST' && p === '/api/owner/public-base') {
          // lets the owner paste their public address when the deploy step could not read it
          const b = await req.json().catch(() => ({}))
          const u = String(b.publicBase || '').replace(/\/+$/, '')
          if (!/^https:\/\/[a-z0-9.-]+$/i.test(u)) return fail(400, 'Paste the address that starts with https:// (no folder after it).')
          const info = await kitInfo(env); info.publicBase = u
          await putJson(env, 'kit-info.json', info)
          return json({ ok: true, publicBase: u })
        }
      }
      return fail(404, 'Nothing here.')
    } catch (e) {
      return fail(500, 'Something went wrong in the kit: ' + String(e && e.message || e).slice(0, 200))
    }
  },
}

const OWNER_PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Wayward crowd pack kit</title>
<style>[hidden]{display:none!important}
a{color:var(--accent)}summary{cursor:pointer;color:var(--text)}.steps{margin:6px 0 8px;padding-left:20px}.steps li{margin:3px 0}a:visited{color:#c9925a}a:hover{color:#f0c088}
:root{--bg:#17151a;--panel:#211e25;--panel2:#2a2630;--line:#3a3541;--text:#ebe7ef;--dim:#a39cab;--accent:#e0a458;--ok:#7fd1a8;--bad:#e06b6b}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,"Segoe UI",sans-serif}
main{max-width:900px;margin:0 auto;padding:18px 20px}h1{font-size:21px;margin:0 0 2px}h1 span{color:var(--accent)}
.box{border:1px solid var(--line);border-radius:12px;background:var(--panel);padding:12px 15px;margin:12px 0}.box h2{font-size:16px;margin:0 0 6px}
.dim{color:var(--dim)}.ok{color:var(--ok)}.bad{color:var(--bad)}
button,label.btn{background:var(--accent);color:#17151a;border:0;border-radius:8px;padding:7px 14px;font:inherit;font-weight:700;cursor:pointer}
button.sub{background:var(--panel2);color:var(--text);border:1px solid var(--line);font-weight:400}
input[type=password],input[type=text]{background:var(--panel2);border:1px solid var(--line);color:var(--text);border-radius:8px;padding:7px 9px;font:inherit;width:100%;box-sizing:border-box}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0}.line{padding:4px 0;border-bottom:1px solid var(--line)}.line small{display:block;color:var(--dim)}
.meter{height:8px;background:var(--panel2);border-radius:99px;overflow:hidden;margin:8px 0}.meter i{display:block;height:100%;width:0;background:var(--accent)}
code{word-break:break-all;background:var(--panel2);padding:1px 5px;border-radius:5px}
</style>
<main>
<h1>Wayward <span>crowd pack kit</span></h1>
<div class="dim">Your own pack hosting, on your own Cloudflare account. Version <b id="ver">…</b></div>
<div class="box" id="quickBox" hidden><h2>Quick setup</h2>
<div class="dim">One paste, and the kit does the rest: makes your picture storage, links it, and makes your owner key. All in this page, on your own account.</div>
<ol class="dim steps"><li><a href="https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=%5B%7B%22key%22%3A%22workers_r2%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22workers_scripts%22%2C%22type%22%3A%22edit%22%7D%2C%7B%22key%22%3A%22account_settings%22%2C%22type%22%3A%22read%22%7D%5D&accountId=*&zoneId=all&name=Wayward%20kit%20setup%20%28delete%20after%29" target="_blank" rel="noopener">Make a setup token ↗</a> (opens Cloudflare, already filled in) › <b>Continue to summary</b> › <b>Create Token</b> › <b>Copy</b>. Before that, under <b>TTL</b>, set the <b>End Date</b> to tomorrow so the token switches itself off.</li>
<li>Paste it here and press <b>Set up my kit</b>.</li>
<li>No end date set? Delete the token afterwards: <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noopener">API Tokens ↗</a> › <b>Wayward kit setup</b> › ⋯ › <b>Delete</b>. The kit never keeps it.</li></ol>
<div class="row"><input type="password" id="qsToken" placeholder="Paste the setup token" autocomplete="off"><button id="qsGo">Set up my kit</button></div>
<div id="qsMsg" class="dim"></div>
<div class="row" id="qsKeyRow" hidden><input type="text" id="qsKey" readonly><button class="sub" id="qsCopy">Copy</button></div></div>
<details class="box" id="claimBox" hidden><summary><b>Or by hand: make your owner key with the claim code</b></summary>
<div class="dim">Your kit needs a key so only you can publish. To prove it's your kit, type the <b>claim code</b>: <a data-cf="r2" target="_blank">Open R2 ↗</a> › your bucket › <code style="word-break:normal;white-space:nowrap">kit-claim-code.txt</code> › Download, and open it. Then press the button: the kit makes a long random key, shows it <b>once</b>, and this browser remembers it. Save it somewhere safe too (a password manager).</div>
<div class="row"><input type="text" id="claimCode" placeholder="Claim code, like ABCD-EFGH-JKMN-PQRS" autocomplete="off"></div>
<div class="row"><button id="claim">Make my owner key</button></div>
<div class="row" id="keyRow" hidden><input type="text" id="newKey" readonly><button class="sub" id="copyKey">Copy</button></div>
<div id="claimMsg" class="dim"></div></details>
<div class="box"><h2>1. Check my kit</h2><div id="check" class="dim">Checking…</div>
<div class="row" id="baseRow" hidden><input type="text" id="base" placeholder="https://pub-….r2.dev"><button class="sub" id="saveBase">Save public address</button></div></div>
<div class="box"><h2>2. Publish a pack</h2>
<div class="dim">Pick the pack's folder (the one with pack.json in it). Pictures are shrunk in this browser first if you choose, and only new or changed ones are sent.</div>
<div class="row"><input type="password" id="pw" placeholder="Owner key" autocomplete="current-password"></div>
<div class="row"><b>Shrink:</b><label><input type="radio" name="q" value="0.78" checked> WebP quality 78 (suggested)</label><label><input type="radio" name="q" value="0.70"> 70</label><label><input type="radio" name="q" value="0"> Keep as is</label></div>
<div class="row"><label class="btn">Pick pack folder<input type="file" id="dir" webkitdirectory hidden></label><span id="picked" class="dim"></span></div>
<div class="row"><button id="go" disabled>Publish</button></div>
<div class="meter"><i id="bar"></i></div><div id="msg" class="dim"></div></div>
<div class="box"><h2>Your owner key</h2>
<div class="dim">The key lets you publish. Anyone with it can change your packs, so keep it to yourself.<br>
<b>Change it</b> any time: the key above must be in the Owner key box, then press the button. You get a new key once, and the old one stops working.<br>
<b>Lost it?</b> <a data-cf="r2" target="_blank">Open R2 ↗</a> › your bucket › delete <code>kit-owner.json</code>, then open this page and make a new one.<br>
<b>Set your own instead?</b> <a data-cf="settings" target="_blank">Open this Worker's Settings ↗</a> › Variables and secrets › + Add variable › Secret, name <code>OWNER_KEY</code>. It then replaces the made key.</div>
<div class="row"><button class="sub" id="changeKey">Change my owner key</button></div><div id="changeMsg" class="dim"></div></div>
<div class="box"><h2>Published packs</h2><div id="packs" class="dim">…</div></div>
<div class="box"><h2>3. A download for sharing <span class="dim" style="font-size:13px;font-weight:normal">(on hold)</span></h2>
<div class="dim">The link above is for <b>playing</b>: the game reads it live, and players pick up each new revision from the same link. It is not a download, and there is no zip behind it.<br>
For forums such as F95zone, share a <b>normal zip</b> as well: zip your pack folder, upload it to a file host the forum allows (for example Mega or Gofile), and post that link with this one beside it. Upload a new zip now and then; a zip that keeps changing behind one link would be confusing.<br>
A <b>Download as zip</b> button is on hold: whether it is added depends on how forums and owners end up sharing packs. For now, zip the same folder you publish from.</div>
<div class="row"><button disabled title="On hold">Download as zip</button></div></div>
<div class="dim" style="font-size:13px">Everything this kit does is in its public code. It never sends anything anywhere except your own Cloudflare account.</div>
</main>
<script>
const $=id=>document.getElementById(id);let files=null,packJson=null,packDir=''
// Direct links into the owner's own Cloudflare dashboard; ':account' lets Cloudflare pick the logged-in account.
const CF='https://dash.cloudflare.com/?to=/:account/',CFL={r2:CF+'r2/overview',settings:CF+'workers/services/view/'+location.hostname.split('.')[0]+'/production/settings'}
function cfLinks(){document.querySelectorAll('a[data-cf]').forEach(a=>{a.href=CFL[a.dataset.cf];a.rel='noopener'})}
addEventListener('DOMContentLoaded',cfLinks)
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))
async function runCheck(){const r=await (await fetch('/api/check')).json();$('claimBox').hidden=!!r.ownerKeySet;$('quickBox').hidden=!!r.ownerKeySet;$('ver').textContent=r.version
 $('check').innerHTML=r.lines.map(l=>'<div class="line">'+(l.tip?'<small>'+esc(l.text)+(l.link?' <a target="_blank" rel="noopener" href="'+esc(l.link)+'">'+esc(l.linkText)+' ↗</a>':'')+'</small>':'<span class="'+(l.ok?'ok':'bad')+'">'+(l.ok?'✓ ':'✗ ')+esc(l.text)+'</span>')+(l.ok||l.tip?'':'<small>Fix: '+esc(l.fix)+(l.link?' <a target="_blank" rel="noopener" href="'+esc(l.link)+'">'+esc(l.linkText||'Open')+' ↗</a>':'')+'</small>')+'</div>').join('')+(r.setup?'<div class="line"><small>Deploy setup steps: '+r.setup.map(s=>(s.ok?'✓ ':'✗ ')+esc(s.name)).join(' · ')+'</small></div>':'')
 $('baseRow').hidden=!!r.publicBase}
async function loadPacks(){const r=await (await fetch('/api/packs')).json();const c=await (await fetch('/api/health')).json();const k=Object.entries(r.packs||{})
 $('packs').innerHTML=k.length?k.map(([id,p])=>'<div class="line"><b>'+esc(p.name)+'</b> · revision '+p.revision+' · '+p.pictures+' pictures<small>'+(c.packBase?'Players paste: <code>'+esc(c.packBase+'/packs/'+id+'/pack.json')+'</code>':'')+'</small></div>').join(''):'None yet.'}
$('saveBase').onclick=async()=>{const r=await fetch('/api/owner/public-base',{method:'POST',headers:{'Authorization':'Bearer '+$('pw').value,'Content-Type':'application/json'},body:JSON.stringify({publicBase:$('base').value})});const j=await r.json();$('msg').textContent=j.error||'Saved.';runCheck()}
$('dir').onchange=async e=>{files=[...e.target.files];const pj=files.find(f=>/(^|\\/)pack\\.json$/i.test(f.webkitRelativePath||f.name));if(!pj){$('picked').textContent='No pack.json in that folder.';return}
 packDir=(pj.webkitRelativePath||'').split('/').slice(-2,-1)[0]||'pack';packJson=JSON.parse((await pj.text()).replace(/^\\uFEFF/,''))
 const probs=packProblems(packJson,new Set(files.map(f=>f.name)))
 $('picked').innerHTML=esc((packJson.name||packDir)+': '+Object.keys(packJson.entries||{}).length+' pictures')+(probs.length?'<div class="bad">✗ Fix before publishing:<br>'+probs.slice(0,8).map(esc).join('<br>')+(probs.length>8?'<br>…and '+(probs.length-8)+' more':'')+'</div>':' <span class="ok">✓ pack.json looks right for the game</span>');$('go').disabled=probs.length>0}
// Same rules the game uses when a player adds a pack by its address (checked against the game's dev2 build, 6 Dec 2026).
function packProblems(p,have){const out=[],NAME=/^[A-Za-z0-9._-]{1,200}$/,FOLDER=/^[A-Za-z0-9._-]{1,100}$/
 if(!p||typeof p!=='object'||typeof p.packFormat!=='number'||!p.entries||typeof p.entries!=='object')return['This is not a pack.json (needs packFormat and entries).']
 if(p.packFormat>2)out.push('packFormat is '+p.packFormat+'; the game reads 2 at most.')
 if(typeof p.keyVersion==='number'&&p.keyVersion>5)out.push('keyVersion is '+p.keyVersion+'; the game reads 5 at most.')
 if(typeof p.id!=='string'||!p.id)out.push('The pack has no id.')
 if(typeof p.folder!=='string'||!FOLDER.test(p.folder))out.push('folder must be letters, numbers, dot, dash or underscore.')
 const w=p.wife;if(w!==undefined){const i=w&&w.inputs
  if(!w||typeof w.id!=='string'||!w.id.startsWith('custom_')||!FOLDER.test(w.id))out.push('wife.id must start with custom_.')
  if(!w||typeof w.name!=='string'||!i||typeof i!=='object')out.push('wife is missing her name or inputs.')
  else{const miss=['background','taglineIndex','backstoryIndex','customTagline','customBackstory','customAppearance','look'].filter(k=>i[k]===undefined)
   if(miss.length)out.push('Her description was not made by the game (missing '+miss.join(', ')+'). Use the pack.json the game made; do not write it by hand.')}}
 for(const[k,v]of Object.entries(p.entries)){if(typeof v!=='string'||!NAME.test(v)||v==='.'||v==='..')out.push(k+': bad picture name')
  else if(!have.has(v))out.push(v+' is in pack.json but not in the folder')}
 return out}
async function sha(buf){return [...new Uint8Array(await crypto.subtle.digest('SHA-256',buf))].map(b=>b.toString(16).padStart(2,'0')).join('')}
async function shrink(file,q){if(!q)return file;const bmp=await createImageBitmap(file);const c=new OffscreenCanvas(bmp.width,bmp.height);c.getContext('2d').drawImage(bmp,0,0);const b=await c.convertToBlob({type:'image/webp',quality:q});return b.size<file.size?b:file}
$('go').onclick=async()=>{$('go').disabled=true;const q=+document.querySelector('input[name=q]:checked').value;const auth={'Authorization':'Bearer '+$('pw').value}
 try{const byName=new Map(files.map(f=>[f.name,f]));const names=[...new Set(Object.values(packJson.entries))];const list=[],blobs=new Map(),rename={}
  for(let i=0;i<names.length;i++){const f=byName.get(names[i]);if(!f)throw new Error('pack.json names '+names[i]+' but that file is not in the folder.')
   const b=await shrink(f,q);const nm=b===f?f.name:f.name.replace(/\\.(png|jpe?g|webp)$/i,'')+'.webp';rename[names[i]]=nm;const buf=await b.arrayBuffer();blobs.set(nm,buf);list.push({name:nm,sha256:await sha(buf),bytes:buf.byteLength})
   if(i%25===0){$('msg').textContent='Preparing '+(i+1)+' of '+names.length+'…';$('bar').style.width=(i/names.length*30)+'%'}}
  let r=await fetch('/api/owner/publish/start',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({pack:packJson.folder||packDir,files:list})});let j=await r.json();if(!r.ok)throw new Error(j.error)
  const need=j.need;let done=0;$('msg').textContent=j.have+' already online, '+need.length+' to send…'
  const work=need.slice();async function worker(){while(work.length){const nm=work.shift();const it=list.find(x=>x.name===nm);const rr=await fetch('/api/owner/publish/'+j.uploadId+'/file/'+encodeURIComponent(nm),{method:'PUT',headers:{...auth,'X-Sha256':it.sha256},body:blobs.get(nm)});if(!rr.ok)throw new Error((await rr.json()).error);done++;$('bar').style.width=(30+done/need.length*65)+'%';$('msg').textContent='Sending '+done+' of '+need.length+'…'}}
  await Promise.all([worker(),worker(),worker(),worker()])
  const entries={};for(const[k,v]of Object.entries(packJson.entries))entries[k]=rename[v]
  r=await fetch('/api/owner/publish/'+j.uploadId+'/finish',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({packJson:{...packJson,entries}})});j=await r.json();if(!r.ok)throw new Error(j.error)
  $('bar').style.width='100%';$('msg').innerHTML='<span class="ok">✓ Revision '+j.revision+' is online ('+j.pictures+' pictures, '+j.newPictures+' new).</span>'+(j.url?' Players paste this into Image packs › Online URL:<br><code>'+esc(j.url)+'</code>':'');loadPacks()
 }catch(e){$('msg').innerHTML='<span class="bad">'+esc(e.message)+'</span>'}finally{$('go').disabled=false}}
try{const k=localStorage.getItem('wayward-kit-owner-key');if(k)$('pw').value=k}catch(e){}
$('qsGo').onclick=async()=>{const t=$('qsToken').value.trim();if(!t){$('qsMsg').textContent='Paste the setup token first.';return}
 $('qsGo').disabled=true;const done=[];const show=x=>{$('qsMsg').innerHTML=done.map(d=>'<span class="ok">✓ '+esc(d)+'</span>').join('<br>')+(x?'<br>'+x:'')}
 show('Working…');try{for(let i=0;i<20;i++){const r=await fetch('/api/quick-setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:t})});const j=await r.json()
  if(!r.ok){show('<span class="bad">'+esc(j.error||'Something went wrong.')+'</span>');return}
  (j.steps||[]).forEach(s=>{if(!done.includes(s))done.push(s)})
  if(j.key){$('qsKey').value=j.key;$('qsKeyRow').hidden=false;$('pw').value=j.key;try{localStorage.setItem('wayward-kit-owner-key',j.key)}catch(e){}}
  if(j.next==='done'){$('qsToken').value='';show(j.key?'<b>That&#39;s your owner key above: copy it into your password manager now. It is not shown again.</b> The setup token switches itself off tomorrow if you set an end date; otherwise delete it (step 3).':'All set. The setup token switches itself off tomorrow if you set an end date; otherwise delete it (step 3).');runCheck();return}
  show('Starting your kit with its storage… (a few seconds)');await new Promise(z=>setTimeout(z,3000))}
  show('<span class="bad">Your kit is taking long to restart. Press Set up my kit again in a minute.</span>')}
 catch(e){show('<span class="bad">'+esc(e.message)+'</span>')}finally{$('qsGo').disabled=false}}
$('qsCopy').onclick=()=>{$('qsKey').select();navigator.clipboard&&navigator.clipboard.writeText($('qsKey').value)}
$('claim').onclick=async()=>{$('claim').disabled=true;const r=await fetch('/api/claim',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code:$('claimCode').value})});const j=await r.json()
 if(!r.ok){$('claimMsg').textContent=j.error||'Could not make a key.';$('claim').disabled=false;return}
 $('newKey').value=j.key;$('keyRow').hidden=false;$('pw').value=j.key;try{localStorage.setItem('wayward-kit-owner-key',j.key)}catch(e){}
 $('claimMsg').innerHTML='<span class="ok">✓ Done. This browser remembers it. Copy it and keep it safe: it is not shown again.</span> Lost it? <a data-cf="r2" target="_blank">Open R2 ↗</a> › your bucket, delete kit-owner.json and make a new one.';cfLinks();runCheck()}
$('changeKey').onclick=async()=>{const r=await fetch('/api/owner/new-key',{method:'POST',headers:{'Authorization':'Bearer '+$('pw').value}});const j=await r.json()
 if(!r.ok){$('changeMsg').textContent=j.error||'Could not change it.';return}
 $('pw').value=j.key;try{localStorage.setItem('wayward-kit-owner-key',j.key)}catch(e){}
 $('changeMsg').innerHTML='<span class="ok">✓ New key: <code>'+esc(j.key)+'</code></span> Copy it and keep it safe; it is not shown again. The old key no longer works.'}
$('copyKey').onclick=()=>{navigator.clipboard.writeText($('newKey').value);$('copyKey').textContent='Copied'}
runCheck();loadPacks()
</script>`
