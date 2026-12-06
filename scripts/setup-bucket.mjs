// Runs before every `wrangler deploy` on Cloudflare (the "build" line in wrangler.jsonc). Every command it runs is printed first.
// It only touches the bucket named in wrangler.jsonc. If a step fails, the kit's page shows how to do it by hand.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
// Keep error text short and free of private details: no colour codes, no account IDs, no API paths.
const clean = (m) => m.replace(/\u001b\[[0-9;]*m/g, '').replace(/[0-9a-f]{32}/gi, '[account]').replace(/\/accounts\/[^\s)]+/g, '/accounts/…').trim().slice(0, 200)

const cfg = readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8')
const bucket = (cfg.match(/"bucket_name"\s*:\s*"([^"]+)"/) || [])[1]
if (!bucket) { console.error('No bucket_name in wrangler.jsonc'); process.exit(1) }
const results = []
if (!process.env.WORKERS_CI && !process.env.CLOUDFLARE_API_TOKEN && process.argv[2] !== '--force') {
  console.log('Bucket setup skipped (not running on Cloudflare). Run with --force to do it from your PC.'); process.exit(0)
}
function step(name, args) {
  console.log('\n> wrangler ' + args.join(' '))
  try { const out = execFileSync('npx', ['wrangler', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }); console.log(out.trim()); results.push({ name, ok: true }); return out }
  catch (e) { const msg = String((e.stderr || '') + (e.stdout || '') || e.message).trim(); console.log('FAILED: ' + msg); results.push({ name, ok: false, why: clean(msg) }); return '' }
}
// 1. Make sure the picture storage exists (needs R2 turned on in the account).
{
  const out = step('create picture storage if missing', ['r2', 'bucket', 'create', bucket])
  const last = results[results.length - 1]
  if (!last.ok && /already exists|already own/i.test(last.why || '')) { last.ok = true; last.name += ' (already there)'; delete last.why }
  else if (!last.ok) { console.error('\nCould not create the picture storage. If R2 is not turned on yet: Cloudflare > R2 > Add R2 subscription ($0 within the free 10 GB), then retry the build.'); process.exit(1) }
}
step('public address', ['r2', 'bucket', 'dev-url', 'enable', bucket, '-y'])
step('read-only CORS rule', ['r2', 'bucket', 'cors', 'set', bucket, '--file', 'cors.json', '-y'])
step('delete old uploads after 30 days', ['r2', 'bucket', 'lifecycle', 'add', bucket, 'old-uploads', 'uploads/', '--expire-days', '30', '-y'])
{ const last = results[results.length - 1]; if (!last.ok && /Rule IDs must be unique|already exists/i.test(last.why || '')) { last.ok = true; last.name += ' (already there)'; delete last.why } }
const got = step('read public address', ['r2', 'bucket', 'dev-url', 'get', bucket])
const url = (got.match(/https:\/\/[a-z0-9.-]+\.r2\.dev/i) || [])[0] || null
writeFileSync('kit-info.json', JSON.stringify({ bucket, publicBase: url, setup: results, at: new Date().toISOString() }, null, 2))
step('save kit info', ['r2', 'object', 'put', bucket + '/kit-info.json', '--file', 'kit-info.json', '--content-type', 'application/json', '--remote'])
console.log('\nSetup summary:'); for (const r of results) console.log((r.ok ? '  OK   ' : '  FAIL ') + r.name)
// Never fail the deploy because of a setup step: the Worker is already live and its page explains the by-hand steps.
