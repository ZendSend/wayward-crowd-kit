// Wayward crowd pack kit: easy setup. Makes your Worker, makes your picture bucket and links them, in one go.
// Run it with setup-windows.bat (Windows), setup-mac.command (Mac) or setup-linux.sh (Linux). Needs Node.js 20+.
// It only creates: one Worker (the name you pick) and one R2 bucket linked to it as PICS. Nothing else.
import { spawnSync } from 'node:child_process'
import { writeFileSync, existsSync } from 'node:fs'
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
const url = (r.out.match(/https:\/\/[^\s]+\.workers\.dev/) || [])[0] || `https://${name}.<your-name>.workers.dev`
say('\n=== Done ===')
say('Your kit:  ' + url)
say('Open it, press "Make my owner key", save the key, then publish your pack.')
say('To update the kit code later, run this setup again with the same name.\n')
