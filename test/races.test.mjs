// 0.5.2 review fixes, with a stand-in R2 bucket in memory (no Cloudflare, no wrangler): a picture gone from the bucket is
// sent again; a publish doesn't drop a crowd picture added meanwhile; two sends can't pass the inbox limit together; a
// send that didn't go in gives back the day's counts; the same picture sent twice at once counts once; two votes at once
// both count; blocking takes set-aside and bad pictures too; a thrown-out record is kept small; the owner page shows
// more than 120; two owner key changes at once can't leave a key that doesn't work. Boa Hancock's pack.
// Run with: node test/races.test.mjs
import assert from 'node:assert/strict'
const { default: kit } = await import(new URL('../src/index.js', import.meta.url))
const src = (await import('node:fs')).readFileSync(new URL('../src/index.js', import.meta.url), 'utf8')

// ---- a stand-in R2 bucket: etags, onlyIf, list with cursor; every read waits a turn, as the real one does ----
const tick = () => new Promise(r => setImmediate(r))
function bucket() {
  const m = new Map()
  let n = 0
  const B = {
    m, hooks: { get: null, put: null },
    async get(k) {
      await tick()
      if (B.hooks.get) await B.hooks.get(k)
      const o = m.get(k)
      if (!o) return null
      const body = o.body
      return { etag: o.etag, text: async () => Buffer.from(body).toString(), arrayBuffer: async () => body.buffer.slice(body.byteOffset, body.byteOffset + body.length), body, writeHttpMetadata() {} }
    },
    async head(k) { await tick(); const o = m.get(k); return o ? { etag: o.etag, size: o.body.length } : null },
    async put(k, v, opt = {}) {
      if (B.hooks.put) await B.hooks.put(k)
      await tick()
      const cur = m.get(k), c = opt.onlyIf
      if (c && c.etagMatches && (!cur || cur.etag !== c.etagMatches)) return null
      if (c && c.etagDoesNotMatch === '*' && cur) return null
      const body = typeof v === 'string' ? Buffer.from(v) : Buffer.from(v instanceof ArrayBuffer ? new Uint8Array(v) : v)
      m.set(k, { body, etag: 'e' + ++n })
      return { key: k, etag: 'e' + n }
    },
    async delete(k) { for (const x of [].concat(k)) m.delete(x) },
    async list({ prefix = '', delimiter, cursor, limit = 1000 } = {}) {
      await tick()
      const keys = [...m.keys()].filter(k => k.startsWith(prefix)).sort()
      if (delimiter) {
        const pre = [...new Set(keys.map(k => k.slice(prefix.length)).filter(r => r.includes(delimiter)).map(r => prefix + r.slice(0, r.indexOf(delimiter) + 1)))]
        return { objects: [], delimitedPrefixes: pre, truncated: false }
      }
      const start = cursor ? Number(cursor) : 0, page = keys.slice(start, start + limit)
      return { objects: page.map(key => ({ key })), truncated: start + limit < keys.length, cursor: String(start + limit) }
    },
  }
  return B
}
const KEY = 'boa-owner-key-123456'
const newEnv = () => ({ PICS: bucket(), OWNER_KEY: KEY })
const call = async (env, method, path, body, headers = {}) => {
  const init = { method, headers: { ...headers } }
  if (body instanceof FormData) init.body = body
  else if (body !== undefined) { init.body = typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body); if (!(body instanceof Uint8Array)) init.headers['Content-Type'] = 'application/json' }
  const r = await kit.fetch(new Request('https://kit.example' + path, init), env, { waitUntil() {} })
  let data = null
  try { data = await r.clone().json() } catch {}
  return { status: r.status, data }
}
const owner = (env, method, path, body) => call(env, method, '/api/owner/' + path, body, { Authorization: 'Bearer ' + KEY })
const webp = n => { const b = Buffer.alloc(64, 0); b.write('RIFF', 0); b.writeUInt32LE(56, 4); b.write('WEBP', 8); b.write('VP8 ', 12); b.writeUInt32LE(n, 40); return b }
const sha = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('')
const PACK = 'boa-hancock', WIFE = 'boa_hancock'
async function publish(env, pics) {
  const files = await Promise.all(pics.map(async ([name, buf]) => ({ name, sha256: await sha(buf), bytes: buf.length })))
  const s = await owner(env, 'POST', 'publish/start', { pack: PACK, files })
  assert.equal(s.status, 200, JSON.stringify(s.data))
  for (const name of s.data.need) await call(env, 'PUT', '/api/owner/publish/' + s.data.uploadId + '/file/' + name, new Uint8Array(pics.find(p => p[0] === name)[1]), { Authorization: 'Bearer ' + KEY })
  const entries = Object.fromEntries(pics.map(([name], i) => [WIFE + '__task-idle__v-' + i, name]))
  const f = await owner(env, 'POST', 'publish/' + s.data.uploadId + '/finish', { packJson: { packFormat: 1, name: 'Boa Hancock', folder: PACK, wife: { id: WIFE, name: 'Boa Hancock' }, entries } })
  return { start: s.data, finish: f }
}
async function crowdSetup(env, cfg) {
  await publish(env, [['a.webp', webp(1)]])
  const c = Object.assign({ open: true, check: true, perDay: 20, inboxMax: 300, newNames: 50 }, cfg)
  assert.equal((await owner(env, 'POST', 'crowd/' + PACK + '/config', c)).status, 200)
  // limits below what the page allows (an inbox of 1) go straight into the settings file
  const f = [...env.PICS.m.keys()].find(k => k.endsWith('/' + PACK + '/config.json'))
  await env.PICS.put(f, JSON.stringify(c))
}
const join = async (env, name, ip) => (await call(env, 'POST', '/api/crowd/' + PACK + '/join', { name }, { 'CF-Connecting-IP': ip })).data.contributor
const send = (env, who, buf, ip, key = WIFE + '__task-idle__v-9') => { const f = new FormData(); f.set('picture', new Blob([buf], { type: 'image/webp' }), 'p.webp'); f.set('key', key); f.set('prompt', 'Boa Hancock, '.repeat(50)); return call(env, 'POST', '/api/crowd/' + PACK + '/send', f, { Authorization: 'Crowd ' + who, 'CF-Connecting-IP': ip }) }
const crowdDir = env => [...env.PICS.m.keys()].find(k => /^crowd-[0-9a-f]{32}\//.test(k)).slice(0, 39)
const index = env => JSON.parse(env.PICS.m.get(crowdDir(env) + PACK + '/index.json').body.toString())
const dayFile = env => { const o = env.PICS.m.get(crowdDir(env) + PACK + '/day/' + new Date().toISOString().slice(0, 10) + '.json'); return o ? JSON.parse(o.body.toString()) : {} }

let failed = 0
async function t(name, fn) {
  try { await fn(); console.log('PASS ' + name) } catch (e) { console.log('FAIL ' + name + '\n  ' + String(e && e.stack || e).split('\n').slice(0, 4).join('\n  ')); failed++ }
}

await t('1. a picture gone from the bucket is asked for again, and the pack points at a picture that is there', async () => {
  const env = newEnv()
  await publish(env, [['a.webp', webp(1)], ['b.webp', webp(2)]])
  const stored = [...env.PICS.m.keys()].find(k => /^packs\/boa-hancock\/a-[0-9a-f]{10}\.webp$/.test(k))
  env.PICS.m.delete(stored)
  const again = await publish(env, [['a.webp', webp(1)], ['b.webp', webp(2)]])
  assert.deepEqual(again.start.need, ['a.webp'])
  assert.equal(again.finish.status, 200, JSON.stringify(again.finish.data))
  assert.ok(env.PICS.m.has(stored), 'sent again')
})

await t('2. a crowd picture added while a publish runs stays in pack.json', async () => {
  const env = newEnv()
  await publish(env, [['a.webp', webp(1)]])
  // right after the publish reads pack.json, a crowd picture is added to it (another tab)
  let armed = false
  env.PICS.hooks.put = async k => {
    if (armed && k === 'packs/boa-hancock/pack.json') {
      armed = false
      const pj = JSON.parse(env.PICS.m.get(k).body.toString())
      pj.entries[WIFE + '__task-bath__v-0'] = 'crowd-0123456789abcdef.webp'
      env.PICS.m.set(k, { body: Buffer.from(JSON.stringify(pj)), etag: 'crowd-added' })
    }
  }
  armed = true
  const again = await publish(env, [['a.webp', webp(1)]])
  assert.equal(again.finish.status, 200)
  const pj = JSON.parse(env.PICS.m.get('packs/boa-hancock/pack.json').body.toString())
  assert.equal(pj.entries[WIFE + '__task-bath__v-0'], 'crowd-0123456789abcdef.webp', 'the crowd picture is still there')
})

await t('3. two sends at once cannot both take the last place in the inbox', async () => {
  const env = newEnv()
  await crowdSetup(env, { inboxMax: 1 })
  const a = await join(env, 'Boa fan A', '10.0.0.1'), b = await join(env, 'Boa fan B', '10.0.0.2')
  const rs = await Promise.all([send(env, a, webp(11), '10.0.0.1'), send(env, b, webp(12), '10.0.0.2')])
  assert.deepEqual(rs.map(r => r.status).sort(), [200, 429], JSON.stringify(rs))
  assert.equal(Object.values(index(env).items).filter(i => i.state === 'waiting').length, 1)
  const day = dayFile(env)
  assert.equal(Object.values(day.send || {}).reduce((x, y) => x + y, 0), 1, 'the one that did not go in got its count back: ' + JSON.stringify(day))
})

await t('4. a send that fails on storage gives the day count back', async () => {
  const env = newEnv()
  await crowdSetup(env, { perDay: 1 })
  const a = await join(env, 'Boa fan', '10.0.0.3')
  env.PICS.hooks.put = async k => { if (/\/pic\//.test(k)) throw new Error('R2 is down') }
  // the kit answers 500, or (a send isn't awaited inside the kit's try) Cloudflare does
  const failedSend = await send(env, a, webp(21), '10.0.0.3').catch(() => ({ status: 500 }))
  assert.equal(failedSend.status, 500)
  env.PICS.hooks.put = null
  const r = await send(env, a, webp(21), '10.0.0.3')
  assert.equal(r.status, 200, 'the day\'s one picture is still free: ' + JSON.stringify(r.data))
})

await t('5. the same picture sent twice at once counts as one sent', async () => {
  const env = newEnv()
  await crowdSetup(env, {})
  const a = await join(env, 'Boa fan', '10.0.0.4')
  await Promise.all([send(env, a, webp(31), '10.0.0.4'), send(env, a, webp(31), '10.0.0.4')])
  const people = JSON.parse(env.PICS.m.get(crowdDir(env) + PACK + '/people.json').body.toString())
  assert.equal(Object.values(people)[0].sent, 1)
})

await t('6. two votes at once both count', async () => {
  const env = newEnv()
  await crowdSetup(env, { check: false })
  const a = await join(env, 'Boa fan', '10.0.0.5')
  const id = (await send(env, a, webp(41), '10.0.0.5')).data.id
  // the first voter's write of the totals is held until the second voter is done
  let armed = false, release, held
  const gate = new Promise(r => (release = r)), reached = new Promise(r => (held = r))
  env.PICS.hooks.put = async k => { if (k.endsWith('/votes/' + id + '.json') && !armed) armed = 'next' }
  env.PICS.hooks.get = async k => { if (armed === 'next' && k.endsWith('/index.json')) { armed = 'done'; held(); await gate } }
  const first = call(env, 'POST', '/api/crowd/' + PACK + '/vote', { id, vote: 'keep' }, { 'CF-Connecting-IP': '10.1.0.1' })
  await reached
  env.PICS.hooks.put = env.PICS.hooks.get = null
  await call(env, 'POST', '/api/crowd/' + PACK + '/vote', { id, vote: 'keep' }, { 'CF-Connecting-IP': '10.1.0.2' })
  release()
  await first
  assert.equal(index(env).items[id].up, 2)
})

await t('7. blocking someone takes their set-aside and bad pictures too', async () => {
  const env = newEnv()
  await crowdSetup(env, {})
  const a = await join(env, 'Boa fan', '10.0.0.6')
  const ids = []
  for (const n of [51, 52]) ids.push((await send(env, a, webp(n), '10.0.0.6')).data.id)
  await owner(env, 'POST', 'crowd/' + PACK + '/decide', { ids: [ids[0]], do: 'aside' })
  await owner(env, 'POST', 'crowd/' + PACK + '/decide', { ids: [ids[1]], do: 'bad' })
  await owner(env, 'POST', 'crowd/' + PACK + '/decide', { do: 'block', person: a.slice(0, 16) })
  assert.deepEqual(ids.map(id => index(env).items[id].state), ['out', 'out'])
  assert.ok(!ids.some(id => [...env.PICS.m.keys()].some(k => k.includes('/pic/' + id))), 'their files are gone')
})

await t('9. a thrown-out picture keeps a small record (no prompt), and still stops the same picture coming back', async () => {
  const env = newEnv()
  await crowdSetup(env, {})
  const a = await join(env, 'Boa fan', '10.0.0.7')
  const id = (await send(env, a, webp(61), '10.0.0.7')).data.id
  await owner(env, 'POST', 'crowd/' + PACK + '/decide', { ids: [id], do: 'reject' })
  const it = index(env).items[id]
  assert.equal(it.state, 'out')
  assert.ok(!('prompt' in it), 'no prompt kept')
  const again = await send(env, a, webp(61), '10.0.0.7')
  assert.ok(again.data.already && again.data.state === 'out', JSON.stringify(again.data))
})

await t('8. the owner page can show past the first 120 pictures', async () => {
  assert.ok(/data-more/.test(src) && /cGrid\(el,list,btns,none,n\+120\)/.test(src))
})

await t('10. two owner key changes at once: the key shown always works', async () => {
  const env = { PICS: bucket() }
  const k0 = 'boa-first-key-123456'
  await env.PICS.put('kit-owner.json', JSON.stringify({ sha256: await sha(Buffer.from(k0)) }))
  const ch = () => call(env, 'POST', '/api/owner/new-key', {}, { Authorization: 'Bearer ' + k0 })
  const rs = await Promise.all([ch(), ch()])
  const ok = rs.filter(r => r.status === 200)
  assert.ok(ok.length >= 1, JSON.stringify(rs))
  for (const r of ok) {
    const w = await call(env, 'GET', '/api/owner/crowd/' + PACK, undefined, { Authorization: 'Bearer ' + r.data.key })
    assert.notEqual(w.status, 401, 'the key it showed works')
  }
})

if (failed) { console.log(failed + ' failed'); process.exit(1) }
console.log('all passed')
