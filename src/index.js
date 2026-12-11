// Wayward crowd pack kit 0.5.1. One file: paste it into a Cloudflare Worker (Edit code), or deploy with wrangler.
const VERSION = '0.5.2'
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
//   GET  /crowd/<pack>                     the pack's public gallery (vote keep/discard) guidepost.crowd.gallery
//   GET  /api/crowd/<pack>                 pack, preset link, gallery pictures       guidepost.crowd.info
//   POST /api/crowd/<pack>/join            contributor: a name to be credited with   guidepost.crowd.join
//   POST /api/crowd/<pack>/send            contributor: one picture into the inbox   guidepost.crowd.send
//   GET  /crowd/<pack>/pic/<id>            one gallery picture                       guidepost.crowd.picture
//   POST /api/crowd/<pack>/vote            anyone: keep / discard / none             guidepost.crowd.vote
//   GET  /api/crowd/<pack>/mine            contributor: own pictures, states, notes  guidepost.crowd.mine
//   GET  /api/owner/crowd/<pack>           owner: inbox, gallery, people, settings   guidepost.crowd.ownerInbox
//   POST /api/owner/crowd/<pack>/config    owner: open/close, checking, limits       guidepost.crowd.setCrowd
//   POST /api/owner/crowd/<pack>/decide    owner: let through, throw out, add, block guidepost.crowd.decide
//   POST /api/owner/preset/<pack>          owner: save the pack's preset.json        guidepost.crowd.savePreset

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
  // 0.5.2: written only if no other change landed since this one started (a double click, two tabs), so the key shown
  // is always the one that works
  const o = await env.PICS.get(OWNER_FILE)
  const put = await env.PICS.put(OWNER_FILE, JSON.stringify({ sha256: await sha256Hex(new TextEncoder().encode(key)), at: new Date().toISOString() }, null, 1), {
    onlyIf: o ? { etagMatches: o.etag } : { etagDoesNotMatch: '*' },
    httpMetadata: { contentType: 'application/json; charset=utf-8', cacheControl: 'no-cache' },
  })
  if (!put) return fail(409, 'Another key change happened at the same moment, so this one was not made. Use the key that one showed, or sign in again and press New key once.')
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

