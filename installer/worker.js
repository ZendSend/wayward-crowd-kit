// Wayward crowd pack kit installer, by ExTendZone.
// One page: a pack owner pastes a one-time Cloudflare token, and the page sets up their kit on THEIR OWN account:
// picture bucket, the kit Worker (with the bucket linked as PICS), its workers.dev address, and the owner key.
//
// Why a relay: Cloudflare's API does not answer calls from web pages (no CORS), so the page sends each call to
// /cf/... here, and this Worker forwards it to api.cloudflare.com unchanged. The relay:
//   - only forwards the few calls setup needs (ALLOW below); everything else is refused,
//   - never stores, logs or returns the token, and keeps nothing between requests,
//   - has observability (logs) turned off in its wrangler config.
// Hooks: guidepost.crowd.installerPage (GET /), guidepost.crowd.installerKit (GET /kit.js),
//        guidepost.crowd.installerRelay (/cf/...).
// The kit code it installs: always the latest src/index.js from the kit's main copy on GitGud.
// One self-contained file, so the kit's maker can paste this into a Cloudflare Worker (Edit code) to host it.
const KIT_URL = 'https://gitgud.io/ExTendZone/wayward-crowd-kit/-/raw/main/src/index.js'
async function kitCode(env) {
  const r = await fetch(env.KIT_URL || KIT_URL, { cf: { cacheTtl: 300, cacheEverything: true } })
  const t = r.ok ? await r.text() : ''
  return t.startsWith('// Wayward crowd pack kit') ? t : null
}

const CF_API = 'https://api.cloudflare.com/client/v4'
const ID = '[0-9a-f]{32}'
const NAME = '[a-z0-9][a-z0-9-]{0,62}'
const ALLOW = [
  ['GET', new RegExp('^/accounts$')],
  ['GET', new RegExp(`^/accounts/${ID}/workers/subdomain$`)],
  ['POST', new RegExp(`^/accounts/${ID}/r2/buckets$`)],
  ['GET', new RegExp(`^/accounts/${ID}/workers/scripts/${NAME}/settings$`)],
  ['PUT', new RegExp(`^/accounts/${ID}/workers/scripts/${NAME}$`)],
  ['POST', new RegExp(`^/accounts/${ID}/workers/scripts/${NAME}/subdomain$`)],
]
const SEC = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
}

async function relay(req, env, path, search) {
  const ok = ALLOW.some(([m, re]) => m === req.method && re.test(path))
  if (!ok) return new Response(JSON.stringify({ success: false, errors: [{ message: 'The installer does not forward this call.' }] }), { status: 403, headers: { 'Content-Type': 'application/json', ...SEC } })
  const auth = req.headers.get('Authorization') || ''
  if (!/^Bearer [A-Za-z0-9_-]{20,200}$/.test(auth)) return new Response(JSON.stringify({ success: false, errors: [{ message: 'Paste the whole token.' }] }), { status: 400, headers: { 'Content-Type': 'application/json', ...SEC } })
  const headers = { Authorization: auth }
  const ct = req.headers.get('Content-Type'); if (ct) headers['Content-Type'] = ct
  const r = await fetch((env.CF_API_BASE || CF_API) + path + (path === '/accounts' ? '?per_page=50' : ''), { method: req.method, headers, body: ['GET', 'HEAD'].includes(req.method) ? undefined : req.body })
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('Content-Type') || 'application/json', ...SEC } })
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url)
    const p = url.pathname
    // Same-origin only: the page and the relay live on this Worker, so no CORS headers are sent at all.
    if (p.startsWith('/cf/')) return relay(req, env, p.slice(3), url.search)
    if (req.method === 'GET' && p === '/kit.js') { const k = await kitCode(env); return k ? new Response(k, { headers: { 'Content-Type': 'text/plain; charset=utf-8', ...SEC } }) : new Response('The kit code is not reachable right now. Try again in a minute.', { status: 502, headers: SEC }) }
    if (req.method === 'GET' && (p === '/' || p === '/index.html')) return new Response(PAGE, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self' https://*.workers.dev; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'", ...SEC } })
    return new Response('Nothing here.', { status: 404, headers: SEC })
  },
}

