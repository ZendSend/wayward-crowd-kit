# Owner guide: put your pack online, free, no GitHub

The easiest version of this guide, with screenshots, is on the Guidepost site: [Host your pack online](https://wayward-guidepost.pages.dev/guidepost#host-pack).

For pack makers who want players to add their pack with one link. Everything runs on **your own** free Cloudflare account, in your web browser. You install nothing and need no GitHub.

Tested for real on 6 December 2026, with Cloudflare's dark theme. The examples use Boa Hancock's pack; use your own names.

**You need:** an email address, a card on file at Cloudflare (R2 asks for one, but it's **$0** up to 10 GB a month), and your pack folder with its `pack.json`.

**Time:** about 5 minutes, once (plus checking your email). After that, updating is: pick folder › Publish.

Every feature below was tested live, step by step, with screenshots: [Walkthrough](WALKTHROUGH.md).

## The easy way: the installer (about 5 minutes)

1. [Sign up](https://dash.cloudflare.com/sign-up) or [log in](https://dash.cloudflare.com/login) to Cloudflare (see step 1 below if you're new).
2. Turn on R2: [Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) › **Add R2 subscription** ($0).
3. Open the **[kit installer](https://wayward-kit-installer.imagepack.workers.dev)**.
4. Press **Make a setup token** there. On the Cloudflare page, under **TTL**, set **End Date** to tomorrow so the token switches itself off. Then **Continue to summary** › **Create Token** › **Copy**.
5. Type a name for your kit (like `hancock-kit`), paste the token, press **Set up my kit**. It makes your picture storage, puts the kit on your account, turns on its address and makes your **owner key**, and shows each step with a ✓.
6. Save the owner key (shown once). You can change it or get a new one any time (see [Your owner key](#your-owner-key)). For the token, delete it now, or leave it and it switches itself off tomorrow. To delete it: [API Tokens](https://dash.cloudflare.com/profile/api-tokens) › *Wayward kit setup* › ⋯ › **Delete**.
7. Open your kit with the link it shows and **publish your pack** (step 6 below).

![The installer, done: every step ticked and the owner key shown](img/i1-installer.jpg)

*How the token is used:* Cloudflare doesn't accept calls straight from web pages, so the installer passes each setup call on to Cloudflare for you. It only passes on the few calls setup needs, keeps nothing and logs nothing; its code is public in this repo (`installer/worker.js`). To update your kit's code later, run the installer again with the same name: your pictures and key stay.

## Without the installer

The same result, done in Cloudflare's dashboard yourself:

| Step | What | Link |
|---|---|---|
| 1 | Sign up and log in to Cloudflare | [Sign up](https://dash.cloudflare.com/sign-up) · [Log in](https://dash.cloudflare.com/login) |
| 2 | Turn on R2 (picture storage) | [Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) |
| 3 | Make a Worker (your kit) | [Create Worker](https://dash.cloudflare.com/?to=/:account/workers-and-pages/create) |
| 4 | Paste the kit code into it | [Kit code](https://gitgud.io/ExTendZone/wayward-crowd-kit/-/raw/main/src/index.js) |
| 5 | Open your kit › **Quick setup** (makes the storage and your owner key) | Your Worker's **Visit** button |
| 6 | Publish your pack | Your kit page |
| 7 | Players add your link in the game | Game › Image packs |

### What you do, and what the kit does for you

| You do (once, in your browser) | The kit does for you |
|---|---|
| Sign up and log in | Makes your picture storage and links it (Quick setup) |
| Turn on R2 | Makes your owner key (Quick setup) |
| Make the Worker | Checks its own setup and shows what's missing, with a fix link |
| Paste the kit code | Checks your pack against the game's rules before publishing |
| Make a setup token (one click, prefilled), paste it (it expires by itself the next day) | Uploads only new or changed pictures, serves them to players, and gives you the `pack.json` link |

Turning on R2 is a $0 checkout that Cloudflare only lets the account owner do, and a Worker can't exist before you make it, so those steps stay yours. Everything happens in your browser: nothing to install and no terminal, on Windows, Mac or Linux. If you already have GitHub, the optional [Deploy button guide](OWNER-GUIDE-DEPLOY-BUTTON.md) is another way.

---

## 1. Sign up and log in to Cloudflare

Do this first: every link in this guide opens **your own** Cloudflare account, so you must be logged in for them to work.

1. Go to [dash.cloudflare.com/sign-up](https://dash.cloudflare.com/sign-up), enter your email and a password, and press **Sign up**. It's free.
2. Open the email Cloudflare sends you and press the link in it to verify your address.
3. Log in at [dash.cloudflare.com/login](https://dash.cloudflare.com/login). You land on **Account home**. Keep this browser tab logged in for the rest of the guide.

![Cloudflare's sign-in page, logged out. New owners press Sign up (top right, or under the Sign in button).](img/n0-sign-in.jpg)

*This is what you see when you're logged out. Shown dark here to match the rest of the guide; on your screen Cloudflare shows this one page light until you log in. New here? Press **Sign up**. Got an account? Fill in Email and Password and press **Sign in** (or use Google, Apple or GitHub if that's how you signed up).*

Already have a Cloudflare account? Just log in and go to step 2.

## 2. Turn on R2

[Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) and press **Add R2 subscription to my account**. It uses your card on file; *Total Due Now* is **$0.00**, and it stays free up to 10 GB of pictures a month. You only do this once per account.

![Turn on R2: $0.00 due](img/n1-turn-on-r2.jpg)


## 3. Make a Worker

[Create Worker](https://dash.cloudflare.com/?to=/:account/workers-and-pages/create) › **Start with Hello World!**. Change the name to something like `hancock-kit`, then press **Deploy**. Your kit's address will be `https://hancock-kit.<your-name>.workers.dev`.

![Worker name typed, Deploy](img/n3-hello-world.jpg)

## 4. Paste the kit code

1. Open the [kit code](https://gitgud.io/ExTendZone/wayward-crowd-kit/-/raw/main/src/index.js) (a plain text page; no account needed). Click on it, press **Ctrl+A**, then **Ctrl+C** (on a Mac: **Cmd+A**, **Cmd+C**).
2. Back on your Worker, press **Edit code** (top right). Click `worker.js` on the left if it isn't open.
3. Click in the code, press **Ctrl+A**, then **Ctrl+V** (Mac: **Cmd+A**, **Cmd+V**). The file now starts with `// Wayward crowd pack kit`.
4. Press **Deploy** (top right). Cloudflare shows *Version saved*.

![Kit code pasted, Deploy](img/n4-paste-code.jpg)

*Note: the kit code is kept up to date by the kit maker, so the text you copy may be newer than what the screenshots show (version number, wording, page layout). That's normal. Always copy from the link above to get the latest.*

## 5. Open your kit and press Quick setup

Press **Visit** on your Worker. Your kit page opens and checks itself (storage isn't there yet, that's fine). At the top is **Quick setup**:

1. Press **Make a setup token**. Cloudflare opens with the token already filled in (name *Wayward kit setup*, two permissions: R2 storage and Workers scripts). Under **TTL**, set **End Date** to tomorrow, then press **Continue to summary** › **Create Token** › **Copy**.
2. Back on your kit page, paste it and press **Set up my kit**. In a few seconds the kit makes your picture bucket (named after your kit, like `hancock-kit-pics`), links it, restarts, and makes your **owner key**.
3. Copy the owner key into your password manager. It's shown only this once, and this browser remembers it.
4. The setup token switches itself off tomorrow. If you skipped the end date, delete it: [API Tokens](https://dash.cloudflare.com/profile/api-tokens) › *Wayward kit setup* › ⋯ › **Delete**. The kit never keeps it either way.

![Quick setup on the kit page](img/q1-quick-setup.jpg)

After that, **Check my kit** should be all green: owner key set, storage works, players load pictures through the kit.

![Check my kit, all green (hancock-kit, tested 6 Dec)](img/h1-kit-green.jpg)

Quick setup didn't work? Do it by hand instead: see **By hand** near the end.


## 6. Publish your pack

On the same page: the owner key is already filled in. Leave Shrink on **WebP 78**, press **Pick pack folder** (the folder with `pack.json` in it), then **Publish**. It checks your pack.json against the game's rules first, shrinks the pictures in your browser, sends only new or changed ones, and shows the link players paste, like:

`https://hancock-kit.<your-name>.workers.dev/packs/custom_hancock/pack.json`

![Published: revision 1, 5 pictures, with the link players paste](img/h2-published.jpg)

## 7. Players add it

In the game: **Image packs** › paste the link into *Or add a pack someone has put online* › **Add**. The game says what it added, and the pack shows under **Installed**.

![The game added the pack: 5 pictures, Boa Hancock is on the New Game list](img/h3-game-added.jpg)

If the pack has a character, she's on the **New Game** list, with her picture loaded from your kit:

![Boa Hancock on the New Game list, from the pack](img/h4-new-game-list.jpg)

---

## Updating your pack

Change pictures or pack.json in your folder, open your kit page, pick the folder, press **Publish**. The revision goes up and only changed pictures are sent. Players re-add the same link to get it.

![Update: revision 2, 0 pictures re-sent](img/5-update.jpg)

## Crowd pictures: let other players draw for your pack (optional)

Nobody's graphics card is used but the drawer's own. Players draw on their PCs with your pack's **preset**, send pictures in, everyone votes, and you pick what goes in.

1. **Make a preset.** In the game: **Mods › Picture Review › Crowd packs › Make a preset**. Pick the workflow and prompt pack you drew Boa Hancock with, add each LoRA's download page, press **Download preset.json**. Put `preset.json` next to `pack.json` in your pack folder and publish again (or press **Upload preset.json** on your kit page). Your pack.json gets one extra line, `"preset": "preset.json"`; the game ignores it.
2. **Open the pack.** Kit page › **4. Crowd** › pick the pack › tick **Take pictures from other people** › Save. Leave **I check each new picture** ticked: then nothing shows until you press **Let through**.
3. **Share the gallery link** shown there (`…/crowd/<your pack>`). It tells players how to help: in the game, **Picture Review › Crowd packs**, paste your pack link, **Load the preset**, draw, then **Send to pack**.
4. **Say what you want.** In **4. Crowd**, **What you want drawn**: one picture key a line, or the start of one (like `task-serving__outfit-modest`). **How to help**: what you're after and what gets thrown out. Both show on the gallery and in Guidepost, with how many each wanted key already has.
5. **Sort what comes in.** Each picture has **Let through**, **Set aside** (kept for later, only you see it), **Bad…** (with a note the sender sees), **Throw out**, and **Note and prompt** (your note, and the prompt kept with that picture). Senders see each picture's state and your note in Guidepost.
6. **Pick the winners.** In **4. Crowd**: **Add to pack** under one picture (it replaces that key's picture), **Add as a variant** (it gets the next free `__v-N`, so the old one stays), or **Add the winners** (each picture key's best one, when it has enough more keeps than discards). Each add is a new revision; players get it from the same link, and the drawer's name goes in the pack's credits. Crowd pictures stay in the pack when you publish your folder again.

![The public gallery: keep or discard](img/c1-gallery.png)
![Your crowd box: waiting pictures, votes, people](img/c2-owner-crowd.png)

**What stops abuse:** only WebP, PNG or JPEG up to 1.9 MB; only picture keys of your pack's character; a daily limit per name (you set it) and per connection; at most 5 new names a day from one connection (you can change it: raise it while you test your own kit); a cap on pictures waiting; your check before anything shows; **Block** throws out everything of that name not yet in the pack; one vote per connection per picture. The inbox sits in a bucket folder with a random name, so your bucket's public address can't show it. Your owner key is never sent to players.

## Your owner key

- **Change it:** kit page › **Your owner key** › **Change my owner key**. You get a new key once; the old one stops working.
- **Lost it, the easy way:** [Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) › your `<name>-pics` bucket › delete `kit-owner.json` › run the [installer](https://wayward-kit-installer.imagepack.workers.dev) again with the same kit name and a new setup token. It makes a new key and keeps your pictures.
- **Lost it, by hand:** [Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) › your bucket › delete `kit-owner.json` › open your kit page (it makes a new `kit-claim-code.txt`) › type the new claim code › **Make my owner key**.
- **Your own password instead:** your kit page's **Open this Worker's Settings** link, or [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) › your Worker › Settings › Variables and secrets › **+ Add variable** › Type **Secret**, name `OWNER_KEY` › Deploy. It replaces the made key.

## Sharing on forums

The link is for **playing**: the game reads it live. For forums such as F95zone, also share a normal zip of your pack folder on a host the forum allows (for example Mega or Gofile), with this link beside it.

## What it costs (almost always nothing)

Checked against Cloudflare's pricing pages on 7 Dec 2026. Prices can change, so the links are below.

**Free every month:**

| | Free amount | Past the free amount |
|---|---|---|
| R2 storage (your pictures) | 10 GB | $0.015 per GB a month (an extra 10 GB is $0.15) |
| R2 writes (each picture you publish) | 1 million | $4.50 per million |
| R2 reads (each picture a player loads) | 10 million | $0.36 per million |
| R2 downloads (bandwidth) | free, no limit | free |
| Worker requests (the kit page and picture links) | 100,000 a day | the Worker stops for the day (error 1027); it isn't charged |

Sources: [R2 pricing](https://developers.cloudflare.com/r2/pricing/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/).

**Workers and R2 behave differently when you go over:**
- **Workers on the free plan never charge.** Past 100,000 requests in a day the kit stops answering until midnight UTC, then works again. You'd only pay if you chose the Workers Paid plan yourself ($5 a month, 10 million requests).
- **R2 does charge past its free amount.** Turning on R2 puts a card on file, and anything over the free amount is billed to it at the end of the month. That's why it's worth setting the alert below.

**How you could go over (unlikely):**
- **Storage:** about 10 GB of pictures. Shrunk to WebP, a 30,000-picture pack is about 1.5 GB, so you'd need several huge packs or full-size PNGs. Even 20 GB costs $0.15 a month.
- **Reads:** 10 million picture loads in a month, about 330,000 a day. Before that, the 100,000-a-day Worker limit stops picture links that go through the kit, so a normal kit can't reach it. Only a public r2.dev address (By hand, if you added one) skips that limit.
- **Writes:** 1 million publishes of new or changed pictures in a month. Re-publishing skips pictures that didn't change.
- **Bots or a hugely popular pack:** the realistic way to hit the daily Worker limit. The kit just pauses for the rest of the day.

**Why it stays small: caching.**
- **The game keeps what it downloads.** With the game's helper running, each online picture is downloaded once and kept on the player's computer (up to 2 GB, oldest removed first), and it works offline after that. A player who sees the same picture a hundred times costs you one read. On a phone or the web version there's no helper, so the browser's own cache does this job.
- **The kit marks pictures as never-changing** (`Cache-Control: immutable`, one year), so browsers don't ask again. A changed picture gets a new name, so players still get updates.
- **Cloudflare's edge cache works fully only on your own domain.** On a workers.dev address, each new player's first load of a picture comes from storage. That's fine for a normal pack. If a pack gets really busy, put the kit on a domain you own (Worker › Settings › Domains & Routes).

Why an end date and not a link that sets it for you: Cloudflare's prefilled token links can fill in only the name and permissions, not the expiry ([token template docs](https://developers.cloudflare.com/fundamentals/api/how-to/account-owned-token-template/)). So picking the date is one click on the form.

**Keep an eye on it (about 2 minutes, once):**
1. Get an email before you're charged anything: [Billing](https://dash.cloudflare.com/?to=/:account/billing) › **Billable Usage** › **Create budget alert**, set to $1.
2. See your storage and reads: [R2 overview](https://dash.cloudflare.com/?to=/:account/r2/overview).
3. See your Worker requests per day: [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) › your kit › **Metrics**.

## By hand (if Quick setup doesn't work)

The same three things Quick setup does, done in Cloudflare's dashboard.

### A. Make a bucket

[Create bucket](https://dash.cloudflare.com/?to=/:account/r2/new). Type a name, for example `hancock-pictures` (lowercase, dashes ok). Leave everything else as it is and press **Create bucket**.

![Bucket name typed, Create bucket](img/n2-create-bucket.jpg)

### B. Link the bucket

Open [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) › your Worker (if you're not already on it) › **Settings** › **Bindings** › **+ Add binding** › **R2 bucket** › **Add Binding**. Variable name: `PICS` (capitals, exactly). R2 bucket: pick yours. Press **Deploy**.

![Add binding › R2 bucket › Add Binding](img/n5a-pick-r2-bucket.jpg)

When it's done, Bindings shows **R2 bucket · PICS · your bucket**:

![Bindings: R2 bucket, PICS, your bucket](img/n5-link-storage.jpg)

### C. Make your owner key with the claim code

Press **Visit** on your Worker. Your kit page opens and checks itself.

So that only you can claim your kit, it first asks for a **claim code** that only you can see, because it sits in your own bucket:

1. [Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) › your bucket. You'll see a file named `kit-claim-code.txt` (the kit made it when you opened the page).
2. Click it › **Download**, and open it. It holds a code like `K7QP-M2XD-9RTA-HW3B`.
3. Back on your kit page, type the code in the **Claim code** box and press **Make my owner key**.

It shows a long random key once, and this browser remembers it. Copy it into your password manager. The claim code is used up and deleted.

![Make my owner key](img/n6-make-owner-key.jpg)

After that, **Check my kit** should be all green: owner key set, storage works, players load pictures through the kit.

## If something goes wrong

| What you see | What to do |
|---|---|
| A link in this guide opens a login page | Log in first (step 1), then press the link again |
| ✗ The Worker cannot write to its picture storage | Step 2 (R2 on), then step 5 (Quick setup), or *By hand* A and B (binding named exactly `PICS`) |
| ✗ No owner key yet | Step 5 (Quick setup), or *By hand* C |
| Quick setup: *token is for a different Cloudflare account* | Log in to the account the kit runs on, make the token again |
| Quick setup: *R2 isn't turned on yet* | Step 2, then press Set up my kit again |
| Publish says *Fix before publishing* | Read the line under it; usually a picture listed in pack.json is missing from the folder, or pack.json wasn't made by the game |
| Game: *her description is from a version of the game this one cannot read* | Use the pack.json the game made; don't write it by hand |
| Busy pack feels slow | Optional: [Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) › your bucket › Settings › Public Development URL › Allow, add a CORS rule, paste the address on the kit page |

## Remove everything

[Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) › your Worker › Settings › Delete. [R2](https://dash.cloudflare.com/?to=/:account/r2/overview) › your bucket › empty it › Settings › Delete. Optional: [Billing › Subscriptions](https://dash.cloudflare.com/?to=/:account/billing/subscriptions) › cancel the R2 subscription. Players who added your link lose its pictures; their saves are untouched.

---

*Prefer one button instead? See [OWNER-GUIDE-DEPLOY-BUTTON.md](OWNER-GUIDE-DEPLOY-BUTTON.md) (needs a GitHub account).*