// 0.5.2: the names stored in a pack's folder, so a picture .files.json still names but that is gone from the bucket
// (deleted by hand, a cleanup rule) is sent again instead of being trusted
async function storedNames(env, dir) {
  const out = new Set()
  let cursor
  do {
    const l = await env.PICS.list({ prefix: dir, cursor, limit: 1000 })
    for (const o of l.objects || []) out.add(o.key.slice(dir.length))
    cursor = l.truncated ? l.cursor : undefined
  } while (cursor)
  return out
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
  const there = Object.keys(have).length ? await storedNames(env, 'packs/' + pack + '/') : new Set()
  const need = files.filter(f => !(have[f.sha256] && there.has(have[f.sha256]))).map(f => f.name)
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
  // 0.5.2: an entry of .files.json whose picture is gone from the bucket is dropped, so the picture sent again is used
  const there = await storedNames(env, dir)
  const stale = Object.keys(have).filter(sha => !there.has(have[sha]))
  for (const sha of stale) delete have[sha]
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
  // preset.json from the pack folder (workflow, LoRAs, prompts): saved next to pack.json and named in it
  if (b.preset != null) {
    try { await savePreset(env, s.pack, b.preset) } catch (e) { return fail(e.status || 500, e.message) }
  }
  // 0.5.2: pack.json is written only if nothing else wrote it since it was read (a crowd picture added in another tab
  // while this publish ran): then it is read again and built again, so that picture stays
  const own = entries
  let out, keptCrowd = []
  await updateJson(env, dir + 'pack.json', old => {
    const entries = { ...own }
    const revision = ((old && old.revision) || 0) + 1
    // pictures added from the crowd aren't in the owner's folder: they stay, unless the folder has its own for that key
    keptCrowd = []
    for (const [key, stored] of Object.entries((old && old.entries) || {}))
      if (!(key in entries) && /^crowd-[0-9a-f]{16}\.(webp|png|jpg)$/.test(stored)) { entries[key] = stored; keptCrowd.push(key) }
    let credits = Array.isArray(b.credits) ? b.credits.filter(c => c && typeof c.name === 'string').map(c => ({ name: c.name.slice(0, 60), pictures: Array.isArray(c.pictures) ? c.pictures.filter(k => k in entries) : [] })) : (old && old.credits) || []
    if (Array.isArray(b.credits) && keptCrowd.length)
      for (const c of (old && old.credits) || []) {
        const mine = (c.pictures || []).filter(k => keptCrowd.includes(k))
        if (!mine.length) continue
        const to = credits.find(x => x.name === c.name)
        if (to) to.pictures = [...new Set([...to.pictures, ...mine])]; else credits.push({ name: c.name, pictures: mine })
      }
    out = { ...pj, entries, entryCount: Object.keys(entries).length, revision, credits, publishedAt: new Date().toISOString(), publishedWith: 'wayward-crowd-kit ' + VERSION }
    if (b.preset != null) out.preset = 'preset.json'
    else if (old && old.preset) out.preset = old.preset
    return out
  })
  const revision = out.revision
  await updateJson(env, dir + '.files.json', cur => {
    const o = Object.assign({}, cur || {})
    for (const sha of stale) if (!have[sha]) delete o[sha]
    return Object.assign(o, have)
  })
  await updateJson(env, 'packs/index.json', index => {
    index = index || { packs: {} }
    index.packs[s.pack] = { name: pj.name || s.pack, revision, pictures: out.entryCount, at: out.publishedAt }
    return index
  })
  await env.PICS.delete('uploads/' + id + '.json')
  const info = await kitInfo(env)
  return json({ ok: true, revision, pictures: out.entryCount, newPictures: changed, crowdKept: keptCrowd.length, url: (info.publicBase || origin) + '/' + dir + 'pack.json' })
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

// ---------- Crowd: other people draw pictures for a pack, everyone votes, the owner adds the winners ----------
// Nobody's GPU is used here: contributors draw on their own PCs with the pack's preset (preset.json: workflow,
// LoRAs, prompts) and send finished pictures in. Everything the crowd sends lives under a folder in the bucket
// whose name is random (crowd-<random>/), so the bucket's public address can't be used to read the inbox.
// Limits that keep it calm: pictures only (WebP, PNG, JPEG, 1.9 MB), a picture key that belongs to the pack's
// character, a daily limit per contributor and per connection, a cap on pictures waiting, the owner checks new
// pictures before anyone sees them (on by default), and one vote per connection per picture.
const CROWD_DEFAULTS = { open: false, check: true, perDay: 20, inboxMax: 300, newNames: 5, wanted: [], howTo: '' }
// item states: waiting (owner hasn't looked), open (in the gallery for votes), aside (kept for later, only the owner
// sees it), bad (a bad picture, kept with the owner's note so the sender can see why), added (in the pack), out (thrown out)
const KEY_RE = /^[A-Za-z0-9._-]{1,300}$/
const ID_RE = /^[0-9a-f]{24}$/
const PRESET_MAX = 1000000
let crowdRootCache = null
async function crowdRoot(env) {
  if (crowdRootCache) return crowdRootCache
  const find = async () => {
    const l = await env.PICS.list({ prefix: 'crowd-', delimiter: '/' })
    return (l.delimitedPrefixes || []).filter(p => /^crowd-[0-9a-f]{32}\/$/.test(p)).sort()[0] || null
  }
  let root = await find()
  if (!root) {
    await env.PICS.put('crowd-' + randomId() + randomId().slice(0, 8) + '/made.txt', new Date().toISOString())
    root = await find() // two first visitors at once both end up on the same (first) folder
  }
  return (crowdRootCache = root)
}
// read, change, write back only if nobody else wrote in between (tries again if they did)
async function updateJson(env, key, change, tries = 6) {
  for (let i = 0; i < tries; i++) {
    const o = await env.PICS.get(key)
    let data = null
    if (o) { try { data = JSON.parse(await o.text()) } catch { data = null } }
    const out = await change(data)
    if (out === undefined) return data
    const put = await env.PICS.put(key, JSON.stringify(out), {
      onlyIf: o ? { etagMatches: o.etag } : { etagDoesNotMatch: '*' },
      httpMetadata: { contentType: 'application/json; charset=utf-8', cacheControl: 'no-cache' },
    })
    if (put) return out
    await new Promise(r => setTimeout(r, 30 + Math.random() * 120))
  }
  throw new Error('Busy right now, try again in a moment.')
}
const today = () => new Date().toISOString().slice(0, 10)
async function crowdSalt(env) {
  const root = await crowdRoot(env)
  const o = await env.PICS.get(root + 'salt.txt')
  if (o) return (await o.text()).trim()
  const s = randomId() + randomId()
  await env.PICS.put(root + 'salt.txt', s, { onlyIf: { etagDoesNotMatch: '*' } })
  return ((await (await env.PICS.get(root + 'salt.txt')).text()) || s).trim()
}
// who is asking, without keeping their address: a salted hash of the connection's address
async function connHash(req, env) {
  const ip = req.headers.get('CF-Connecting-IP') || req.headers.get('X-Forwarded-For') || 'local'
  return (await sha256Hex(new TextEncoder().encode((await crowdSalt(env)) + '|' + ip))).slice(0, 20)
}
async function crowdConfig(env, pack) {
  const root = await crowdRoot(env)
  return Object.assign({}, CROWD_DEFAULTS, (await readJson(env, root + pack + '/config.json')) || {})
}
async function packOf(env, pack) {
  if (!PACK_RE.test(pack)) return null
  return readJson(env, 'packs/' + pack + '/pack.json')
}
// a picture key belongs to the pack when it starts with the pack's character id (or is her preview)
function keyFits(pj, key) {
  if (!KEY_RE.test(key)) return false
  const id = pj && pj.wife && typeof pj.wife.id === 'string' ? pj.wife.id : ''
  if (!id) return true
  return key.startsWith(id + '__') || key.startsWith('wife_preview_' + id)
}
// counts one thing for today (send, join, vote) and says no once the limit is reached
async function countToday(env, pack, kind, who, limit) {
  const root = await crowdRoot(env)
  let over = false
  await updateJson(env, root + pack + '/day/' + today() + '.json', d => {
    d = d || {}
    const m = (d[kind] = d[kind] || {})
    if ((m[who] || 0) >= limit) { over = true; return undefined }
    m[who] = (m[who] || 0) + 1
    return d
  })
  return !over
}
// 0.5.2: gives one back (a send that didn't go in)
async function uncountToday(env, pack, kind, who) {
  const root = await crowdRoot(env)
  await updateJson(env, root + pack + '/day/' + today() + '.json', d => {
    const m = d && d[kind]
    if (!m || !m[who]) return undefined
    if (--m[who] <= 0) delete m[who]
    return d
  })
}
// what the owner wants drawn: each line is a picture key or the start of one (the character id may be left off)
function wantedRows(cfg, pj, items) {
  const id = pj && pj.wife && pj.wife.id ? pj.wife.id : ''
  const keys = Object.keys((pj && pj.entries) || {})
  return (cfg.wanted || []).map(line => {
    const full = id && !line.startsWith(id + '__') && !line.startsWith('wife_preview_') ? id + '__' + line : line
    return { line, key: full, inPack: keys.filter(k => k.startsWith(full)).length, sent: items.filter(i => i.key.startsWith(full) && i.state !== 'out' && i.state !== 'bad').length }
  })
}
const crowdItem = it => ({ id: it.id, key: it.key, name: it.name, at: it.at, state: it.state, up: it.up || 0, down: it.down || 0, bytes: it.bytes, prompt: it.prompt || '', shownAt: it.shownAt || (it.state === 'open' || it.state === 'added' ? it.at : null) })

// GET /api/crowd/<pack>: what anyone may see: the pack, whether it takes pictures, its preset, and the gallery
async function crowdInfo(env, pack, origin) {
  const pj = await packOf(env, pack)
  if (!pj) return fail(404, 'No pack with that name on this kit.')
  const cfg = await crowdConfig(env, pack)
  const root = await crowdRoot(env)
  const idx = (await readJson(env, root + pack + '/index.json')) || { items: {} }
  const items = Object.values(idx.items).filter(it => it.state === 'open' || it.state === 'added').map(crowdItem)
  const waiting = Object.values(idx.items).filter(it => it.state === 'waiting').length
  const info = await kitInfo(env)
  const base = info.publicBase || origin
  return json({
    pack, name: pj.name || pack, character: pj.wife && pj.wife.id || null, revision: pj.revision || 0,
    open: !!cfg.open, check: !!cfg.check, perDay: cfg.perDay, waiting,
    howTo: cfg.howTo || '', wanted: wantedRows(cfg, pj, Object.values(idx.items)),
    packUrl: base + '/packs/' + pack + '/pack.json',
    preset: pj.preset ? base + '/packs/' + pack + '/' + pj.preset : null,
    gallery: origin + '/crowd/' + pack,
    items,
  })
}

// POST /api/crowd/<pack>/join { name }: a contributor gets an id and a secret (kept in their browser)
async function crowdJoin(req, env, pack) {
  const pj = await packOf(env, pack)
  if (!pj) return fail(404, 'No pack with that name on this kit.')
  const cfg = await crowdConfig(env, pack)
  if (!cfg.open) return fail(403, 'This pack is not taking pictures right now.')
  const b = await req.json().catch(() => ({}))
  const name = String(b.name || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 40)
  if (name.length < 2) return fail(400, 'Type a name to be credited with (2 to 40 letters).')
  if (!(await countToday(env, pack, 'join', await connHash(req, env), cfg.newNames || CROWD_DEFAULTS.newNames))) return fail(429, 'Too many new names from this connection today. Try again tomorrow.')
  const id = randomId().slice(0, 16), secret = randomId() + randomId()
  const sha = await sha256Hex(new TextEncoder().encode(secret))
  const root = await crowdRoot(env)
  await updateJson(env, root + pack + '/people.json', p => {
    p = p || {}
    p[id] = { name, sha, at: new Date().toISOString(), sent: 0, blocked: false }
    return p
  })
  return json({ ok: true, contributor: id + '.' + secret, name })
}

async function contributorOf(req, env, pack) {
  const h = req.headers.get('Authorization') || ''
  const m = h.match(/^Crowd ([0-9a-f]{16})\.([0-9a-f]{48})$/)
  if (!m) return null
  const root = await crowdRoot(env)
  const people = (await readJson(env, root + pack + '/people.json')) || {}
  const p = people[m[1]]
  if (!p) return null
  const sha = await sha256Hex(new TextEncoder().encode(m[2]))
  return sameText(sha, p.sha) ? { id: m[1], ...p } : null
}

// POST /api/crowd/<pack>/send (form: picture, key, prompt?): one picture into the pack's inbox
async function crowdSend(req, env, pack) {
  const pj = await packOf(env, pack)
  if (!pj) return fail(404, 'No pack with that name on this kit.')
  const cfg = await crowdConfig(env, pack)
  if (!cfg.open) return fail(403, 'This pack is not taking pictures right now.')
  const who = await contributorOf(req, env, pack)
  if (!who) return fail(401, 'Join this pack first (your name), then send.')
  if (who.blocked) return fail(403, 'The pack owner turned off sending for this name.')
  if (+(req.headers.get('Content-Length') || 0) > PIC_MAX + 20000) return fail(413, 'That picture is too big (1.9 MB at most).')
  let form
  try { form = await req.formData() } catch { return fail(400, 'Send the picture as a form (picture, key).') }
  const file = form.get('picture'), key = String(form.get('key') || '')
  if (!file || typeof file === 'string') return fail(400, 'No picture was sent.')
  if (!keyFits(pj, key)) return fail(400, 'That picture key is not one of this pack\'s character (' + (pj.wife && pj.wife.id) + ').')
  const buf = await file.arrayBuffer()
  if (buf.byteLength > PIC_MAX) return fail(413, 'That picture is too big (1.9 MB at most).')
  const type = picType(new Uint8Array(buf))
  if (!type) return fail(400, 'That is not a WebP, PNG or JPEG picture.')
  const sha = await sha256Hex(buf), id = sha.slice(0, 24), ext = type.split('/')[1].replace('jpeg', 'jpg')
  const root = await crowdRoot(env), dir = root + pack + '/'
  const idx0 = (await readJson(env, dir + 'index.json')) || { items: {} }
  if (idx0.items[id]) return json({ ok: true, id, state: idx0.items[id].state, already: true })
  const live = Object.values(idx0.items).filter(it => it.state === 'waiting' || it.state === 'open').length
  if (live >= cfg.inboxMax) return fail(429, 'This pack\'s inbox is full until the owner goes through it.')
  if (!(await countToday(env, pack, 'send', who.id, cfg.perDay))) return fail(429, 'You sent ' + cfg.perDay + ' pictures today, the most this pack takes from one name a day.')
  const conn = await connHash(req, env)
  if (!(await countToday(env, pack, 'ip', conn, cfg.perDay * 2))) {
    await uncountToday(env, pack, 'send', who.id)
    return fail(429, 'Too many pictures from this connection today.')
  }
  // 0.5.2: a send that doesn't end up in the inbox (the inbox filled up meanwhile, the same picture sent twice at once,
  // a storage error) gives back the day's counts, and only a picture that went in counts as sent
  const refund = () => Promise.all([uncountToday(env, pack, 'send', who.id), uncountToday(env, pack, 'ip', conn)]).catch(() => {})
  const prompt = String(form.get('prompt') || '').slice(0, 4000)
  const sentNote = String(form.get('note') || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 500)
  const state = cfg.check ? 'waiting' : 'open', now = new Date().toISOString()
  let result = ''
  try {
    await env.PICS.put(dir + 'pic/' + id + '.' + ext, buf, { httpMetadata: { contentType: type, cacheControl: 'no-cache' } })
    await updateJson(env, dir + 'index.json', idx => {
      idx = idx || { items: {} }
      if (idx.items[id]) { result = 'already:' + idx.items[id].state; return undefined }
      // the inbox limit is checked here, with the write, so two sends at once can't both take its last place
      const live = Object.values(idx.items).filter(it => it.state === 'waiting' || it.state === 'open').length
      if (live >= cfg.inboxMax) { result = 'full'; return undefined }
      idx.items[id] = { id, sha, key, ext, bytes: buf.byteLength, by: who.id, name: who.name, at: now, shownAt: state === 'open' ? now : null, state, up: 0, down: 0, prompt, sentNote }
      result = 'in'
      return idx
    })
  } catch (e) {
    await refund()
    throw e
  }
  if (result !== 'in') {
    await refund()
    if (result === 'full') {
      await env.PICS.delete(dir + 'pic/' + id + '.' + ext).catch(() => {})
      return fail(429, 'This pack\'s inbox is full until the owner goes through it.')
    }
    return json({ ok: true, id, state: result.slice(8), already: true })
  }
  await updateJson(env, dir + 'people.json', p => { if (p && p[who.id]) { p[who.id].sent = (p[who.id].sent || 0) + 1; return p } })
  return json({ ok: true, id, state })
}

// GET /api/crowd/<pack>/mine: a contributor's own pictures, what the owner did with each, and the owner's notes
async function crowdMine(req, env, pack) {
  const who = await contributorOf(req, env, pack)
  if (!who) return fail(401, 'Join this pack first.')
  const root = await crowdRoot(env)
  const idx = (await readJson(env, root + pack + '/index.json')) || { items: {} }
  const items = Object.values(idx.items).filter(it => it.by === who.id).sort((a, b) => String(b.at).localeCompare(String(a.at)))
    .map(it => ({ id: it.id, key: it.key, at: it.at, state: it.state, note: it.note || '', addedAs: it.addedAs || null, up: it.up || 0, down: it.down || 0 }))
  return json({ name: who.name, blocked: !!who.blocked, items })
}

// GET /crowd/<pack>/pic/<id>: a picture in the gallery (only ones the owner let through, or already in the pack)
async function crowdPic(env, pack, id, owner, ext) {
  if (!PACK_RE.test(pack) || !ID_RE.test(id)) return fail(404, 'Nothing here.')
  const root = await crowdRoot(env)
  // the owner's page says the file type, so it needn't read the list for every picture
  if (!(owner && /^(webp|png|jpg)$/.test(ext || ''))) {
    const idx = (await readJson(env, root + pack + '/index.json')) || { items: {} }
    const it = idx.items[id]
    if (!it || (!owner && it.state !== 'open' && it.state !== 'added')) return fail(404, 'Nothing here.')
    ext = it.ext
  }
  const o = await env.PICS.get(root + pack + '/pic/' + id + '.' + ext)
  if (!o) return fail(404, 'Nothing here.')
  const headers = new Headers(cors())
  o.writeHttpMetadata(headers)
  headers.set('Cache-Control', owner ? 'private, no-store' : 'public, max-age=300')
  return new Response(o.body, { headers })
}

// POST /api/crowd/<pack>/vote { id, vote: 'keep' | 'discard' | 'none' }: one vote per connection per picture
async function crowdVote(req, env, pack) {
  const b = await req.json().catch(() => ({}))
  const id = String(b.id || ''), v = b.vote === 'keep' ? 1 : b.vote === 'discard' ? -1 : 0
  if (!PACK_RE.test(pack) || !ID_RE.test(id)) return fail(400, 'Which picture?')
  const root = await crowdRoot(env), dir = root + pack + '/'
  const idx0 = (await readJson(env, dir + 'index.json')) || { items: {} }
  if (!idx0.items[id] || idx0.items[id].state !== 'open') return fail(404, 'That picture is not up for votes.')
  const who = await connHash(req, env)
  if (!(await countToday(env, pack, 'vote', who, 400))) return fail(429, 'That is a lot of votes for one day. Come back tomorrow.')
  const votes = await updateJson(env, dir + 'votes/' + id + '.json', d => {
    d = d || {}
    if ((d[who] || 0) === v) return undefined
    if (v) d[who] = v; else delete d[who]
    return d
  }) || {}
  let up = Object.values(votes).filter(x => x === 1).length, down = Object.values(votes).filter(x => x === -1).length
  // 0.5.2: the totals are counted again from the votes as they are after the list was read, so a vote whose write lands
  // last can't put back totals from before another vote
  await updateJson(env, dir + 'index.json', async idx => {
    const it = idx && idx.items[id]
    if (!it) return undefined
    const now = (await readJson(env, dir + 'votes/' + id + '.json')) || {}
    up = Object.values(now).filter(x => x === 1).length; down = Object.values(now).filter(x => x === -1).length
    if (it.up === up && it.down === down) return undefined
    it.up = up; it.down = down
    return idx
  })
  return json({ ok: true, id, up, down, yours: v === 1 ? 'keep' : v === -1 ? 'discard' : 'none' })
}

// ----- owner side -----
async function crowdOwnerList(env, pack) {
  const pj = await packOf(env, pack)
  if (!pj) return fail(404, 'No pack with that name on this kit.')
  const root = await crowdRoot(env)
  const idx = (await readJson(env, root + pack + '/index.json')) || { items: {} }
  const people = (await readJson(env, root + pack + '/people.json')) || {}
  return json({
    config: await crowdConfig(env, pack),
    wanted: wantedRows(await crowdConfig(env, pack), pj, Object.values(idx.items)),
    items: Object.values(idx.items).filter(it => it.state !== 'out').map(it => ({ ...crowdItem(it), by: it.by, ext: it.ext, note: it.note || '', sentNote: it.sentNote || '', inPack: pj.entries && pj.entries[it.key] === 'crowd-' + it.sha.slice(0, 16) + '.' + it.ext })),
    people: Object.entries(people).map(([id, p]) => ({ id, name: p.name, sent: p.sent || 0, blocked: !!p.blocked, at: p.at })),
    preset: pj.preset || null,
  })
}
async function crowdSetConfig(req, env, pack) {
  if (!(await packOf(env, pack))) return fail(404, 'Publish the pack first, then open it to the crowd.')
  const b = await req.json().catch(() => ({}))
  const root = await crowdRoot(env)
  const cfg = await updateJson(env, root + pack + '/config.json', c => {
    c = Object.assign({}, CROWD_DEFAULTS, c || {})
    if (typeof b.open === 'boolean') c.open = b.open
    if (typeof b.check === 'boolean') c.check = b.check
    if (b.newNames != null) c.newNames = Math.max(1, Math.min(100, Math.round(+b.newNames) || CROWD_DEFAULTS.newNames))
    if (Array.isArray(b.wanted)) c.wanted = [...new Set(b.wanted.map(x => String(x).trim()).filter(x => KEY_RE.test(x)))].slice(0, 300)
    if (typeof b.howTo === 'string') c.howTo = b.howTo.slice(0, 4000)
    if (b.perDay != null) c.perDay = Math.max(1, Math.min(200, Math.round(+b.perDay) || CROWD_DEFAULTS.perDay))
    if (b.inboxMax != null) c.inboxMax = Math.max(10, Math.min(3000, Math.round(+b.inboxMax) || CROWD_DEFAULTS.inboxMax))
    return c
  })
  return json({ ok: true, config: cfg })
}
// POST /api/owner/crowd/<pack>/decide { ids, do: 'show' | 'aside' | 'bad' | 'reject' | 'add' | 'variant' | 'edit' | 'block' | 'unblock', person?, note?, prompt? }
async function crowdDecide(req, env, pack, origin) {
  const pj = await packOf(env, pack)
  if (!pj) return fail(404, 'No pack with that name on this kit.')
  const b = await req.json().catch(() => ({}))
  const act = String(b.do || '')
  const root = await crowdRoot(env), dir = root + pack + '/'
  if (act === 'block' || act === 'unblock') {
    const person = String(b.person || '')
    await updateJson(env, dir + 'people.json', p => { if (p && p[person]) { p[person].blocked = act === 'block'; return p } })
    if (act === 'unblock') return json({ ok: true })
    // blocking also takes away everything of theirs that isn't in the pack yet
    const idx = (await readJson(env, dir + 'index.json')) || { items: {} }
    // 0.5.2: set-aside and bad ones too (everything not in the pack), as this says
    b.ids = Object.values(idx.items).filter(it => it.by === person && ['waiting', 'open', 'aside', 'bad'].includes(it.state)).map(it => it.id)
    if (!b.ids.length) return json({ ok: true, changed: 0 })
    return crowdDecide(new Request(req.url, { method: 'POST', body: JSON.stringify({ ids: b.ids, do: 'reject' }) }), env, pack, origin)
  }
  const ids = (Array.isArray(b.ids) ? b.ids : []).map(String).filter(x => ID_RE.test(x)).slice(0, 500)
  if (!ids.length) return fail(400, 'No pictures picked.')
  const idx0 = (await readJson(env, dir + 'index.json')) || { items: {} }
  const found = ids.map(id => idx0.items[id]).filter(Boolean)
  const note = b.note == null ? null : String(b.note).replace(/[\u0000-\u001f]/g, ' ').slice(0, 500)
  if (act === 'edit') {
    // the owner's note (the sender sees it) and the prompt kept for this picture (goes into preset.json when added)
    await updateJson(env, dir + 'index.json', idx => {
      for (const id of ids) if (idx && idx.items[id]) {
        if (note != null) idx.items[id].note = note
        if (b.prompt != null) idx.items[id].prompt = String(b.prompt).slice(0, 4000)
      }
      return idx
    })
    return json({ ok: true, changed: found.length })
  }
  if (act === 'show' || act === 'reject' || act === 'aside' || act === 'bad') {
    const to = { show: 'open', reject: 'out', aside: 'aside', bad: 'bad' }[act]
    await updateJson(env, dir + 'index.json', idx => {
      for (const id of ids) if (idx && idx.items[id] && idx.items[id].state !== 'added') {
        // "New" in the gallery counts from when a picture went up for votes, not from when it was sent
        if (to === 'open' && idx.items[id].state !== 'open') idx.items[id].shownAt = new Date().toISOString()
        idx.items[id].state = to
        if (note != null) idx.items[id].note = note
        // 0.5.2: a thrown-out picture's record keeps only what tells the sender and stops the same picture coming back
        // (its prompt and words were the bulk of the list, which every send, vote and page reads)
        if (to === 'out') { const it = idx.items[id]; idx.items[id] = { id: it.id, sha: it.sha, key: it.key, ext: it.ext, by: it.by, name: it.name, at: it.at, state: 'out', note: it.note || '' } }
      }
      return idx
    })
    if (to === 'out') {
      const gone = found.filter(it => it.state !== 'added')
      if (gone.length) await env.PICS.delete(gone.flatMap(it => [dir + 'pic/' + it.id + '.' + it.ext, dir + 'votes/' + it.id + '.json'])).catch(() => {})
    }
    return json({ ok: true, changed: found.length })
  }
  if (act !== 'add' && act !== 'variant') return fail(400, 'Unknown action.')
  // add: copy each picture into the pack, point its key at it, and publish a new revision with credits
  const pdir = 'packs/' + pack + '/'
  const have = (await readJson(env, pdir + '.files.json')) || {}
  const added = [], replaced = []
  const byKey = new Map()
  const entries0 = pj.entries || {}
  if (act === 'variant') {
    // as a new variant: the same picture key with the next free __v-N, so the picture it would replace stays
    const used = new Set(Object.keys(entries0))
    for (const it0 of found) {
      const stem = it0.key.replace(/__v-\d+$/, '')
      const stored0 = have[it0.sha] || 'crowd-' + it0.sha.slice(0, 16) + '.' + it0.ext
      const same = Object.keys(entries0).find(k => entries0[k] === stored0 && k.replace(/__v-\d+$/, '') === stem)
      let n = 0
      while (!same && used.has(stem + '__v-' + n)) n++
      const target = same || stem + '__v-' + n
      used.add(target)
      byKey.set(target, { ...it0, key: target })
    }
  } else for (const it of found) byKey.set(it.key, it) // two picked for one key: the last one wins
  const already = []
  await Promise.all([...byKey.values()].map(async it => {
    const stored = have[it.sha] || 'crowd-' + it.sha.slice(0, 16) + '.' + it.ext
    // already in the pack for this key (a repeat press, or a page that closed halfway): only mark it added
    if (entries0[it.key] === stored) { already.push(it); return }
    if (!have[it.sha]) {
      const o = await env.PICS.get(dir + 'pic/' + it.id + '.' + it.ext)
      if (!o) return
      await env.PICS.put(pdir + stored, await o.arrayBuffer(), { httpMetadata: { contentType: TYPES[it.ext], cacheControl: 'public, max-age=31536000, immutable' } })
      have[it.sha] = stored
    }
    added.push({ it, stored })
  }))
  const markAdded = list => updateJson(env, dir + 'index.json', idx => {
    let n = 0
    for (const it of list) if (idx && idx.items[it.id] && idx.items[it.id].state !== 'added') { idx.items[it.id].state = 'added'; if (it.key !== idx.items[it.id].key) idx.items[it.id].addedAs = it.key; n++ }
    return n ? idx : undefined
  })
  if (!added.length) {
    if (already.length) { await markAdded(already); return json({ ok: true, revision: pj.revision, added: 0, replaced: 0, alreadyIn: already.length }) }
    return fail(400, 'None of those pictures could be found.')
  }
  let out
  await updateJson(env, pdir + 'pack.json', p => {
    replaced.length = 0
    p = p || pj
    p.entries = p.entries || {}
    const credits = Array.isArray(p.credits) ? p.credits : []
    for (const { it, stored } of added) {
      if (p.entries[it.key] && p.entries[it.key] !== stored) replaced.push(it.key)
      p.entries[it.key] = stored
      // the key's credit moves to whoever drew the picture it shows now
      for (const c of credits) c.pictures = (c.pictures || []).filter(k => k !== it.key)
      let c = credits.find(x => x.name === it.name)
      if (!c) credits.push(c = { name: it.name, pictures: [] })
      c.pictures.push(it.key)
    }
    p.credits = credits.filter(c => c.pictures.length)
    p.entryCount = Object.keys(p.entries).length
    p.revision = (p.revision || 0) + 1
    p.publishedAt = new Date().toISOString()
    p.publishedWith = 'wayward-crowd-kit ' + VERSION
    return (out = p)
  })
  await Promise.all([
    putJson(env, pdir + '.files.json', have),
    updateJson(env, 'packs/index.json', ix => {
      ix = ix || { packs: {} }
      ix.packs[pack] = { name: out.name || pack, revision: out.revision, pictures: out.entryCount, at: out.publishedAt }
      return ix
    }),
    markAdded([...added.map(a => a.it), ...already]),
  ])
  // the prompt each added picture was drawn with goes into the pack's preset, so the pack keeps its prompts
  const withPrompt = added.filter(a => a.it.prompt)
  if (withPrompt.length) {
    await updateJson(env, pdir + 'preset.json', pr => {
      pr = pr || { presetFormat: 1, name: out.name || pack, character: pj.wife ? { id: pj.wife.id, name: pj.wife.name } : null }
      pr.keyPrompts = pr.keyPrompts || {}
      for (const { it } of withPrompt) pr.keyPrompts[it.key] = it.prompt
      return pr
    })
    if (!out.preset) await updateJson(env, pdir + 'pack.json', p => { if (p && !p.preset) { p.preset = 'preset.json'; return p } })
  }
  const info = await kitInfo(env)
  return json({ ok: true, revision: out.revision, added: added.length, replaced: replaced.length, url: (info.publicBase || origin) + '/' + pdir + 'pack.json' })
}

// preset.json: the workflow, LoRAs, models and prompts a pack is drawn with. It sits next to pack.json and
// pack.json names it in one optional field ("preset"), so the game's own pack format stays as it is.
function presetProblems(p) {
  if (!p || typeof p !== 'object' || Array.isArray(p)) return 'preset.json is not a JSON object.'
  if (p.presetFormat !== 1) return 'preset.json needs "presetFormat": 1.'
  if (JSON.stringify(p).length > PRESET_MAX) return 'preset.json is too big (1 MB at most).'
  if (p.models != null && !Array.isArray(p.models)) return 'models must be a list.'
  for (const m of p.models || []) {
    if (!m || typeof m.file !== 'string') return 'Each model needs a file name.'
    for (const u of [m.url, m.page]) if (u != null && !/^https:\/\//.test(String(u))) return 'Model links must start with https:// (' + m.file + ').'
  }
  if (p.keyPrompts != null && (typeof p.keyPrompts !== 'object' || Array.isArray(p.keyPrompts))) return 'keyPrompts must be { "picture key": "prompt" }.'
  return ''
}
async function savePreset(env, pack, preset) {
  const bad = presetProblems(preset)
  if (bad) throw Object.assign(new Error(bad), { status: 400 })
  // prompts the kit kept for pictures added from the crowd stay, unless the new preset has its own for that key
  const old = await readJson(env, 'packs/' + pack + '/preset.json')
  if (old && old.keyPrompts) preset.keyPrompts = Object.assign({}, old.keyPrompts, preset.keyPrompts || {})
  await putJson(env, 'packs/' + pack + '/preset.json', preset)
}
async function ownerPreset(req, env, pack) {
  if (!(await packOf(env, pack))) return fail(404, 'Publish the pack first, then add its preset.')
  const b = await req.json().catch(() => null)
  try { await savePreset(env, pack, b) } catch (e) { return fail(e.status || 500, e.message) }
  await updateJson(env, 'packs/' + pack + '/pack.json', p => { if (p && p.preset !== 'preset.json') { p.preset = 'preset.json'; return p } })
  return json({ ok: true })
}

export default {
  async fetch(req, env, ctx) {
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
      // crowd: anyone may look, join, send (within limits) and vote; the owner decides
      let c = p.match(/^\/crowd\/([A-Za-z0-9._-]{1,100})\/?$/)
      if (req.method === 'GET' && c) return new Response(CROWD_PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
      c = p.match(/^\/crowd\/([A-Za-z0-9._-]{1,100})\/pic\/([0-9a-f]{24})$/)
      if (req.method === 'GET' && c) return crowdPic(env, c[1], c[2], false)
      c = p.match(/^\/api\/crowd\/([A-Za-z0-9._-]{1,100})(\/(join|send|vote))?$/)
      if (c && req.method === 'GET' && !c[2]) return crowdInfo(env, c[1], url.origin)
      if (c && req.method === 'POST' && c[3] === 'join') return crowdJoin(req, env, c[1])
      if (c && req.method === 'POST' && c[3] === 'send') return crowdSend(req, env, c[1])
      if (c && req.method === 'POST' && c[3] === 'vote') return crowdVote(req, env, c[1])
      if (req.method === 'GET' && (c = p.match(/^\/api\/crowd\/([A-Za-z0-9._-]{1,100})\/mine$/))) return crowdMine(req, env, c[1])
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
        let oc = p.match(/^\/api\/owner\/crowd\/([A-Za-z0-9._-]{1,100})(\/(config|decide|pic\/([0-9a-f]{24})))?$/)
        if (oc && req.method === 'GET' && !oc[2]) return crowdOwnerList(env, oc[1])
        if (oc && req.method === 'GET' && oc[4]) return crowdPic(env, oc[1], oc[4], true, url.searchParams.get('ext'))
        if (oc && req.method === 'POST' && oc[3] === 'config') return crowdSetConfig(req, env, oc[1])
        if (oc && req.method === 'POST' && oc[3] === 'decide') {
          // the work finishes even if the owner's page closes or reloads halfway
          const work = crowdDecide(req, env, oc[1], url.origin)
          if (ctx && ctx.waitUntil) ctx.waitUntil(work.catch(() => {}))
          return work
        }
        oc = p.match(/^\/api\/owner\/preset\/([A-Za-z0-9._-]{1,100})$/)
        if (oc && req.method === 'POST') return ownerPreset(req, env, oc[1])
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
select{background:var(--panel2);border:1px solid var(--line);color:var(--text);border-radius:8px;padding:7px 9px;font:inherit}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px;margin:6px 0}.card{margin:0;background:var(--panel2);border:1px solid var(--line);border-radius:10px;overflow:hidden}.card img{width:100%;aspect-ratio:2/3;object-fit:cover;display:block;background:#111}.card figcaption{padding:6px 8px;font-size:13px}.card .row{margin:4px 0 0;gap:4px}.card button{padding:4px 8px;font-size:12px}
textarea{background:var(--panel2);border:1px solid var(--line);color:var(--text);border-radius:8px;padding:7px 9px;font:inherit;font-size:13px;width:100%;box-sizing:border-box}.card input[type=text]{padding:4px 6px;font-size:12px}.card details{margin-top:4px}.two{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:8px 0}details{margin:10px 0}summary{cursor:pointer}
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
A <b>Download as zip</b> button is on hold: whether it is added depends on how forums and owners end up sharing packs. For now, zip the same folder you publish from.</div></div>
<div class="box"><h2>4. Crowd: let others draw for a pack</h2>
<div class="dim">Other players draw pictures for your pack on their own PCs, with your pack's <b>preset</b> (workflow, LoRAs and prompts, in <code>preset.json</code> next to pack.json). They send them in from Guidepost's Picture Review. Everyone can vote <b>keep</b> or <b>discard</b> in the pack's public gallery, and you add the winners to the pack with one click. Nothing is shown to anyone until you let it through, unless you turn that off.</div>
<div class="row"><select id="cPack"><option value="">Pick a published pack…</option></select><button class="sub" id="cLoad">Open</button><span id="cLinks" class="dim"></span></div>
<div id="cBody" hidden>
<div class="row"><label><input type="checkbox" id="cOpen"> Take pictures from other people</label><label><input type="checkbox" id="cCheck"> I check each new picture before anyone sees it (suggested)</label></div>
<div class="row"><span>Pictures one name may send a day</span><input type="text" id="cPerDay" style="width:70px"><span>Most pictures waiting at once</span><input type="text" id="cMax" style="width:70px"><span>New names from one connection a day</span><input type="text" id="cNames" style="width:60px" title="Stops one person making many names. Raise it while you test your own kit."></div>
<div class="two"><div><b>What you want drawn</b> <span class="dim">one picture key a line (or the start of one; the character id can be left off), like <code>task-serving__outfit-modest</code></span><textarea id="cWanted" rows="5"></textarea></div>
<div><b>How to help</b> <span class="dim">shown on the gallery and in Guidepost: what you're after, style, what gets thrown out</span><textarea id="cHow" rows="5" placeholder="Boa Hancock, long straight black hair, snake earrings. Taproom scenes first. No extra fingers, no text."></textarea></div></div>
<div class="row"><button class="sub" id="cSave">Save</button></div>
<div id="cWantRows" class="dim"></div>
<div class="row"><span id="cPreset" class="dim"></span><label class="btn" style="background:var(--panel2);color:var(--text);border:1px solid var(--line);font-weight:400">Upload preset.json<input type="file" id="cPresetFile" accept=".json,application/json" hidden></label></div>
<h3 style="font-size:15px;margin:12px 0 4px">New, waiting for you <span id="cWaitN" class="dim"></span></h3>
<div class="row"><button class="sub" id="cShowAll">Let all of them through</button></div><div id="cWait" class="grid"></div>
<h3 style="font-size:15px;margin:12px 0 4px">In the gallery, best first</h3>
<div class="row"><span>Add each picture key's best one when it has at least</span><input type="text" id="cMin" value="3" style="width:50px"><span>more keeps than discards</span><button id="cWinners">Add the winners</button></div><div id="cOpenList" class="grid"></div>
<details><summary><b>Set aside</b> <span id="cAsideN" class="dim"></span></summary><div id="cAside" class="grid"></div></details>
<details><summary><b>Bad pictures</b> <span id="cBadN" class="dim"></span> <span class="dim">(the sender sees your note)</span></summary><div id="cBad" class="grid"></div></details>
<h3 style="font-size:15px;margin:12px 0 4px">People who sent pictures</h3><div id="cPeople" class="dim"></div>
</div><div id="cMsg" class="dim"></div></div>
<div class="dim" style="font-size:13px">Everything this kit does is in its public code. It never sends anything anywhere except your own Cloudflare account.</div>
</main>
<script>
const $=id=>document.getElementById(id);let files=null,packJson=null,packDir='',presetFile=null
// Direct links into the owner's own Cloudflare dashboard; ':account' lets Cloudflare pick the logged-in account.
const CF='https://dash.cloudflare.com/?to=/:account/',CFL={r2:CF+'r2/overview',settings:CF+'workers/services/view/'+location.hostname.split('.')[0]+'/production/settings'}
function cfLinks(){document.querySelectorAll('a[data-cf]').forEach(a=>{a.href=CFL[a.dataset.cf];a.rel='noopener'})}
addEventListener('DOMContentLoaded',cfLinks)
const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))
async function runCheck(){const r=await (await fetch('/api/check')).json();$('claimBox').hidden=!!r.ownerKeySet;$('quickBox').hidden=!!r.ownerKeySet;$('ver').textContent=r.version
 $('check').innerHTML=r.lines.map(l=>'<div class="line">'+(l.tip?'<small>'+esc(l.text)+(l.link?' <a target="_blank" rel="noopener" href="'+esc(l.link)+'">'+esc(l.linkText)+' ↗</a>':'')+'</small>':'<span class="'+(l.ok?'ok':'bad')+'">'+(l.ok?'✓ ':'✗ ')+esc(l.text)+'</span>')+(l.ok||l.tip?'':'<small>Fix: '+esc(l.fix)+(l.link?' <a target="_blank" rel="noopener" href="'+esc(l.link)+'">'+esc(l.linkText||'Open')+' ↗</a>':'')+'</small>')+'</div>').join('')+(r.setup?'<div class="line"><small>Deploy setup steps: '+r.setup.map(s=>(s.ok?'✓ ':'✗ ')+esc(s.name)).join(' · ')+'</small></div>':'')
 $('baseRow').hidden=!!r.publicBase}
async function loadPacks(){const r=await (await fetch('/api/packs')).json();const c=await (await fetch('/api/health')).json();const k=Object.entries(r.packs||{})
 $('packs').innerHTML=k.length?k.map(([id,p])=>'<div class="line"><b>'+esc(p.name)+'</b> · revision '+p.revision+' · '+p.pictures+' pictures<small>'+(c.packBase?'Players paste: <code>'+esc(c.packBase+'/packs/'+id+'/pack.json')+'</code>':'')+'</small></div>').join(''):'None yet.';if(typeof cFill==='function')cFill()}
$('saveBase').onclick=async()=>{const r=await fetch('/api/owner/public-base',{method:'POST',headers:{'Authorization':'Bearer '+$('pw').value,'Content-Type':'application/json'},body:JSON.stringify({publicBase:$('base').value})});const j=await r.json();$('msg').textContent=j.error||'Saved.';runCheck()}
$('dir').onchange=async e=>{files=[...e.target.files];const pj=files.find(f=>/(^|\\/)pack\\.json$/i.test(f.webkitRelativePath||f.name));if(!pj){$('picked').textContent='No pack.json in that folder.';return}
 presetFile=files.find(f=>/(^|\\/)preset\\.json$/i.test(f.webkitRelativePath||f.name))||null;packDir=(pj.webkitRelativePath||'').split('/').slice(-2,-1)[0]||'pack';packJson=JSON.parse((await pj.text()).replace(/^\\uFEFF/,''))
 const probs=packProblems(packJson,new Set(files.map(f=>f.name)))
 $('picked').innerHTML=esc((packJson.name||packDir)+': '+Object.keys(packJson.entries||{}).length+' pictures')+(presetFile?' · with preset.json':'')+(probs.length?'<div class="bad">✗ Fix before publishing:<br>'+probs.slice(0,8).map(esc).join('<br>')+(probs.length>8?'<br>…and '+(probs.length-8)+' more':'')+'</div>':' <span class="ok">✓ pack.json looks right for the game</span>');$('go').disabled=probs.length>0}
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
  r=await fetch('/api/owner/publish/'+j.uploadId+'/finish',{method:'POST',headers:{...auth,'Content-Type':'application/json'},body:JSON.stringify({packJson:{...packJson,entries},preset:presetFile?JSON.parse((await presetFile.text()).replace(/^\\uFEFF/,'')):undefined})});j=await r.json();if(!r.ok)throw new Error(j.error)
  $('bar').style.width='100%';$('msg').innerHTML='<span class="ok">✓ Revision '+j.revision+' is online ('+j.pictures+' pictures, '+j.newPictures+' new'+(j.crowdKept?', '+j.crowdKept+' added from the crowd kept':'')+').</span>'+(j.url?' Players paste this into Image packs › Online URL:<br><code>'+esc(j.url)+'</code>':'');loadPacks()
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
// ----- crowd (owner) -----
let cPack='',cData=null;const cUrls=new Map()
const cAuth=()=>({'Authorization':'Bearer '+$('pw').value})
async function cApi(path,body){if(body!==undefined)return cBusy(()=>cApi0(path,body));return cApi0(path)}
// owner actions can take a few seconds: say so, and stop a second press meanwhile (the kit finishes even if this page closes)
async function cBusy(f){const bs=[...$('cBody').querySelectorAll('button'),$('cLoad')];bs.forEach(b=>b.disabled=true);$('cMsg').innerHTML='<span class="dim">Working… (the kit finishes this even if you close the page)</span>';try{return await f()}finally{bs.forEach(b=>b.disabled=false)}}
async function cApi0(path,body){const r=await fetch('/api/owner/'+path,body===undefined?{headers:cAuth()}:{method:'POST',headers:{...cAuth(),'Content-Type':'application/json'},body:JSON.stringify(body)});const j=await r.json().catch(()=>({}));if(!r.ok)throw new Error(j.error||('The kit answered '+r.status));return j}
async function cPic(id,ext){if(cUrls.has(id))return cUrls.get(id);const r=await fetch('/api/owner/crowd/'+cPack+'/pic/'+id+'?ext='+ext,{headers:cAuth()});const u=r.ok?URL.createObjectURL(await r.blob()):'';cUrls.set(id,u);return u}
function cSay(t,bad){$('cMsg').innerHTML='<span class="'+(bad?'bad':'ok')+'">'+esc(t)+'</span>'}
async function cFill(){const r=await (await fetch('/api/packs')).json();const k=Object.entries(r.packs||{});$('cPack').innerHTML='<option value="">Pick a published pack…</option>'+k.map(([id,p])=>'<option value="'+esc(id)+'"'+(id===cPack?' selected':'')+'>'+esc(p.name)+'</option>').join('')}
const short=k=>String(k).split('__').slice(1).join(' · ')||k
const B=(c,id,label,main)=>'<button'+(main?'':' class="sub"')+' data-c="'+c+'" data-id="'+id+'">'+label+'</button>'
async function cCard(it,btns){const u=await cPic(it.id,it.ext);return '<figure class="card" data-id="'+it.id+'"><img src="'+esc(u)+'" alt=""><figcaption><b>'+esc(it.name)+'</b> <span class="dim">'+esc(short(it.key))+'</span>'
 +(it.state==='open'||it.state==='added'?'<br><span class="ok">'+it.up+' keep</span> · <span class="bad">'+it.down+' discard</span>':'')+(it.state==='added'?' · <span class="ok">in the pack</span>':'')
 +(it.sentNote?'<div class="dim">Sender: '+esc(it.sentNote)+'</div>':'')+(it.note?'<div>Your note: '+esc(it.note)+'</div>':'')
 +'<div class="row">'+btns+'</div><details><summary class="dim">Note and prompt</summary><div class="dim">Note (the sender sees it)</div><input type="text" data-f="note" value="'+esc(it.note||'')+'"><div class="dim">Prompt (kept in preset.json when it goes in the pack)</div><textarea data-f="prompt" rows="4">'+esc(it.prompt||'')+'</textarea><div class="row">'+B('edit',it.id,'Save note and prompt')+'</div></details></figcaption></figure>'}
async function cGrid(el,list,btns,none,n=120){el.innerHTML=list.length?(await Promise.all(list.slice(0,n).map(it=>cCard(it,btns(it))))).join('')+(list.length>n?'<button class="b" data-more>Show '+Math.min(120,list.length-n)+' more ('+(list.length-n)+' not shown)</button>':''):'<span class="dim">'+none+'</span>';const m=el.querySelector('[data-more]');if(m)m.onclick=()=>cGrid(el,list,btns,none,n+120)}
async function cLoad(){cPack=$('cPack').value;if(!cPack){$('cBody').hidden=true;return}
 try{cData=await cApi('crowd/'+cPack)}catch(e){$('cBody').hidden=true;return cSay(e.message,true)}
 const c=cData.config;$('cBody').hidden=false;$('cOpen').checked=c.open;$('cCheck').checked=c.check;$('cPerDay').value=c.perDay;$('cMax').value=c.inboxMax;$('cNames').value=c.newNames||5;$('cWanted').value=(c.wanted||[]).join('\\n');$('cHow').value=c.howTo||''
 $('cLinks').innerHTML='Gallery: <a target="_blank" rel="noopener" href="/crowd/'+esc(cPack)+'">'+esc(location.origin+'/crowd/'+cPack)+' ↗</a>'
 $('cWantRows').innerHTML=(cData.wanted||[]).length?'<b>Wanted:</b> '+cData.wanted.map(w=>esc(w.line)+' <span class="'+(w.inPack?'ok':'bad')+'">('+w.inPack+' in the pack, '+w.sent+' sent)</span>').join(' · '):''
 $('cPreset').innerHTML=cData.preset?'<span class="ok">✓ This pack has a preset (preset.json).</span>':'<span class="bad">No preset yet.</span> People draw better matches with one: make it in Guidepost (Picture Review › Crowd packs › Make a preset), then upload it here or put it in the pack folder and publish.'
 const by=s=>cData.items.filter(i=>i.state===s),wait=by('waiting'),open=cData.items.filter(i=>i.state==='open'||i.state==='added').sort((a,b)=>(b.up-b.down)-(a.up-a.down))
 $('cWaitN').textContent='('+wait.length+')';$('cAsideN').textContent='('+by('aside').length+')';$('cBadN').textContent='('+by('bad').length+')'
 const blk=it=>'<button class="sub" data-c="block" data-p="'+esc(it.by)+'">Block '+esc(it.name)+'</button>'
 await cGrid($('cWait'),wait,it=>B('show',it.id,'Let through',1)+B('aside',it.id,'Set aside')+B('bad',it.id,'Bad…')+B('reject',it.id,'Throw out')+blk(it),'Nothing new.')
 await cGrid($('cOpenList'),open,it=>it.state==='added'?'':B('add',it.id,'Add to pack',1)+B('variant',it.id,'Add as a variant')+B('aside',it.id,'Set aside')+B('bad',it.id,'Bad…')+B('reject',it.id,'Throw out'),'Nothing in the gallery yet.')
 await cGrid($('cAside'),by('aside'),it=>B('show',it.id,'Into the gallery')+B('add',it.id,'Add to pack')+B('variant',it.id,'Add as a variant')+B('reject',it.id,'Throw out'),'Nothing set aside.')
 await cGrid($('cBad'),by('bad'),it=>B('show',it.id,'Not bad after all')+B('reject',it.id,'Throw out'),'No bad pictures.')
 $('cPeople').innerHTML=cData.people.length?cData.people.map(p=>'<div class="line">'+esc(p.name)+' · '+p.sent+' sent'+(p.blocked?' · <span class="bad">blocked</span> <button class="sub" data-c="unblock" data-p="'+esc(p.id)+'">Unblock</button>':' <button class="sub" data-c="block" data-p="'+esc(p.id)+'">Block</button>')+'</div>').join(''):'Nobody yet.'}
$('cLoad').onclick=cLoad;$('cPack').onchange=cLoad
$('cSave').onclick=async()=>{try{await cApi('crowd/'+cPack+'/config',{open:$('cOpen').checked,check:$('cCheck').checked,perDay:+$('cPerDay').value,inboxMax:+$('cMax').value,newNames:+$('cNames').value,wanted:$('cWanted').value.split('\\n').map(x=>x.trim()).filter(Boolean),howTo:$('cHow').value});await cLoad();cSay('Saved.')}catch(e){cSay(e.message,true)}}
$('cPresetFile').onchange=async e=>{const f=e.target.files[0];if(!f)return;try{await cApi('preset/'+cPack,JSON.parse((await f.text()).replace(/^﻿/,'')));await cLoad();cSay('Preset saved next to pack.json.')}catch(er){cSay(er.message,true)}e.target.value=''}
$('cShowAll').onclick=async()=>{const ids=cData.items.filter(i=>i.state==='waiting').map(i=>i.id);if(!ids.length)return;try{await cApi('crowd/'+cPack+'/decide',{do:'show',ids});await cLoad();cSay(ids.length+' let through.')}catch(e){cSay(e.message,true)}}
$('cWinners').onclick=async()=>{const min=+$('cMin').value||1,best=new Map()
 for(const it of cData.items)if(it.state==='open'&&it.up-it.down>=min){const b=best.get(it.key);if(!b||it.up-it.down>b.up-b.down)best.set(it.key,it)}
 const ids=[...best.values()].map(i=>i.id);if(!ids.length)return cSay('No picture has that many more keeps yet.',true)
 if(!confirm('Add '+ids.length+' pictures to the pack as a new revision?'))return
 try{const j=await cApi('crowd/'+cPack+'/decide',{do:'add',ids});await cLoad();cSay('Revision '+j.revision+' is online: '+j.added+' added'+(j.replaced?', '+j.replaced+' replaced an older picture':'')+'.');loadPacks()}catch(e){cSay(e.message,true)}}
$('cBody').onclick=async e=>{const b=e.target.closest('button[data-c]');if(!b)return;const a=b.dataset.c,card=b.closest('figure')
 if(a==='block'&&!confirm('Block this name? Their pictures that are not in the pack yet are thrown out.'))return
 let body=b.dataset.p?{do:a,person:b.dataset.p}:{do:a,ids:[b.dataset.id]}
 if(a==='bad'){const n=prompt('Why is it bad? The sender sees this note (you can leave it empty).',card&&card.querySelector('[data-f=note]').value||'');if(n===null)return;body.note=n}
 if(a==='edit'){body.note=card.querySelector('[data-f=note]').value;body.prompt=card.querySelector('[data-f=prompt]').value}
 try{const j=await cApi('crowd/'+cPack+'/decide',body)
  await cLoad();cSay(a==='add'||a==='variant'?(j.added?'Revision '+j.revision+' is online with that picture'+(a==='variant'?' as a new variant.':'.'):'That picture was already in the pack.'):a==='edit'?'Note and prompt saved.':'Done.');if(j.added)loadPacks()}catch(er){cSay(er.message,true)}}
cFill()
runCheck();loadPacks()
</script>`

// The pack's public gallery: anyone can look and vote keep or discard. Pictures appear here only after the owner
// lets them through (unless the owner turned checking off). Votes: one per connection per picture.
const CROWD_PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Crowd gallery</title>
<style>[hidden]{display:none!important}
:root{--bg:#17151a;--panel:#211e25;--panel2:#2a2630;--line:#3a3541;--text:#ebe7ef;--dim:#a39cab;--accent:#e0a458;--ok:#7fd1a8;--bad:#e06b6b}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,"Segoe UI",sans-serif}a{color:var(--accent)}
main{max-width:1100px;margin:0 auto;padding:18px 20px}h1{font-size:22px;margin:0}h1 span{color:var(--accent)}.dim{color:var(--dim)}.ok{color:var(--ok)}.bad{color:var(--bad)}
.box{border:1px solid var(--line);border-radius:12px;background:var(--panel);padding:12px 15px;margin:12px 0}.box h2{font-size:16px;margin:0 0 6px}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:8px 0}
button,select{background:var(--panel2);color:var(--text);border:1px solid var(--line);border-radius:8px;padding:6px 12px;font:inherit;cursor:pointer}
button.keep.on{background:#2f5a45;border-color:var(--ok)}button.discard.on{background:#5a2f2f;border-color:var(--bad)}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}.card{margin:0;background:var(--panel);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.card img{width:100%;aspect-ratio:2/3;object-fit:cover;display:block;background:#111;cursor:zoom-in}.card figcaption{padding:7px 9px;font-size:13px}.card .row{margin:6px 0 0}
code{word-break:break-all;background:var(--panel2);padding:1px 5px;border-radius:5px}
span.new{background:var(--accent);color:#17151a;border-radius:6px;padding:0 6px;font-size:11px;font-weight:700}
#big{position:fixed;inset:0;background:#000d;display:flex;align-items:center;justify-content:center;cursor:zoom-out}#big img{max-width:96vw;max-height:96vh}
</style>
<main>
<h1><span id="name">…</span> <span class="dim" style="color:var(--dim)">crowd gallery</span></h1>
<div class="dim" id="state"></div>
<div class="box"><h2>Help draw this pack</h2>
<div class="dim">Pictures are drawn on your own PC, with the pack's preset, and sent in from Guidepost. In the game: <b>Mods › Picture Review › Crowd packs</b>, paste this page's link, press <b>Load the preset</b>, draw pictures of her, then press <b>Send to pack</b> under the ones you like. The owner adds the best ones to the pack, with your name in its credits.</div>
<div id="how" class="row" style="white-space:pre-wrap"></div><div id="want" class="dim"></div><div class="row">Link for Guidepost: <code id="glink"></code></div><div class="dim">Drawing and sending need a PC (the pictures are drawn there). Looking and voting work anywhere, phones too.</div><div class="row dim">To play the pack: Image packs › Online URL › <code id="link"></code></div><div class="row" id="presetRow"></div></div>
<div class="row"><b>Vote:</b><span class="dim">keep the ones that look right for the pack, discard the rest. One vote per picture; press again to take it back.</span><span style="flex:1"></span>
<select id="sort"><option value="new">Newest first</option><option value="best">Most keeps first</option><option value="few">Fewest votes first</option></select>
<select id="show"><option value="open">Up for votes</option><option value="new">New since my last visit</option><option value="added">Already in the pack</option><option value="all">All</option></select></div>
<div id="grid" class="grid"></div><div id="msg" class="dim"></div>
<div class="dim" style="font-size:13px;margin-top:16px">Hosted on the pack owner's own Cloudflare account with the Wayward crowd pack kit (by ExTendZone).</div>
</main><div id="big" hidden><img alt=""></div>
<script>
const $=id=>document.getElementById(id),pack=location.pathname.split('/')[2],esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))
let D=null,mine={},seen='';try{seen=localStorage.getItem('crowd-seen-'+pack)||'';localStorage.setItem('crowd-seen-'+pack,new Date().toISOString())}catch(e){}
try{mine=JSON.parse(localStorage.getItem('crowd-votes-'+pack)||'{}')}catch(e){}
const short=k=>String(k).split('__').slice(1).filter(x=>!/^v-[0-9]+$/.test(x)).join(' · ')
async function load(){const r=await fetch('/api/crowd/'+pack);D=await r.json();if(!r.ok){$('name').textContent='No such pack';$('msg').textContent=D.error||'';return}
 document.title=D.name+' crowd gallery';$('name').textContent=D.name;$('link').textContent=D.packUrl;$('glink').textContent=D.gallery
 $('state').innerHTML=D.open?'<span class="ok">Taking pictures</span> (up to '+D.perDay+' a day from one name'+(D.check?'; the owner checks each one before it shows here':'')+').'+(D.waiting?' '+D.waiting+' waiting for the owner.':''):'Not taking new pictures right now. You can still vote.'
 $('how').textContent=D.howTo?'From the pack owner: '+D.howTo:''
 $('want').innerHTML=(D.wanted||[]).length?'<b>Wanted:</b> '+D.wanted.map(w=>esc(w.line)+(w.inPack?' <span class="ok">(has '+w.inPack+')</span>':' <span class="bad">(none yet)</span>')).join(' · '):''
 $('presetRow').innerHTML=D.preset?'Preset (workflow, LoRAs, prompts): <a href="'+esc(D.preset)+'" target="_blank" rel="noopener">preset.json</a>':'<span class="dim">This pack has no preset yet.</span>'
 draw()}
const isNew=i=>!!seen&&String(i.shownAt||i.at)>seen
function draw(){const s=$('sort').value,w=$('show').value
 let L=D.items.filter(i=>w==='all'||i.state===w||(w==='new'&&i.state==='open'&&isNew(i)))
 L.sort(s==='best'?(a,b)=>(b.up-b.down)-(a.up-a.down):s==='few'?(a,b)=>(a.up+a.down)-(b.up+b.down):(a,b)=>String(b.shownAt||b.at).localeCompare(String(a.shownAt||a.at)))
 $('grid').innerHTML=L.map(i=>'<figure class="card"><img loading="lazy" src="/crowd/'+pack+'/pic/'+i.id+'" alt="" title="'+esc(i.prompt||'')+'"><figcaption>'+(isNew(i)?'<span class="new">New</span> ':'')+'<b>'+esc(i.name)+'</b><br><span class="dim">'+esc(short(i.key))+'</span>'
  +(i.state==='added'?'<div class="ok">✓ In the pack</div>':'<div class="row"><button class="keep'+(mine[i.id]==='keep'?' on':'')+'" data-v="keep" data-id="'+i.id+'">👍 Keep '+i.up+'</button><button class="discard'+(mine[i.id]==='discard'?' on':'')+'" data-v="discard" data-id="'+i.id+'">👎 '+i.down+'</button></div>')+'</figcaption></figure>').join('')
 $('msg').textContent=L.length?'':'Nothing here yet.'}
$('grid').onclick=async e=>{const im=e.target.closest('img');if(im){$('big').firstChild.src=im.src;$('big').hidden=false;return}
 const b=e.target.closest('button[data-v]');if(!b)return;const id=b.dataset.id,v=mine[id]===b.dataset.v?'none':b.dataset.v
 const r=await fetch('/api/crowd/'+pack+'/vote',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id,vote:v})});const j=await r.json()
 if(!r.ok){$('msg').textContent=j.error||'Could not vote.';return}
 if(j.yours==='none')delete mine[id];else mine[id]=j.yours;try{localStorage.setItem('crowd-votes-'+pack,JSON.stringify(mine))}catch(e){}
 const it=D.items.find(x=>x.id===id);it.up=j.up;it.down=j.down;draw()}
$('big').onclick=()=>{$('big').hidden=true};$('sort').onchange=draw;$('show').onchange=draw
load()
</script>`