const TOKEN_URL = 'https://dash.cloudflare.com/profile/api-tokens?permissionGroupKeys=' +
  encodeURIComponent(JSON.stringify([{ key: 'workers_scripts', type: 'edit' }, { key: 'workers_r2', type: 'edit' }, { key: 'account_settings', type: 'read' }])) +
  '&accountId=*&zoneId=all&name=' + encodeURIComponent('Wayward kit setup (delete after)')

const PAGE = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Wayward crowd pack kit · installer</title>
<style>
:root{--bg:#17151a;--panel:#211e25;--panel2:#2a2630;--line:#3a3541;--text:#ebe7ef;--dim:#a39cab;--accent:#e0a458;--ok:#7fd1a8;--bad:#e06b6b}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.55 system-ui,"Segoe UI",sans-serif}
main{max-width:760px;margin:0 auto;padding:28px 18px 60px}h1{font-size:22px;margin:0 0 4px}h1 span{color:var(--accent)}
.box{border:1px solid var(--line);border-radius:12px;background:var(--panel);padding:14px 16px;margin:14px 0}.box h2{font-size:16px;margin:0 0 8px}
.dim{color:var(--dim)}a{color:var(--accent)}ol{padding-left:20px;margin:6px 0}li{margin:4px 0}
input{background:var(--panel2);border:1px solid var(--line);color:var(--text);border-radius:8px;padding:8px 10px;font:inherit;width:100%;box-sizing:border-box}
button{background:var(--accent);color:#17151a;border:0;border-radius:8px;padding:9px 16px;font:inherit;font-weight:700;cursor:pointer}button:disabled{opacity:.5;cursor:default}
button.sub{background:var(--panel2);color:var(--text);border:1px solid var(--line);font-weight:400}
.row{display:flex;gap:8px;margin:10px 0;align-items:center}.ok{color:var(--ok)}.bad{color:var(--bad)}code{background:var(--panel2);padding:1px 5px;border-radius:5px}
#log div{margin:3px 0}.key{font:16px ui-monospace,Consolas,monospace;letter-spacing:.5px}
</style>
<main>
<h1>Wayward <span>crowd pack kit</span> · installer</h1>
<div class="dim">Puts your own pack hosting on your own free Cloudflare account. Everything runs in this page; nothing to install.</div>
<div class="box"><h2>1. Before you start</h2><ol class="dim">
<li><a href="https://dash.cloudflare.com/sign-up" target="_blank" rel="noopener">Sign up</a> or <a href="https://dash.cloudflare.com/login" target="_blank" rel="noopener">log in</a> to Cloudflare.</li>
<li>Turn on R2 (free, $0 checkout): <a href="https://dash.cloudflare.com/?to=/:account/r2/overview" target="_blank" rel="noopener">Open R2</a> › <b>Add R2 subscription</b>.</li></ol></div>
<div class="box"><h2>What it costs</h2><div class="dim">Almost always nothing. Free every month: 10 GB of pictures, 10 million picture loads, unlimited downloads, and 100,000 requests a day to your kit (each picture load counts). Past that the kit pauses until the next day; it isn't charged. Past the R2 amounts, R2 bills the card you added: $0.015 per extra GB a month and $0.36 per extra million loads. The game keeps each picture after its first download, so a player seeing it again costs nothing. Set a $1 alert: <a href="https://dash.cloudflare.com/?to=/:account/billing" target="_blank" rel="noopener">Billing</a> › Billable Usage › Create budget alert. <a href="https://gitgud.io/ExTendZone/wayward-crowd-kit/-/blob/main/docs/OWNER-GUIDE.md#what-it-costs-almost-always-nothing" target="_blank" rel="noopener">Full details</a></div></div>
<div class="box"><h2>2. Make a setup token</h2><ol class="dim">
<li><a href="${TOKEN_URL}" target="_blank" rel="noopener">Make a setup token</a> (opens Cloudflare, already filled in) › <b>Continue to summary</b> › <b>Create Token</b> › <b>Copy</b>. Before that, under <b>TTL</b>, set the <b>End Date</b> to tomorrow so the token switches itself off.</li></ol></div>
<div class="box"><h2>3. Set up my kit</h2>
<div class="row"><input id="name" placeholder="Name for your kit, like hancock-kit" autocomplete="off" spellcheck="false"></div>
<div class="row"><input id="token" type="password" placeholder="Paste the setup token" autocomplete="off"></div>
<div class="row"><button id="go">Set up my kit</button></div>
<div id="log"></div>
<div id="done" hidden>
<div class="box" style="background:var(--panel2)"><b>Your owner key</b> <span class="dim">(shown only this once: save it in a password manager now)</span>
<div class="row"><input id="key" class="key" readonly><button class="sub" id="copy">Copy</button></div>
<div id="kitLink"></div>
<div class="dim" style="margin-top:8px"><b>Change it</b> any time on your kit page: <b>Your owner key</b> › <b>Change my owner key</b> (the old one stops working). <b>Lost it?</b> <a href="https://dash.cloudflare.com/?to=/:account/r2/overview" target="_blank" rel="noopener">Open R2</a> › your <code>&lt;name&gt;-pics</code> bucket › delete <code>kit-owner.json</code>, then run this installer again with the same name and a new setup token. Your pictures stay.</div></div>
<b>Setup token:</b> delete it now, or leave it and it switches itself off tomorrow (if you set the end date). To delete it: <a href="https://dash.cloudflare.com/profile/api-tokens" target="_blank" rel="noopener">API Tokens</a> › <i>Wayward kit setup</i> › ⋯ › <b>Delete</b>. Nothing keeps it either way.</div>
</div>
<div class="dim" style="font-size:13px">How your token is used: this page sends each Cloudflare call through this installer, because Cloudflare doesn't accept calls straight from web pages. The installer forwards only the few calls setup needs, keeps nothing, and logs nothing. It sets up: one bucket <code>&lt;name&gt;-pics</code>, one Worker <code>&lt;name&gt;</code> with its workers.dev address, and your owner key. Running it again with the same name updates the kit code and keeps your pictures and key.</div>
</main>
<script>
const $=id=>document.getElementById(id),esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]))
const log=(t,cls='ok')=>{$('log').insertAdjacentHTML('beforeend','<div class="'+cls+'">'+(cls==='ok'?'✓ ':cls==='bad'?'✗ ':'… ')+esc(t)+'</div>')}
const sleep=ms=>new Promise(r=>setTimeout(r,ms))
let T=''
async function cf(method,path,body,ct){const h={Authorization:'Bearer '+T};if(ct)h['Content-Type']=ct
 const r=await fetch('/cf'+path,{method,headers:h,body});const j=await r.json().catch(()=>({}))
 return{ok:r.ok&&j.success!==false,status:r.status,j,err:(j.errors||[]).map(e=>e.message+(e.code?' ('+e.code+')':'')).join('; ')||('HTTP '+r.status)}}
