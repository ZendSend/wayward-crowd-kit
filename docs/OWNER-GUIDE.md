# Owner guide: put your pack online, free, no GitHub

For pack makers who want players to add their pack with one link. Everything runs on **your own** free Cloudflare account, in your web browser. You install nothing and need no GitHub.

Tested for real on 6 December 2026. The screenshots are from that test; your names will differ.

**You need:** a free Cloudflare account ([sign up](https://dash.cloudflare.com/sign-up)), a card on file at Cloudflare (R2 asks for one, but it's **$0** up to 10 GB a month), and your pack folder with its `pack.json`.

**Time:** about 10 minutes, once. After that, updating is: pick folder › Publish.

| Step | What | Link |
|---|---|---|
| 1 | Turn on R2 (picture storage) | [Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) |
| 2 | Make a bucket for your pictures | [Create bucket](https://dash.cloudflare.com/?to=/:account/r2/new) |
| 3 | Make a Worker (your kit) | [Create Worker](https://dash.cloudflare.com/?to=/:account/workers-and-pages/create) |
| 4 | Paste the kit code into it | [Kit code](https://raw.githubusercontent.com/ZendSend/wayward-crowd-kit/main/src/index.js) |
| 5 | Link the bucket to the Worker | Worker › Settings › Bindings |
| 6 | Open your kit, make your owner key | Your Worker's **Visit** button |
| 7 | Publish your pack | Your kit page |
| 8 | Players add your link in the game | Game › Image packs |

---

## 1. Turn on R2

[Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) and press **Add R2 subscription to my account**. It uses your card on file; *Total Due Now* is **$0.00**, and it stays free up to 10 GB of pictures a month. You only do this once per account.

![Turn on R2: $0.00 due](img/n1-turn-on-r2.jpg)

## 2. Make a bucket

[Create bucket](https://dash.cloudflare.com/?to=/:account/r2/new). Type a name, for example `julia-pictures` (lowercase, dashes ok). Leave everything else as it is and press **Create bucket**.

![Bucket name typed, Create bucket](img/n2-create-bucket.jpg)

## 3. Make a Worker

[Create Worker](https://dash.cloudflare.com/?to=/:account/workers-and-pages/create) › **Start with Hello World!**. Change the name to something like `julia-kit`, then press **Deploy**. Your kit's address will be `https://julia-kit.<your-name>.workers.dev`.

![Worker name typed, Deploy](img/n3-hello-world.jpg)

## 4. Paste the kit code

1. Open the [kit code](https://raw.githubusercontent.com/ZendSend/wayward-crowd-kit/main/src/index.js) (a plain text page; no GitHub account needed). Click on it, press **Ctrl+A**, then **Ctrl+C**.
2. Back on your Worker, press **Edit code** (top right). Click `worker.js` on the left if it isn't open.
3. Click in the code, press **Ctrl+A**, then **Ctrl+V**. The file now starts with `// Wayward crowd pack kit`.
4. Press **Deploy** (top right). Cloudflare shows *Version saved*.

![Kit code pasted, Deploy](img/n4-paste-code.jpg)

## 5. Link the bucket

On your Worker: **Settings** › **Bindings** › **+ Add binding** › **R2 bucket** › **Add Binding**. Variable name: `PICS` (capitals, exactly). R2 bucket: pick yours. Press **Deploy**.

![Variable name PICS, bucket picked, Deploy](img/n5-link-storage.jpg)

## 6. Open your kit and make your owner key

Press **Visit** on your Worker. Your kit page opens and checks itself. Press **Make my owner key**. It shows a long random key once and this browser remembers it. Copy it into your password manager.

![Make my owner key](img/n6-make-owner-key.jpg)

After that, **Check my kit** should be all green: owner key set, storage works, players load pictures through the kit.

## 7. Publish your pack

On the same page: the owner key is already filled in. Leave Shrink on **WebP 78**, press **Pick pack folder** (the folder with `pack.json` in it), then **Publish**. It checks your pack.json against the game's rules first, shrinks the pictures in your browser, sends only new or changed ones, and shows the link players paste, like:

`https://julia-kit.<your-name>.workers.dev/packs/custom_julia/pack.json`

![Published, with the link players paste](img/4-published.jpg)

## 8. Players add it

In the game: **Image packs** › paste the link › **Add**. The pack shows under Installed.

---

## Updating your pack

Change pictures or pack.json in your folder, open your kit page, pick the folder, press **Publish**. The revision goes up and only changed pictures are sent. Players re-add the same link to get it.

![Update: revision 2, 0 pictures re-sent](img/5-update.jpg)

## Your owner key

- **Change it:** kit page › **Your owner key** › **Change my owner key**. You get a new key once; the old one stops working.
- **Lost it:** [Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) › your bucket › delete `kit-owner.json` › open your kit page › **Make my owner key**.
- **Your own password instead:** Worker › Settings › Variables and secrets › **+ Add variable** › Type **Secret**, name `OWNER_KEY` › Deploy. It replaces the made key.

## Sharing on forums

The link is for **playing**: the game reads it live. For forums such as F95zone, also share a normal zip of your pack folder on a host the forum allows (for example Mega or Gofile), with this link beside it.

## If something goes wrong

| What you see | What to do |
|---|---|
| ✗ The Worker cannot write to its picture storage | Step 1 (R2 on) and step 5 (binding named exactly `PICS`) |
| ✗ No owner key yet | Step 6 |
| Publish says *Fix before publishing* | Read the line under it; usually a picture listed in pack.json is missing from the folder, or pack.json wasn't made by the game |
| Game: *her description is from a version of the game this one cannot read* | Use the pack.json the game made; don't write it by hand |
| Busy pack feels slow | Optional: bucket › Settings › Public Development URL › Allow, add a CORS rule, paste the address on the kit page |

## Remove everything

[Workers & Pages](https://dash.cloudflare.com/?to=/:account/workers-and-pages) › your Worker › Settings › Delete. [R2](https://dash.cloudflare.com/?to=/:account/r2/overview) › your bucket › empty it › Settings › Delete. Optional: Billing › cancel the R2 subscription. Players who added your link lose its pictures; their saves are untouched.

---

*Prefer one button instead? See [OWNER-GUIDE-DEPLOY-BUTTON.md](OWNER-GUIDE-DEPLOY-BUTTON.md) (needs a GitHub account).*
