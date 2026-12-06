// End-to-end test against a running kit: `npx wrangler dev --port 8799` (with .dev.vars OWNER_KEY), then
// KIT=http://localhost:8799 KEY=... PACK=/path/to/pack-folder node test/kit.test.mjs
import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'
const KIT = process.env.KIT || 'http://localhost:8799', KEY = process.env.KEY || 'test-owner-pass-123', DIR = process.env.PACK
let failed = 0
const t = (name, ok, extra = '') => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + extra : '')); if (!ok) failed++ }
const auth = k => ({ Authorization: 'Bearer ' + k })
const pj = JSON.parse(readFileSync(join(DIR, 'pack.json'), 'utf8'))
const files = readdirSync(DIR).filter(f => /\.webp$/.test(f)).map(name => { const b = readFileSync(join(DIR, name)); return { name, buf: b, sha256: createHash('sha256').update(b).digest('hex'), bytes: b.length } })
const list = files.map(({ name, sha256, bytes }) => ({ name, sha256, bytes }))

let r = await fetch(KIT + '/api/health'); let j = await r.json()
t('health answers', r.ok && j.kit === 'wayward-crowd-kit', 'version ' + j.version)
r = await fetch(KIT + '/api/owner/publish/start', { method: 'POST', headers: { ...auth('wrong-password'), 'Content-Type': 'application/json' }, body: JSON.stringify({ pack: pj.folder, files: list }) })
t('wrong owner password is refused', r.status === 401)
r = await fetch(KIT + '/api/owner/publish/start', { method: 'POST', headers: { ...auth(KEY), 'Content-Type': 'application/json' }, body: JSON.stringify({ pack: '../evil', files: list }) })
t('a pack name with ../ is refused', r.status === 400)
r = await fetch(KIT + '/api/owner/publish/start', { method: 'POST', headers: { ...auth(KEY), 'Content-Type': 'application/json' }, body: JSON.stringify({ pack: pj.folder, files: list }) }); j = await r.json()
t('start lists the pictures to send', r.ok && Array.isArray(j.need), 'need ' + (j.need || []).length + ', have ' + j.have)
const id = j.uploadId
const firstNeed = j.need
r = await fetch(KIT + '/api/owner/publish/' + id + '/file/' + encodeURIComponent(files[0].name), { method: 'PUT', headers: auth(KEY), body: new TextEncoder().encode('not a picture') })
t('a file that is not a picture is refused', r.status === 400 || r.status === 400)
for (const n of firstNeed) { const f = files.find(x => x.name === n); r = await fetch(KIT + '/api/owner/publish/' + id + '/file/' + encodeURIComponent(n), { method: 'PUT', headers: { ...auth(KEY), 'X-Sha256': f.sha256 }, body: f.buf }); if (!r.ok) t('send ' + n, false, (await r.json()).error) }
t('all needed pictures sent', true, firstNeed.length + ' sent')
r = await fetch(KIT + '/api/owner/publish/' + id + '/finish', { method: 'POST', headers: { ...auth(KEY), 'Content-Type': 'application/json' }, body: JSON.stringify({ packJson: pj, credits: [{ name: 'Kit tester', pictures: Object.keys(pj.entries) }] }) }); j = await r.json()
t('finish writes pack.json and raises the revision', r.ok && j.revision >= 1, 'revision ' + j.revision + ', ' + j.pictures + ' pictures, ' + j.newPictures + ' new')
const rev1 = j.revision
// publish again: nothing should need sending
r = await fetch(KIT + '/api/owner/publish/start', { method: 'POST', headers: { ...auth(KEY), 'Content-Type': 'application/json' }, body: JSON.stringify({ pack: pj.folder, files: list }) }); j = await r.json()
t('second publish sends nothing again', r.ok && j.need.length === 0, 'need ' + j.need.length)
r = await fetch(KIT + '/api/owner/publish/' + j.uploadId + '/finish', { method: 'POST', headers: { ...auth(KEY), 'Content-Type': 'application/json' }, body: JSON.stringify({ packJson: pj }) }); j = await r.json()
t('second publish makes the next revision', r.ok && j.revision === rev1 + 1, 'revision ' + j.revision)
r = await fetch(KIT + '/api/packs'); j = await r.json()
t('pack is listed', !!(j.packs && j.packs[pj.folder]), JSON.stringify(j.packs[pj.folder]))
console.log(failed ? failed + ' failed' : 'All passed'); process.exit(failed ? 1 : 0)
