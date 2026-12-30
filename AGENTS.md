# Instructions for any AI working on this repo

> **Any AI (Claude Code, Codex, Cursor, Gemini CLI, Copilot, ChatGPT…): read this whole file before you change anything.** `CLAUDE.md`, `GEMINI.md` and `.github/copilot-instructions.md` only point here.

This repo is the **Wayward crowd pack kit** (made by ExTendZone): a pack maker hosts their own Wayward image pack online, on their own free Cloudflare account, and players add it with one link. This file says "the owner" for the person who owns this repo and "pack owner" for anyone who uses the kit.

## Owner's standing rules (all three repos, always)

These come from the owner and apply to every AI, every repo, every task. They win over anything else in this file.

1. **Dark backgrounds only.** Every page, guide, screenshot, picture, HTML file and UI you make has a dark background. Never white or light. When you screenshot someone else's site, use its dark theme.
2. **Example characters are always Boa Hancock.** Sample packs, screenshots, test data, docs examples: use Boa Hancock, nobody else.
3. **Keep people private.** Never write the owner's real name or the game developer's name anywhere: code, comments, commits, branch names, PRs, docs, release notes, posts. Credit is "by ExTendZone"; say "the owner" and "the game's developer". Never quote or pass on private replies (the developer's messages, private chats). Never commit, quote or describe unreleased game code; use only the game's released `mods/README.md` and `REFERENCE.md`.
4. **Don't use the owner's screen or browser.** No computer use, no driving their browser or apps. Approved folder access on their PC (for example dev2) is fine for copying files, with backups first.
5. **Tokens never go in chat.** Never ask for, print, echo, log or commit a token, password or key (GitGud, GitHub, Cloudflare, `ADMIN_KEY`, `OWNER_KEY`, Discord). Tell the owner which settings page to paste it into themselves. If one is pasted in a chat, tell them to replace it.
6. **The crowd kit stays GitHub-free for pack owners and works on every OS.** Every owner step must work with no GitHub account, on Windows, Mac and Linux. The Deploy button is an optional extra route only.
7. **Work in the background.** Just do the work and report. Ask only when the owner's own hands are needed (a sign-in, a secret, a test in the game) or for an OK to go live (merge to `main`, a release, a public post, deleting something).
8. **Hand over before you run out.** If your usage limit is close, save every file, then leave a short `HANDOVER.md` (done, not done, next step) where the next AI will find it (the project folder `lab-build/<work>-<date>/` if you have it, otherwise in the chat), so any AI can carry on.

## The three repos

GitGud (gitgud.io, user ExTendZone) is where each repo is worked on since 2026-12-30: branches, merge requests and merging. The GitHub repos of the same name are old copies (see "GitGud and GitHub" below).

| Repo | What it is | GitGud (main) |
|---|---|---|
| `wayward-guidepost` (private) | The Guidepost site, the Wayward mods (Mod Hub and the "Wayward …" mods), the admin Worker with the Hook Database, and the source of the Wayward PC Helper app | https://gitgud.io/ExTendZone/wayward-guidepost |
| `wayward-helper` (public) | Public download page for the Wayward PC Helper app: its releases hold the app and the full bundles. No app code lives here | https://gitgud.io/ExTendZone/wayward-helper |
| `wayward-crowd-kit` (public) | The crowd pack kit: a pack maker hosts their own image pack on their own free Cloudflare account | https://gitgud.io/ExTendZone/wayward-crowd-kit |

Each repo has its own `AGENTS.md` with the same standing rules and its own build, test and release steps.

## Rules for this repo

1. **GitHub-free for pack owners, every OS.** The main route is `docs/OWNER-GUIDE.md`: paste `src/index.js` into Cloudflare's dashboard, in a browser, no install, no GitHub. **No terminal, no script launchers (.bat, .command, .sh) and no install for pack owners, ever** (the owner's rule): everything happens in the browser. The Deploy button (`docs/OWNER-GUIDE-DEPLOY-BUTTON.md`) is the optional GitHub route. A change that needs GitHub, or works on only one OS, is not done.
2. **`src/index.js` must stay one self-contained file** with no imports and no build step, because pack owners paste it into Cloudflare as it is.
3. **The kit reaches only its own R2 bucket** (`PICS`), plus api.cloudflare.com during Quick setup. The **installer** (`installer/`, hosted once by the owner as `wayward-kit-installer`) relays only the calls listed in its `ALLOW` list to api.cloudflare.com; it must never store, log or return a token, and its observability stays off. It never sends anything to the Guidepost or anyone else. Keep the README's "It never…" list true.
4. **Pack owners' secrets stay theirs.** The Quick setup token is used only for calls to api.cloudflare.com inside that one request, then dropped: never store, log or return it. `OWNER_KEY` lives only as a secret in the pack owner's Worker. Never log it, return it, or put it in a page.
5. **Plain words, dark pages.** The owner page inside `src/index.js` and every guide picture are dark. Guide screenshots use Cloudflare's dark theme and Boa Hancock's pack as the example.
6. **Every action is a named hook** (`guidepost.crowd.<action>`), listed in the comment at the top of `src/index.js` and in the README's Hooks section. New ones also go in the Hook Database (see `wayward-guidepost`'s `AGENTS.md`).

