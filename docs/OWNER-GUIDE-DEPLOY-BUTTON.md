# Owner guide, Deploy button route (needs GitHub)

*Most owners should use the [no-GitHub guide](OWNER-GUIDE.md) instead.*

For pack makers who want players to add their pack by a link. Everything runs on **your own** free Cloudflare account. Tested for real on 6 Dec 2026, start to finish, with the game adding the pack. Screenshots are from that test.

What you need: a Cloudflare account (free), a GitHub account (free, only for the Deploy button), a card on file at Cloudflare (R2 needs one even though it costs $0 within 10 GB), and your pack folder with its `pack.json`.

About 10 minutes, once. After that, publishing an update is pick folder › Publish.

## 1. Turn on R2 first

Cloudflare dashboard › **R2 Object Storage** › **Add R2 subscription**. It uses your card on file and costs **$0** while you stay under 10 GB a month.

Do this before step 2. If you skip it, the first build fails with "bucket not found"; turn R2 on, then press **Retry build** in your Worker's Deployments.

## 2. Press Deploy

Press the **Deploy to Cloudflare** button in the [README](../README.md). On the form:

- Connect GitHub when asked (Cloudflare makes a copy of this kit in your GitHub; tick **Create private Git repository** if you want it private).
- If R2 is not on yet the form says *"uses R2 which is only available with an R2 subscription"*: go back to step 1.
- Press **Deploy**.

![Deploy form](img/1-deploy-form.jpg)

The deploy runs [scripts/setup-bucket.mjs](../scripts/setup-bucket.mjs) by itself: it creates your picture storage `wayward-crowd-pictures`, turns on its free public address, adds a read-only CORS rule so the game may read it, and a rule that deletes unfinished uploads after 30 days. Nothing to click.

## 3. Set your owner password

Your Worker › **Settings** › **Runtime variables and secrets** › **+ Add variable** › Type **Secret**, name `OWNER_KEY`, value: a password of 12+ characters only you know › **Deploy**.

![Where to add the password](img/2-owner-password.jpg)

(If the Deploy form already asked you for `OWNER_KEY`, skip this.)

## 4. Open your kit and check it

Open your Worker's address (`https://wayward-crowd-kit.<your-name>.workers.dev`, the **Visit** button). It checks everything by itself. All lines should be green. Anything red says exactly what to press and links straight to that page in your Cloudflare.

![Check my kit, all green](img/3-check-my-kit.jpg)

## 5. Publish your pack

On the same page: type your owner password, **Pick pack folder** (the folder with `pack.json` in it), leave Shrink on **WebP 78**, press **Publish**.

It shrinks the pictures in your browser, sends only new or changed ones, and gives you the link players paste.

![Published](img/4-published.jpg)

## 6. Players add it

In the game: **Image packs** › paste the link (ends in `/pack.json`) › **Add**. The pack shows under Installed.

## Updating

Change pictures or pack.json in your folder, then pick it and press Publish again. The revision goes up and only changed pictures are sent (in the test: revision 2, 0 new pictures). Players re-add the link to pick it up.

![Update, 0 pictures re-sent](img/5-update.jpg)

## If something goes wrong

| What you see | What to do |
|---|---|
| Build failed: bucket not found | Step 1, then **Retry build** |
| No owner password yet | Step 3 |
| Game says *her description is from a version of the game this one cannot read* | The `wife` part of pack.json was not made by the game. Use the pack.json the game's own Share or pack tools made, don't write it by hand. |
| Game says it found pack.json but not its pictures | Publish again; check every picture in pack.json is in the folder |

## Remove everything

Workers & Pages › `wayward-crowd-kit` › Settings › Delete. R2 › `wayward-crowd-pictures` › empty it, then Settings › Delete. GitHub › your copy › Settings › Delete. Optional: GitHub › Settings › Applications › Cloudflare › Uninstall, and Billing › R2 subscription › Cancel.
