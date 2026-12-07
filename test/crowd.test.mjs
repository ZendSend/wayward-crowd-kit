// Crowd end-to-end test against a running kit, after test/kit.test.mjs has published the pack:
// KIT=http://localhost:8799 KEY=... PACK=/path/to/pack-folder node test/crowd.test.mjs
// On a live kit add LIVE=1: Cloudflare sets the connection itself (it refuses a made-up CF-Connecting-IP), so the
// checks that need several connections (one vote per connection) are skipped there.
// Uses the pack's own pictures as "crowd" pictures (made unique by a changed byte at the end).
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
const KIT = process.env.KIT || 'http://localhost:8799', KEY = process.env.KEY || 'test-owner-pass-123', DIR = process.env.PACK
if (!DIR) { console.log('Set PACK to a pack folder (pack.json and .webp files).'); process.exit(2) }
let failed = 0
const LIVE = process.env.LIVE === '1'
const ipH = ip => (LIVE ? {} : { 'CF-Connecting-IP': ip })
const t = (name, ok, extra = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); if (!ok) failed++ }
const pj = JSON.parse(readFileSync(join(DIR, 'pack.json'), 'utf8'))
const pack = pj.folder, who = pj.wife.id
const pics = readdirSync(DIR).filter(f => /\.webp$/.test(f)).map(f => readFileSync(join(DIR, f)))
const unique = (buf, n) => { const b = Buffer.concat([buf, Buffer.from([n & 255, (n >> 8) & 255])]); return b } // RIFF readers ignore the tail
const owner = (path, body) => fetch(KIT + '/api/owner/' + path, body === undefined ? { headers: { Authorization: 'Bearer ' + KEY } } : { method: 'POST', headers: { Authorization: 'Bearer ' + KEY, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
const send = (contrib, buf, key, prompt, ip = '10.3.' + (run % 250) + '.' + (run % 7)) => { const f = new FormData(); f.set('picture', new Blob([buf], { type: 'image/webp' }), 'p.webp'); f.set('key', key); if (prompt) f.set('prompt', prompt); return fetch(KIT + '/api/crowd/' + pack + '/send', { method: 'POST', headers: { Authorization: 'Crowd ' + contrib, ...ipH(ip) }, body: f }) }
const vote = (id, v, ip) => fetch(KIT + '/api/crowd/' + pack + '/vote', { method: 'POST', headers: { 'Content-Type': 'application/json', ...ipH(ip) }, body: JSON.stringify({ id, vote: v }) })
const run = Date.now() % 60000

let r = await fetch(KIT + '/api/crowd/' + pack); let j = await r.json()
t('gallery info answers', r.ok && j.pack === pack, 'open ' + j.open)
r = await owner('crowd/' + pack + '/config', { open: false }); t('owner closes the pack', r.ok)
r = await fetch(KIT + '/api/crowd/' + pack + '/join', { method: 'POST', body: JSON.stringify({ name: 'Boa fan' }) })
t('joining a closed pack is refused', r.status === 403)
r = await fetch(KIT + '/api/owner/crowd/' + pack + '/config', { method: 'POST', headers: { Authorization: 'Bearer wrong' }, body: '{}' })
t('crowd settings need the owner key', r.status === 401)
r = await owner('crowd/' + pack + '/config', { open: true, check: true, perDay: 3, inboxMax: 300 }); j = await r.json()
t('owner opens the pack, 3 a day', r.ok && j.config.open && j.config.perDay === 3)
r = await owner('crowd/' + pack + '/config', { newNames: 50 }); j = await r.json(); t('owner sets new names a day', r.ok && j.config.newNames === 50)
r = await fetch(KIT + '/api/crowd/' + pack + '/join', { method: 'POST', headers: ipH('10.0.0.' + (run % 200)), body: JSON.stringify({ name: 'Boa fan ' + run }) }); j = await r.json()
t('a contributor joins', r.ok && /^[0-9a-f]{16}\.[0-9a-f]{48}$/.test(j.contributor))
const me = j.contributor
r = await send(me.slice(0, -1) + (me.endsWith('0') ? '1' : '0'), pics[0], who + '__task-idle__v-0'); t('a wrong contributor secret is refused', r.status === 401)
r = await send(me, Buffer.from('not a picture at all, just words'), who + '__task-idle__v-0'); t('a file that is not a picture is refused', r.status === 400)
r = await send(me, unique(pics[0], run), 'someone_else__task-idle__v-0'); t('a key of another character is refused', r.status === 400)
r = await send(me, Buffer.alloc(2000001, 1), who + '__task-idle__v-0'); t('a picture over 1.9 MB is refused', r.status === 413)
const keyA = who + '__task-idle__outfit-modest__room-taproom__v-' + run
r = await send(me, unique(pics[0], run), keyA, 'boa hancock, long black hair, serving drinks'); j = await r.json()
t('a picture goes into the inbox, waiting for the owner', r.ok && j.state === 'waiting', j.error || j.id)
const idA = j.id
r = await send(me, unique(pics[0], run), keyA); j = await r.json(); t('the same picture twice is kept once', r.ok && j.already)
r = await fetch(KIT + '/crowd/' + pack + '/pic/' + idA); t('a waiting picture is not public', r.status === 404)
r = await fetch(KIT + '/api/crowd/' + pack); j = await r.json(); t('the gallery does not list waiting pictures', !j.items.some(i => i.id === idA) && j.waiting >= 1)
r = await vote(idA, 'keep', '10.1.0.1'); t('a waiting picture cannot be voted on', r.status === 404)
r = await send(me, unique(pics[1], run), who + '__task-serving__outfit-modest__room-taproom__v-' + run); j = await r.json(); const idB = j.id
r = await send(me, unique(pics[2], run), who + '__task-greeting__v-' + run); j = await r.json(); t('third picture of the day is taken', r.ok, j.error || '')
const idC = j.id
r = await send(me, unique(pics[3], run), who + '__task-taking_order__v-' + run); t('the fourth is over the daily limit', r.status === 429)
r = await send(me, unique(pics[0], run), keyA); j = await r.json(); t('at the daily limit, re-sending one already sent says already', r.ok && j.already, j.error || '')

r = await owner('crowd/' + pack); j = await r.json()
t('owner sees the inbox', r.ok && j.items.filter(i => i.state === 'waiting').length >= 3)
r = await owner('crowd/' + pack + '/pic/' + idA); t('owner can see a waiting picture', r.ok && (await r.arrayBuffer()).byteLength > 100)
r = await owner('crowd/' + pack + '/decide', { do: 'show', ids: [idA, idB] }); t('owner lets two through', r.ok)
r = await fetch(KIT + '/api/crowd/' + pack); j = await r.json(); t('a let-through picture counts as new from when it was let through', (j.items.find(i => i.id === idA) || {}).shownAt > (j.items.find(i => i.id === idA) || {}).at)
r = await owner('crowd/' + pack + '/decide', { do: 'bad', ids: [idC], note: 'Extra fingers' }); t('owner marks one bad with a note', r.ok)
r = await fetch(KIT + '/api/crowd/' + pack + '/mine', { headers: { Authorization: 'Crowd ' + me } }); j = await r.json(); t('the sender sees why it was bad', (j.items || []).some(i => i.id === idC && i.state === 'bad' && i.note === 'Extra fingers'))
r = await owner('crowd/' + pack + '/decide', { do: 'reject', ids: [idC] }); t('owner throws one out', r.ok)
r = await fetch(KIT + '/crowd/' + pack + '/pic/' + idA); t('a let-through picture is public', r.ok && r.headers.get('Content-Type') === 'image/webp')
r = await fetch(KIT + '/api/crowd/' + pack); j = await r.json(); t('the gallery lists them', j.items.some(i => i.id === idA) && !j.items.some(i => i.id === idC))

for (const ip of ['10.2.0.1', '10.2.0.2', '10.2.0.3']) await vote(idA, 'keep', ip)
r = await vote(idA, 'keep', '10.2.0.1'); j = await r.json(); t('voting twice from one connection counts once', j.up === (LIVE ? 1 : 3), 'up ' + j.up)
if (!LIVE) { r = await vote(idA, 'discard', '10.2.0.4'); j = await r.json(); t('a discard counts', j.down === 1 && j.up === 3) }
else { r = await vote(idA, 'discard', 'x'); j = await r.json(); t('a vote can be changed (one connection)', j.down === 1 && j.up === 0) }
r = await vote(idA, 'none', '10.2.0.4'); j = await r.json(); t('a vote can be taken back', j.down === 0)
r = await fetch(KIT + '/crowd/' + pack + '/'); t('the gallery page loads, dark', r.ok && /--bg:#17151a/.test(await r.text()))

r = await owner('crowd/' + pack + '/decide', { do: 'add', ids: [idA] }); j = await r.json()
t('owner adds the winner, new revision', r.ok && j.added === 1 && j.revision >= 1, 'revision ' + j.revision)
const revAdded = j.revision
r = await owner('crowd/' + pack + '/decide', { do: 'add', ids: [idA] }); j = await r.json()
t('adding it again changes nothing', r.ok && j.added === 0 && j.revision === revAdded, 'revision ' + j.revision)
r = await fetch(KIT + '/packs/' + pack + '/pack.json'); const pack2 = await r.json()
t('pack.json points the key at the new picture', /^crowd-[0-9a-f]{16}\.webp$/.test(pack2.entries[keyA] || ''), pack2.entries[keyA])
t('the contributor is in the credits', (pack2.credits || []).some(c => c.name === 'Boa fan ' + run && c.pictures.includes(keyA)))
t('pack.json names its preset', pack2.preset === 'preset.json')
r = await fetch(KIT + '/packs/' + pack + '/' + pack2.entries[keyA]); t('the added picture is served to players', r.ok)
r = await fetch(KIT + '/packs/' + pack + '/preset.json'); j = await r.json()
t('the picture\'s prompt is kept in preset.json', j.keyPrompts && /boa hancock/.test(j.keyPrompts[keyA] || ''))

r = await owner('preset/' + pack, { presetFormat: 2 }); t('a wrong preset is refused', r.status === 400)
r = await owner('preset/' + pack, { presetFormat: 1, name: 'Boa Hancock', models: [{ file: 'boa.safetensors', folder: 'loras', url: 'http://not-https' }] }); t('a model link that is not https is refused', r.status === 400)
r = await owner('preset/' + pack, { presetFormat: 1, name: 'Boa Hancock', character: { id: who, name: 'Boa Hancock' }, models: [{ file: 'boa_hancock.safetensors', folder: 'loras', page: 'https://example.org/boa' }], keyPrompts: {} }); t('owner uploads a preset', r.ok)

// sorting: set aside, bad with a note, a new variant, note and prompt edits, the sender's own view, what's wanted
r = await owner('crowd/' + pack + '/config', { wanted: ['task-serving__outfit-modest', 'task-bathing'], howTo: 'Boa Hancock, long straight black hair.' }); j = await r.json()
t('owner sets what is wanted and how to help', r.ok && j.config.wanted.length === 2 && /Boa/.test(j.config.howTo))
r = await fetch(KIT + '/api/crowd/' + pack); j = await r.json()
t('the gallery shows what is wanted', j.wanted.length === 2 && j.wanted[1].inPack === 0 && /Boa/.test(j.howTo), JSON.stringify(j.wanted[0]))
r = await owner('crowd/' + pack + '/decide', { do: 'aside', ids: [idB] }); t('owner sets one aside', r.ok)
r = await fetch(KIT + '/crowd/' + pack + '/pic/' + idB); t('a set-aside picture is not public', r.status === 404)
r = await owner('crowd/' + pack + '/decide', { do: 'edit', ids: [idB], note: 'Nice, maybe later', prompt: 'boa hancock, serving, edited by the owner' }); t('owner edits note and prompt', r.ok)
r = await fetch(KIT + '/api/crowd/' + pack + '/mine', { headers: { Authorization: 'Crowd ' + me } }); j = await r.json()
const mineB = (j.items || []).find(i => i.id === idB)
t('the sender sees state and the owner note', mineB && mineB.state === 'aside' && mineB.note === 'Nice, maybe later')
r = await fetch(KIT + '/api/crowd/' + pack + '/mine'); t('mine needs the sender key', r.status === 401)
r = await owner('crowd/' + pack + '/decide', { do: 'variant', ids: [idB] }); j = await r.json()
t('owner adds it as a new variant', r.ok && j.added === 1)
r = await fetch(KIT + '/packs/' + pack + '/pack.json'); let pv = await r.json()
const vKeys = Object.keys(pv.entries).filter(k => k.startsWith(who + '__task-serving__outfit-modest__room-taproom__v-'))
t('the variant got its own key', vKeys.some(k => /^crowd-/.test(pv.entries[k])), vKeys.join(' '))
r = await fetch(KIT + '/packs/' + pack + '/preset.json'); j = await r.json()
t('the edited prompt is kept for the variant', Object.values(j.keyPrompts || {}).includes('boa hancock, serving, edited by the owner'))
r = await owner('crowd/' + pack + '/decide', { do: 'variant', ids: [idB] }); j = await r.json(); t('the same variant twice adds nothing', r.ok && j.added === 0)

r = await owner('crowd/' + pack); j = await r.json(); const meId = me.split('.')[0]
r = await owner('crowd/' + pack + '/decide', { do: 'block', person: meId }); t('owner blocks a name', r.ok)
r = await owner('crowd/' + pack); j = await r.json()
t('blocking throws out their pictures not in the pack', j.items.some(i => i.id === idB && i.state === 'added') && j.items.some(i => i.id === idA && i.state === 'added'))
r = await send(me, unique(pics[4], run), who + '__task-idle__v-9'); t('a blocked name cannot send', r.status === 403)
await owner('crowd/' + pack + '/decide', { do: 'unblock', person: meId })

console.log(failed ? failed + ' failed' : 'All passed'); process.exit(failed ? 1 : 0)