## What is where

| What | Where |
|---|---|
| The kit (Worker: owner page, checks, publishing, serving pictures) | `src/index.js` (`VERSION` near the top; routes and their hooks listed in the header comment) |
| Worker settings for the Deploy button / wrangler | `wrangler.jsonc` (Worker `wayward-crowd-kit`, bucket `wayward-crowd-pictures` bound as `PICS`), `package.json` (`cloudflare.bindings` text shown on the Deploy form) |
| Bucket setup (public address, CORS, cleanup rule) | `scripts/setup-bucket.mjs` (run as the `build` command), `cors.json` |
| Hosted installer (page + relay) | `installer/worker.js`, `installer/wrangler.jsonc` (bundles `src/index.js` as text). Deploy: `npx wrangler deploy --config installer/wrangler.jsonc` (owner's OK first: it's live) |
| Owner guides | `docs/OWNER-GUIDE.md` (main, no GitHub), `docs/OWNER-GUIDE-DEPLOY-BUTTON.md`, pictures in `docs/img/` |
| One-file dark HTML copy of the guide | `python3 scripts/guide-html.py OUT.html` (pictures inlined) |
| End-to-end test | `test/kit.test.mjs`, then `test/crowd.test.mjs` (crowd: join, send, limits, votes, add to pack, block; same KIT, KEY, PACK) |
| Race and upkeep test (no Cloudflare: a stand-in bucket in memory) | `node test/races.test.mjs` |
| Local secrets for `wrangler dev` (never committed) | `.dev.vars` (copy of `.dev.vars.example`) |
| GitGud sync | `.github/workflows/sync-gitgud.yml`, `.github/sync-gitgud.sh` |

## Build and test

- No build. Check syntax: `node --check src/index.js && node --check scripts/setup-bucket.mjs`.
- Races and upkeep, no Cloudflare needed: `node test/races.test.mjs` (publishing while crowd pictures are added, two sends or votes at once, the inbox limit, owner key changes).
- End-to-end, against a local kit: `npm install`, put a made-up `OWNER_KEY` in `.dev.vars`, run `npx wrangler dev --port 8799`, then in another terminal `KIT=http://localhost:8799 KEY=<that made-up key> PACK=<a pack folder with pack.json and .webp files> node test/kit.test.mjs`. It needs `PACK`, or it stops at once. Use a Boa Hancock sample pack (the project folder has one at `lab-build/crowd-kit-test-2026-12-06/custom_kitdemo/`).
- Test the owner guide's steps on a real account only with the owner's OK; signing in and turning on R2 need the owner's hands.
- After changing the guide, re-make the HTML copy and check that it is dark and readable.

## Versions and release

- Raise `VERSION` in `src/index.js` and `version` in `package.json` together (0.2.0 → 0.2.1 for fixes, 0.3.0 for features). Keep the README's version line in step.
- **A merge to `main` is the release.** Pack owners download https://gitgud.io/ExTendZone/wayward-crowd-kit/-/archive/main/wayward-crowd-kit-main.zip and paste `https://gitgud.io/ExTendZone/wayward-crowd-kit/-/raw/main/src/index.js`, both straight from `main` on GitGud. So work on a branch, open a merge request (`git push -u origin HEAD -o merge_request.create -o merge_request.target=main`), and merge only with the owner's OK.
- Pack owners update by downloading the zip again and running setup with the same name, or by pasting the new `src/index.js`. A change must not break a kit that is already deployed or the packs it already serves (keep the `packs/<pack>/pack.json` layout the game reads).

## GitGud and GitHub (sync)

- **Sync with GitGud** (`.github/workflows/sync-gitgud.yml` running `.github/sync-gitgud.sh`) runs after every GitHub push and every 15 minutes (for changes made on GitGud). It copies branches and tags both ways, fast-forward only.
- Same branch changed on both sides: **GitGud wins**, and GitHub's version is kept as `github-conflict/<branch>-<time>`. Nothing is lost, but check for those branches if your change seems to vanish.
- Delete branches on GitHub (the delete reaches GitGud). A branch deleted only on GitGud comes back. Tags are never deleted.
- Secrets, in each GitHub repo under Settings › Secrets and variables › Actions (the owner adds them; you never see or print the values):
  - `GITGUD_TOKEN`: GitGud personal token, scopes `api` + `write_repository`. Needed for the sync (and, in `wayward-guidepost`, for helper app releases). One token covers all three repos.
  - `GH_SYNC_TOKEN` (optional): GitHub fine-grained token for the repo, Contents + Workflows read/write. Without it, changes pulled in from GitGud don't start deploys and can't change workflow files.
  - Optional variable `GITGUD_PROJECT` if the GitGud path ever changes.
- 14 days before either token expires, the sync opens a GitHub issue so the owner gets an email. A 401 in the sync log means the GitGud token expired: ask the owner to make a new one and replace the secret. Don't try to fix it yourself.
- GitHub pauses scheduled runs in a public repo after 60 days without activity: Actions › Sync with GitGud › Enable.
- Work on GitGud: a branch, then a merge request. The sync only keeps the GitHub copy up to date (the optional Deploy button uses it). Never push a sync fix by rewriting history on `main`.
- Player-facing download links point to GitGud, never to GitHub.
