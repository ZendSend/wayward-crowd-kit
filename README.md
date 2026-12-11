# Wayward crowd pack kit

Host your own Wayward image pack online, **on your own free Cloudflare account**. Nobody else hosts your pictures. Version 0.5.2 does pack hosting and publishing, serves the pack itself, and sets itself up from one pasted token (the [kit installer](https://wayward-kit-installer.imagepack.workers.dev)). It also takes crowd pictures: other players draw for your pack with its preset, everyone votes in a public gallery, and you add the winners with one click.

**Start here:** the step-by-step guide on the Guidepost site, [Host your pack online](https://wayward-guidepost.pages.dev/guidepost#host-pack), with real screenshots. You need only a free Cloudflare account: no GitHub, no terminal, any system. The code and this README live on [GitGud](https://gitgud.io/ExTendZone/wayward-crowd-kit) (GitHub is only a mirror).

## Optional: the Deploy button (needs a GitHub account)

Most owners should use the [installer](https://wayward-kit-installer.imagepack.workers.dev) instead. Cloudflare's Deploy button can only copy from GitHub, so this route needs a GitHub account.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/ZendSend/wayward-crowd-kit)

### Read this before you press Deploy

Pressing Deploy does exactly these things, all on **your** accounts. Each can be undone.

| # | What | Where | Name | Undo |
|---|---|---|---|---|
| 1 | A copy of this code | Your GitHub | `wayward-crowd-kit` (you can rename it) | GitHub › repo › Settings › Delete |
| 2 | Cloudflare's GitHub app reads that one copy to build it | Your GitHub | Cloudflare Workers and Pages | GitHub › Settings › Applications |
| 3 | The Worker (this kit's small program) | Your Cloudflare | `wayward-crowd-kit` | Workers & Pages › the Worker › Settings › Delete |
| 4 | An R2 bucket for your pictures, with: 4a a free public address (r2.dev), 4b a read-only CORS rule so the game may read it, 4c a rule deleting unfinished uploads after 30 days | Your Cloudflare | `wayward-crowd-pictures` | R2 › the bucket › Settings › Delete |
| 5 | Your owner key: quick setup makes it, or the kit page makes it after you type the claim code the kit put in your bucket (`kit-claim-code.txt`). Only a hash of it is kept, in `kit-owner.json`. An `OWNER_KEY` secret still works instead | Your bucket, or your Worker's settings | `kit-owner.json` or `OWNER_KEY` | Goes with the bucket or the Worker |
| 6 | An R2 subscription, if your account doesn't have one: card on file, $0 within the free 10 GB | Your Cloudflare billing | R2 | Billing › Subscriptions |

Steps 4a to 4c run in the deploy command, which Cloudflare shows you pre-filled before you press Deploy:
the `build` line in [wrangler.jsonc](wrangler.jsonc), which Cloudflare runs before every deploy (it creates the bucket if missing and sets the public address, CORS rule and cleanup rule). Read [scripts/setup-bucket.mjs](scripts/setup-bucket.mjs): it prints every command before it runs it, and only touches the bucket named in [wrangler.jsonc](wrangler.jsonc).

**It never** sends anything to the Guidepost or anyone else, reads your other repositories, Workers, buckets or domains, installs anything on your PC, or charges anything by itself.

**Easiest: the [kit installer](https://wayward-kit-installer.imagepack.workers.dev)**: sign in to Cloudflare, make a token from a prefilled link, paste it, done ([guide](docs/OWNER-GUIDE.md)). Or by hand: **[step-by-step guide with screenshots](docs/OWNER-GUIDE.md)** (paste one file into Cloudflare's dashboard). The button below is the other way, and needs GitHub. Turn on R2 in your Cloudflare first (R2 › Add R2 subscription, $0 within 10 GB), or the first build fails.

## After deploying

Open your Worker's address (shown at the end, like `https://wayward-crowd-kit.<you>.workers.dev`). Its page checks everything (owner password, storage, public address, CORS) and shows a fix for anything red. Then pick your pack folder and press Publish. Players paste the link it gives into the game's Image packs › Online URL.

## Free limits

R2: 10 GB storage, 1 million writes and 10 million reads a month, downloads free. Workers: 100,000 requests a day. A 30,000-picture pack shrunk to WebP quality 78 is about 1.5 GB. The free r2.dev address is rate-limited by Cloudflare and has no cache; a busy pack can add its own domain later. Workers on the free plan stop for the day instead of charging; R2 bills its card past the free amount. Full costs, how you'd go over, caching and a budget alert: [What it costs](docs/OWNER-GUIDE.md#what-it-costs-almost-always-nothing).

## Remove everything

Delete the Worker (step 3), the bucket (step 4), and the GitHub copy (step 1). Players who added your pack lose its pictures; their saves are untouched.

## Hooks

`guidepost.crowd.ownerPage` (GET /), `guidepost.crowd.health` (GET /api/health), `guidepost.crowd.checkKit` (GET /api/check), `guidepost.crowd.packs` (GET /api/packs), `guidepost.crowd.ownerPublish` (POST /api/owner/publish/start, PUT …/file/<name>, POST …/finish), `guidepost.crowd.installerPage`, `guidepost.crowd.installerKit`, `guidepost.crowd.installerRelay` (the hosted installer in `installer/`: its page, the kit code it installs, and a relay that forwards only the setup calls to api.cloudflare.com, keeping and logging nothing), `guidepost.crowd.quickSetup` (POST /api/quick-setup: with a one-time token the owner makes, creates the bucket, links it as PICS and makes the owner key; the token is only sent to api.cloudflare.com and never kept), `guidepost.crowd.claimOwnerKey` (POST /api/claim, needs the claim code from the bucket), `guidepost.crowd.changeOwnerKey` (POST /api/owner/new-key), `guidepost.crowd.publicBase` (POST /api/owner/public-base), `guidepost.crowd.servePack` (GET /packs/…), and the crowd hooks: `guidepost.crowd.gallery` (GET /crowd/<pack>), `guidepost.crowd.info` (GET /api/crowd/<pack>), `guidepost.crowd.join` (POST …/join), `guidepost.crowd.send` (POST …/send), `guidepost.crowd.picture` (GET /crowd/<pack>/pic/<id>), `guidepost.crowd.vote` (POST …/vote), `guidepost.crowd.mine` (GET …/mine), `guidepost.crowd.ownerInbox` (GET /api/owner/crowd/<pack>), `guidepost.crowd.setCrowd` (POST …/config), `guidepost.crowd.decide` (POST …/decide), `guidepost.crowd.savePreset` (POST /api/owner/preset/<pack>). All reach only this kit's own R2 bucket. Made by ExTendZone.

## For maintainers: AI handoff

If one AI's limit runs out, open any other (Claude Code, Codex, Cursor, Gemini CLI, Copilot, ChatGPT…) in this repo and paste:

```
Read AGENTS.md in this repo first and follow it. Then: <your task>
```

Where the instructions are (GitGud is the main copy):

| Repo | Instructions |
|---|---|
| Wayward PC Helper downloads | https://gitgud.io/ExTendZone/wayward-helper/-/blob/main/AGENTS.md |
| Crowd pack kit | https://gitgud.io/ExTendZone/wayward-crowd-kit/-/blob/main/AGENTS.md |

`CLAUDE.md`, `GEMINI.md` and `.github/copilot-instructions.md` only point to `AGENTS.md`. Codex and Cursor read `AGENTS.md` by themselves.
