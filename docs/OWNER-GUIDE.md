# Owner guide: put your pack online, free, no GitHub

For pack makers who want players to add their pack with one link. Everything runs on **your own** free Cloudflare account, in your web browser. You install nothing and need no GitHub.

Tested for real on 6 December 2026, with Cloudflare's dark theme. The examples use Boa Hancock's pack; use your own names.

**You need:** an email address, a card on file at Cloudflare (R2 asks for one, but it's **$0** up to 10 GB a month), and your pack folder with its `pack.json`.

**Time:** about 10 minutes, once (plus checking your email). After that, updating is: pick folder › Publish.

| Step | What | Link |
|---|---|---|
| 1 | Sign up and log in to Cloudflare | [Sign up](https://dash.cloudflare.com/sign-up) · [Log in](https://dash.cloudflare.com/login) |
| 2 | Turn on R2 (picture storage) | [Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) |
| 3 | Make a bucket for your pictures | [Create bucket](https://dash.cloudflare.com/?to=/:account/r2/new) |
| 4 | Make a Worker (your kit) | [Create Worker](https://dash.cloudflare.com/?to=/:account/workers-and-pages/create) |
| 5 | Paste the kit code into it | [Kit code](https://gitgud.io/ExTendZone/wayward-crowd-kit/-/raw/main/src/index.js) |
| 6 | Link the bucket to the Worker | [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) › your Worker › Settings › Bindings |
| 7 | Open your kit, make your owner key | Your Worker's **Visit** button |
| 8 | Publish your pack | Your kit page |
| 9 | Players add your link in the game | Game › Image packs |

### What you do, and what the kit does for you

| You do (once, by hand) | The kit does for you (every time) |
|---|---|
| Sign up and log in | Checks its own setup and shows what's missing, with a fix link |
| Turn on R2 | Makes your owner key |
| Make the bucket | Checks your pack against the game's rules before publishing |
| Make the Worker | Uploads only new or changed pictures |
| Paste the kit code | Serves your pictures to players (no public bucket or extra settings) |
| Link the bucket as `PICS` | Gives you the `pack.json` link to share |

**Why the left side can't be automated:**

- Turning on R2 is a $0 checkout, and Cloudflare only lets the account owner do it.
- A Worker can't make its own bucket or link one to itself. That would need a Cloudflare API token: more steps and a secret to keep safe.
- Steps 3 to 6 **can** be done for you, with no GitHub: see **Faster route: easy setup** just below. It needs Node.js installed on your computer.
- If you already have GitHub, the [Deploy button guide](OWNER-GUIDE-DEPLOY-BUTTON.md) also does steps 3 to 6.

Each by-hand step is one screen, with a direct link below.

### Faster route: easy setup (no GitHub, needs Node.js)

*Tested for real on 6 Dec 2026 (Windows, Node 24): it made `hancock-kit` and the bucket `hancock-kit-pics`, the Boa Hancock test pack published (5 pictures), and the game added it.*

Does steps 3 to 6 for you: makes your Worker, makes your picture bucket and links it as `PICS`.

1. Do steps 1 and 2 below (sign up, turn on R2).
2. Install **Node.js** (the LTS version) from [nodejs.org](https://nodejs.org). Once only.
3. Download the kit: [wayward-crowd-kit zip](https://gitgud.io/ExTendZone/wayward-crowd-kit/-/archive/main/wayward-crowd-kit-main.zip) (no account needed). Unzip it.
4. Start the setup for your computer:
   - **Windows:** double-click **setup-windows.bat**. If Windows says *Windows protected your PC*, press **More info › Run anyway**.
   - **Mac:** right-click **setup-mac.command › Open**, then **Open** again (the first time only; Mac blocks double-click on files from the internet).
   - **Linux:** in a terminal in the unzipped folder, run `./setup-linux.sh`.
5. Type a name for your kit, like `hancock-kit`, and press Enter.
6. Your browser opens a Cloudflare page: press **Allow**.
7. Wait about a minute. It makes a bucket named after your kit (like `hancock-kit-pics`), makes your owner key, and ends with `Your kit: https://hancock-kit.<your-name>.workers.dev` and **YOUR OWNER KEY**.
8. **Save the key now** (a password manager is best). It's shown only this once.
9. Go to step 8 below (publish).

To update the kit code later, download the zip again and run setup with the same name. It's safe to repeat.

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

## 3. Make a bucket

[Create bucket](https://dash.cloudflare.com/?to=/:account/r2/new). Type a name, for example `hancock-pictures` (lowercase, dashes ok). Leave everything else as it is and press **Create bucket**.

![Bucket name typed, Create bucket](img/n2-create-bucket.jpg)

## 4. Make a Worker

[Create Worker](https://dash.cloudflare.com/?to=/:account/workers-and-pages/create) › **Start with Hello World!**. Change the name to something like `hancock-kit`, then press **Deploy**. Your kit's address will be `https://hancock-kit.<your-name>.workers.dev`.

![Worker name typed, Deploy](img/n3-hello-world.jpg)

## 5. Paste the kit code

1. Open the [kit code](https://gitgud.io/ExTendZone/wayward-crowd-kit/-/raw/main/src/index.js) (a plain text page; no account needed). Click on it, press **Ctrl+A**, then **Ctrl+C**.
2. Back on your Worker, press **Edit code** (top right). Click `worker.js` on the left if it isn't open.
3. Click in the code, press **Ctrl+A**, then **Ctrl+V**. The file now starts with `// Wayward crowd pack kit`.
4. Press **Deploy** (top right). Cloudflare shows *Version saved*.

![Kit code pasted, Deploy](img/n4-paste-code.jpg)

*Note: the kit code is kept up to date by the kit maker, so the text you copy may be newer than what the screenshots show (version number, wording, page layout). That's normal. Always copy from the link above to get the latest.*

## 6. Link the bucket

Open [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) › your Worker (if you're not already on it) › **Settings** › **Bindings** › **+ Add binding** › **R2 bucket** › **Add Binding**. Variable name: `PICS` (capitals, exactly). R2 bucket: pick yours. Press **Deploy**.

![Add binding › R2 bucket › Add Binding](img/n5a-pick-r2-bucket.jpg)

When it's done, Bindings shows **R2 bucket · PICS · your bucket**:

![Bindings: R2 bucket, PICS, your bucket](img/n5-link-storage.jpg)

## 7. Open your kit and make your owner key

Press **Visit** on your Worker. Your kit page opens and checks itself.

So that only you can claim your kit, it first asks for a **claim code** that only you can see, because it sits in your own bucket:

1. [Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) › your bucket. You'll see a file named `kit-claim-code.txt` (the kit made it when you opened the page).
2. Click it › **Download**, and open it. It holds a code like `K7QP-M2XD-9RTA-HW3B`.
3. Back on your kit page, type the code in the **Claim code** box and press **Make my owner key**.

It shows a long random key once, and this browser remembers it. Copy it into your password manager. The claim code is used up and deleted.

![Make my owner key](img/n6-make-owner-key.jpg)

After that, **Check my kit** should be all green: owner key set, storage works, players load pictures through the kit.

![Check my kit, all green (hancock-kit, tested 6 Dec)](img/h1-kit-green.jpg)

## 8. Publish your pack

On the same page: the owner key is already filled in. Leave Shrink on **WebP 78**, press **Pick pack folder** (the folder with `pack.json` in it), then **Publish**. It checks your pack.json against the game's rules first, shrinks the pictures in your browser, sends only new or changed ones, and shows the link players paste, like:

`https://hancock-kit.<your-name>.workers.dev/packs/custom_hancock/pack.json`

![Published: revision 1, 5 pictures, with the link players paste](img/h2-published.jpg)

## 9. Players add it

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
4. **Pick the winners.** In **4. Crowd**: **Add to pack** under one picture, or **Add the winners** (each picture key's best one, when it has enough more keeps than discards). Each add is a new revision; players get it from the same link, and the drawer's name goes in the pack's credits. Crowd pictures stay in the pack when you publish your folder again.

![The public gallery: keep or discard](img/c1-gallery.png)
![Your crowd box: waiting pictures, votes, people](img/c2-owner-crowd.png)

**What stops abuse:** only WebP, PNG or JPEG up to 1.9 MB; only picture keys of your pack's character; a daily limit per name (you set it) and per connection; a cap on pictures waiting; your check before anything shows; **Block** throws out everything of that name not yet in the pack; one vote per connection per picture. The inbox sits in a bucket folder with a random name, so your bucket's public address can't show it. Your owner key is never sent to players.

## Your owner key

- **Change it:** kit page › **Your owner key** › **Change my owner key**. You get a new key once; the old one stops working.
- **Lost it:** [Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) › your bucket › delete `kit-owner.json` › open your kit page (it makes a new `kit-claim-code.txt`) › type the new claim code › **Make my owner key**.
- **Your own password instead:** your kit page's **Open this Worker's Settings** link, or [Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) › your Worker › Settings › Variables and secrets › **+ Add variable** › Type **Secret**, name `OWNER_KEY` › Deploy. It replaces the made key.

## Sharing on forums

The link is for **playing**: the game reads it live. For forums such as F95zone, also share a normal zip of your pack folder on a host the forum allows (for example Mega or Gofile), with this link beside it.

## If something goes wrong

| What you see | What to do |
|---|---|
| A link in this guide opens a login page | Log in first (step 1), then press the link again |
| ✗ The Worker cannot write to its picture storage | Step 2 (R2 on) and step 6 (binding named exactly `PICS`) |
| ✗ No owner key yet | Step 7 |
| Publish says *Fix before publishing* | Read the line under it; usually a picture listed in pack.json is missing from the folder, or pack.json wasn't made by the game |
| Game: *her description is from a version of the game this one cannot read* | Use the pack.json the game made; don't write it by hand |
| Busy pack feels slow | Optional: [Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) › your bucket › Settings › Public Development URL › Allow, add a CORS rule, paste the address on the kit page |

## Remove everything

[Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) › your Worker › Settings › Delete. [R2](https://dash.cloudflare.com/?to=/:account/r2/overview) › your bucket › empty it › Settings › Delete. Optional: [Billing › Subscriptions](https://dash.cloudflare.com/?to=/:account/billing/subscriptions) › cancel the R2 subscription. Players who added your link lose its pictures; their saves are untouched.

---

*Prefer one button instead? See [OWNER-GUIDE-DEPLOY-BUTTON.md](OWNER-GUIDE-DEPLOY-BUTTON.md) (needs a GitHub account).*