function stop(t){log(t,'bad');throw new Error('stop')}
$('go').onclick=async()=>{const name=$('name').value.trim().toLowerCase();T=$('token').value.trim();$('log').innerHTML='';$('done').hidden=true
 if(!/^[a-z0-9][a-z0-9-]{0,52}[a-z0-9]$/.test(name))return log('Use 2 to 54 lowercase letters, numbers and dashes for the name, like hancock-kit.','bad')
 if(!/^[A-Za-z0-9_-]{20,200}$/.test(T))return log('Paste the whole setup token.','bad')
 $('go').disabled=true
 try{
  const acc=await cf('GET','/accounts');if(!acc.ok)stop('Cloudflare didn\\'t accept the token ('+acc.err+'). Make it again with the link and copy all of it.')
  const list=acc.j.result||[];if(!list.length)stop('The token can\\'t see any account. Make it again with the link.')
  const a=list[0].id;log('Signed in to your Cloudflare account'+(list.length>1?' (using the first of '+list.length+': '+list[0].name+')':'')+'.')
  const sd=await cf('GET','/accounts/'+a+'/workers/subdomain');const sub=sd.ok&&sd.j.result&&sd.j.result.subdomain
  if(!sub)stop('Your account has no workers.dev address yet. Open Workers & Pages once (https://dash.cloudflare.com/?to=/:account/workers-and-pages), let it pick one, then press Set up my kit again.')
  const kitUrl='https://'+name+'.'+sub+'.workers.dev'
  const bucket=(name+'-pics').slice(0,63)
  const b=await cf('POST','/accounts/'+a+'/r2/buckets',JSON.stringify({name:bucket}),'application/json')
  if(b.ok)log('Made your picture storage: '+bucket+'.')
  else if(/already exists|10004/i.test(b.err))log('Picture storage '+bucket+' was already there (kept, with your pictures).')
  else if(/10042|enable R2|not enabled/i.test(b.err))stop('R2 isn\\'t turned on yet. Do step 1.2, then press Set up my kit again.')
  else stop('Couldn\\'t make the picture storage: '+b.err)
  const ex=await cf('GET','/accounts/'+a+'/workers/scripts/'+name+'/settings')
  if(ex.ok){const isKit=await fetch(kitUrl+'/api/health').then(r=>r.json()).then(j=>j.kit==='wayward-crowd-kit').catch(()=>false)
   if(!isKit)stop('You already have a Worker named '+name+' that isn\\'t a kit. Pick another name.')
   log('Found your kit '+name+': updating its code.','wait')}
  const kr=await fetch('/kit.js');if(!kr.ok)stop('Couldn\\'t get the kit code right now. Try again in a minute.');const code=await kr.text()
  const fd=new FormData()
  fd.append('metadata',new Blob([JSON.stringify({main_module:'index.js',compatibility_date:'2026-11-01',bindings:[{type:'r2_bucket',name:'PICS',bucket_name:bucket}],observability:{enabled:false}})],{type:'application/json'}))
  fd.append('index.js',new Blob([code],{type:'application/javascript+module'}),'index.js')
  const up=await fetch('/cf/accounts/'+a+'/workers/scripts/'+name,{method:'PUT',headers:{Authorization:'Bearer '+T},body:fd});const uj=await up.json().catch(()=>({}))
  if(!up.ok||uj.success===false)stop('Couldn\\'t put the kit on Cloudflare: '+((uj.errors||[]).map(e=>e.message).join('; ')||up.status))
  log('Put the kit on Cloudflare as '+name+', with the storage linked.')
  const en=await cf('POST','/accounts/'+a+'/workers/scripts/'+name+'/subdomain',JSON.stringify({enabled:true,previews_enabled:false}),'application/json')
  if(!en.ok)stop('Couldn\\'t turn on its address: '+en.err)
  log('Turned on its address: '+kitUrl)
  log('Waiting for your kit to come online (up to a minute)…','wait')
  let h=null;for(let i=0;i<30&&!h;i++){h=await fetch(kitUrl+'/api/health',{cache:'no-store'}).then(r=>r.ok?r.json():null).catch(()=>null);if(!h||!h.storage){h=null;await sleep(3000)}}
  if(!h)stop('Your kit is taking long to start. Open '+kitUrl+' in a minute; it will finish there with Quick setup.')
  log('Your kit is online (version '+h.version+').')
  let key=null
  if(h.ownerKeySet)log('Your kit already has an owner key: keep using the one you saved. Lost it? Delete kit-owner.json in your bucket, then run this again.')
  else{for(let i=0;i<5&&!key;i++){const q=await fetch(kitUrl+'/api/quick-setup',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token:T})});const qj=await q.json().catch(()=>({}))
    if(qj.key)key=qj.key;else if(qj.next==='done')break;else if(!q.ok)stop('Couldn\\'t make the owner key: '+(qj.error||q.status));else await sleep(3000)}
   if(key)log('Made your owner key.')}
  T='';$('token').value=''
  $('done').hidden=false;$('key').value=key||'(you already have one)';$('copy').hidden=!key
  $('kitLink').innerHTML='Your kit: <a target="_blank" rel="noopener" href="'+esc(kitUrl)+'">'+esc(kitUrl)+'</a> (open it, paste the key in the Owner key box, and publish your pack).'
 }catch(e){if(e.message!=='stop')log(e.message,'bad')}finally{$('go').disabled=false}}
$('copy').onclick=()=>{$('key').select();navigator.clipboard&&navigator.clipboard.writeText($('key').value);$('copy').textContent='Copied'}
</script>`
