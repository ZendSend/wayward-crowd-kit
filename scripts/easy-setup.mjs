// Wayward crowd pack kit: easy setup. Makes your Worker, makes your picture bucket and links them, in one go.
// Run it with setup-windows.bat (Windows), setup-mac.command (Mac) or setup-linux.sh (Linux). Needs Node.js 20+.
// It only creates: one Worker (the name you pick) and one R2 bucket linked to it as PICS. Nothing else.
import { spawnSync } from 'node:child_process'
import { writeFileSync, existsSync, readFileSync } from 'node:fs'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const DRY = process.argv.includes('--dry-run')
const WIN = process.platform === 'win32'
const say = s => console.log(s)
const clean = s => String(s || '').replace(/\x1b\[[0-9;]*m/g, '').replace(/\b[0-9a-f]{32}\b/g, '<account>')

function wrangler(args, { capture = false } = {}) {
  const cmd = WIN ? 'npx.cmd' : 'npx'
  if (DRY) { say('  (dry run) npx wrangler@4 ' + args.join(' ')); return { status: 0, out: '' } }
  const r = spawnSync(cmd, ['--yes', 'wrangler@4', ...args], { cwd: root, stdio: capture ? ['inherit', 'pipe', 'pipe'] : 'inherit', shell: WIN, encoding: 'utf8' })
  const out = (r.stdout || '') + (r.stderr || '')
  if (capture) process.stdout.write(clean(out))
  return { status: r.status, out }
}

const major = Number(process.versions.node.split('.')[0])
say('\n=== Wayward crowd pack kit: easy setup ===\n')
if (major < 20) { say(`Your Node.js is version ${major}. Install the LTS version from https://nodejs.org and run this again.`); process.exit(1) }

say('Before you start, in your web browser:')
say('  1. Sign up or log in:  https://dash.cloudflare.com/login')
say('  2. Turn on R2 (free, $0 checkout):  https://dash.cloudflare.com/?to=/:account/r2/overview\n')

const rl = createInterface({ input: process.stdin, output: process.stdout })
let name = (await rl.question('Name for your kit (letters, numbers, dashes), e.g. hancock-kit: ')).trim().toLowerCase()
rl.close()
if (!/^[a-z0-9][a-z0-9-]{0,52}[a-z0-9]$/.test(name)) { say('That name won\'t work. Use 2-54 lowercase letters, numbers and dashes, like hancock-kit.'); process.exit(1) }

say('\nStep 1 of 2: log in. Your browser opens; press Allow on the Cloudflare page.\n')
if (wrangler(['whoami'], { capture: true }).out.match(/not authenticated|You are not/i)) {
  if (wrangler(['login']).status !== 0) { say('\nLogin didn\'t finish. Run setup again.'); process.exit(1) }
}

const cfg = join(root, `.kit-${name}.jsonc`)
if (!existsSync(cfg) || DRY) writeFileSync(cfg, JSON.stringify({
  name, main: 'src/index.js', compatibility_date: '2026-11-01',
  // no bucket_name: Cloudflare makes the bucket and links it on the first deploy
  r2_buckets: [{ binding: 'PICS' }],
  observability: { enabled: false },
}, null, 2))

say('\nStep 2 of 2: making your Worker and picture bucket.\n')
const r = wrangler(['deploy', '--config', `.kit-${name}.jsonc`], { capture: true })
if (r.status !== 0) {
  if (/10042|enable R2|R2 is not enabled/i.test(r.out)) say('\nR2 isn\'t turned on yet. Turn it on here, then run setup again:\n  https://dash.cloudflare.com/?to=/:account/r2/overview')
  else say('\nSomething went wrong (see above). Run setup again; it is safe to repeat.')
  process.exit(1)
}
const url = (r.out.match(/https:\/\/[^\s]+\.workers\.dev/) || [])[0]
if (!url) { say('\nYour kit is deployed. Open it from Workers & Pages › ' + name + ' › Visit, and make your owner key there.'); process.exit(0) }

// Owner key: the kit keeps a one-time claim code in your bucket, so only someone who can see the bucket can claim it.
// This reads the code with your Cloudflare login and claims the key for you. The key is shown here once, never saved.
const sleep = ms => new Promise(res => setTimeout(res, ms))
async function getJson(u, opt) { const x = await fetch(u, opt); return { ok: x.ok, status: x.status, j: await x.json().catch(() => ({})) } }
let health = null
for (let i = 0; i < 12 && !health; i++) { try { const h = await getJson(url + '/api/check'); if (h.ok) health = h.j } catch {} if (!health) await sleep(5000) }
let key = null
if (DRY) say('  (dry run) would read the claim code and claim the owner key')
else if (!health) say('\nThe kit isn\'t answering yet. Open it in a minute and make your owner key there.')
else if (health.ownerKeySet) say('\nYour kit already has an owner key: keep using the one you saved.')
else {
  let bucket = ''
  try { const c = JSON.parse(readFileSync(cfg, 'utf8').replace(/^\s*\/\/.*$/mg, '')); bucket = (c.r2_buckets || []).find(b => b.binding === 'PICS')?.bucket_name || '' } catch {}
  if (!bucket) bucket = (r.out.match(/R2 Bucket "([^"]+)"/) || [])[1] || ''
  if (!bucket) bucket = `${name}-pics`  // the name Cloudflare gives an auto-made bucket (seen in the 6 Dec test)
  const got = bucket ? spawnSync(WIN ? 'npx.cmd' : 'npx', ['--yes', 'wrangler@4', 'r2', 'object', 'get', `${bucket}/kit-claim-code.txt`, '--remote', '--pipe'], { cwd: root, shell: WIN, encoding: 'utf8' }) : null
  const code = got && got.status === 0 ? (got.stdout.match(/[A-Z0-9]{4}(-[A-Z0-9]{4}){3}/) || [])[0] : null
  if (!code) say('\nCouldn\'t read the claim code by itself. Open your kit and follow "First: make your owner key" there.')
  else {
    const c = await getJson(url + '/api/claim', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) })
    if (c.ok && c.j.key) key = c.j.key
    else say('\nCouldn\'t make the owner key (' + (c.j.error || c.status) + '). Open your kit and make it there.')
  }
}
say('\n=== Done ===')
say('Your kit:  ' + url)
if (key) {
  say('\nYOUR OWNER KEY (shown only this once, save it now in a password manager):\n\n    ' + key + '\n')
  say('You type it in the Owner key box on your kit page to publish. Lost it? See "Your owner key" in the guide.')
} else if (!health || !health.ownerKeySet) say('Open it and make your owner key, then publish your pack.')
say('To update the kit code later, run this setup again with the same name.\n')
