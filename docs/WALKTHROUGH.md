# Walkthrough: every feature, tested live

Every step here was run for real on 7 Dec 2026 on a test kit, `hancock-kit-3`, made by the [installer](https://wayward-kit-installer.imagepack.workers.dev). The game steps used the 2026-12-06 dev release. The screenshots are real and in dark mode. Owner keys and claim codes are blacked out, and no account details show. The example pack is the Boa Hancock sample pack (*Kit Demo*, 5 pictures).

Everything happens in the browser. There's nothing to install and no terminal.

| # | Feature | Result |
|---|---|---|
| 1 | Installer makes the kit (bucket, Worker, address, owner key) | ✓ |
| 2 | Kit page and its check | ✓ all green |
| 3 | Lost owner key: reset and claim a new one | ✓ |
| 4 | Publish a pack | ✓ 5 new pictures |
| 5 | Publish again, nothing changed | ✓ 0 sent |
| 6 | Update one picture | ✓ 1 sent |
| 7 | Players add it in the game | ✓ Boa Hancock on the New Game list |
| 8 | Change the owner key | ✓ old key refused |
| 9 | Wrong key or no key | ✓ refused |
| 10 | Caching headers | ✓ pack.json never cached, pictures cached a year |
| 11–16 | Crowd features (kit 0.5.0, PR 7, not merged yet) | ✓ with one bug being fixed |

---

## 1. Make your kit with the installer

1. Open the [installer](https://wayward-kit-installer.imagepack.workers.dev). Sign up or log in to Cloudflare, then **Open R2** › **Add R2 subscription** ($0 checkout).
2. Press **Make a setup token**. On the Cloudflare page, under **TTL**, set **End Date** to tomorrow. Then **Continue to summary** › **Create Token** › **Copy**.
3. Back on the installer, type a kit name (like `hancock-kit`), paste the token and press **Set up my kit**.
4. Save the owner key it shows, using **Copy** and then your password manager. It's shown once. Then delete the token, or leave it to expire tomorrow.

The installer made `hancock-kit-3-pics` and `hancock-kit-3`, turned on `hancock-kit-3.imagepack.workers.dev` and made the owner key.

![Installer page](img/i1-installer.jpg)

## 2. Your kit page

Open `https://<your-kit-name>.<your-subdomain>.workers.dev`. The check runs by itself: owner key set, picture storage works, players load pictures through the kit.

![Kit page, all green](img/live/k2-kit-check.png)

## 3. Lost your owner key

1. [Open R2](https://dash.cloudflare.com/?to=/:account/r2/overview) › your `<name>-pics` bucket › delete `kit-owner.json`.
2. Easiest: run the [installer](https://wayward-kit-installer.imagepack.workers.dev) again with the same name and a new token. It makes a new key and keeps your pictures.
3. Or by hand: open your kit page. It shows **No owner key yet** and makes `kit-claim-code.txt` in the bucket. Open that file in R2, type the code into the claim box and press **Make my owner key**. The code is deleted once it's used.

![No owner key yet](img/live/k3-lost-key.png)
![New key made](img/live/k4-key-made.png)

## 4. Publish your pack

1. On the kit page, paste your owner key in the **Owner key** box. The browser remembers it.
2. Pick your pack folder (the one with `pack.json`) and press **Publish**.
3. It says *Revision 1 is online (5 pictures, 5 new)* and shows the `pack.json` link to share.

![Published](img/live/k5-published.png)

## 5. Publish again

Press **Publish** any time. Only new or changed pictures are sent, so an unchanged pack sends nothing (*0 new*).

![Republish, 0 new](img/live/k6-republish.png)

## 6. Update a picture

Change or add pictures in your folder and publish. Only the changed ones go up (*1 new*). Players get the new revision from the same link. Pictures are stored by content, so copying in a picture the kit already has counts as 0 new.

![Update, 1 new](img/live/k7-update.png)

## 7. Players add it in the game

In the game: **Image packs** › paste the `pack.json` link › **Add**.

The 12-06 game said *Added Kit Demo: 5 pictures. Boa Hancock is on the New Game list.* and listed her "from the pack 'Kit Demo'". The test pack's picture is a plain orange placeholder on purpose.

![Added in game](img/live/k8-game-added.png)
![New Game list](img/live/k9-new-game.png)

## 8. Change your owner key

Kit page › **Your owner key** › **Change my owner key**. The new key is shown once. Copy it. The old key stops working right away (tested: 401).

![Key changed](img/live/k10-key-changed.png)

## 9. Wrong key

A wrong key or no key is refused, and nothing changes. The check stays green.

![Check green](img/live/k11-check-green.png)

## 10. Caching (why it stays free)

- `pack.json`: `Cache-Control: no-cache` and `Access-Control-Allow-Origin: *`. The game always gets the latest revision.
- Pictures: `public, max-age=31536000, immutable`. The browser keeps them for a year, and the game's helper keeps each one after its first download. A changed picture gets a new name, so updates still arrive.

See [What it costs](OWNER-GUIDE.md#what-it-costs-almost-always-nothing).

---

## Crowd features (kit 0.5.0, PR 7, not merged yet)

These were tested by putting the `crowd-gallery` branch on the test kit. They aren't in the installer's kit until PR 7 is merged.

### 11. A preset with your pack
Put `preset.json` next to `pack.json` and publish. The page says *with preset.json*. `pack.json` gets `"preset": "preset.json"`, and the preset is served beside it.

![Preset published](img/live/c1-preset.png)

### 12. Take pictures from players
Kit page › **4. Crowd** › pick the pack › tick **Take pictures** › **Save**. It shows your gallery link, `/crowd/<pack>`.

![Crowd settings](img/live/c2-crowd-on.png)
![Public gallery](img/live/c3-gallery.png)

### 13. Check what people send
In the owner box: **Let through** (into the gallery for votes), **Throw out**, or **Block** a name. Block throws out what's waiting from that name and stops it sending ("The pack owner turned off sending for this name.").

![Inbox](img/live/c4-inbox.png)
![Let through](img/live/c5-let-through.png)

### 14. Add the winners
**Add the winners** puts the voted-up pictures into the pack as a new revision, with credits.

![Winners added](img/live/c6-add-winners.png)
![Blocked](img/live/c7-block.png)

### 15. Limits
Each name can send 20 a day, each connection 40, and each connection can join 5 names a day. Votes count once per connection.

### 16. Privacy
Without the owner key, nothing in the crowd folder can be reached. The crowd folder, owner files, path tricks and thrown-out pictures all return 404. The public gallery doesn't show the folder name or anyone's secret.

**Known bug, being fixed in PR 7:** the owner buttons take 5 to 15 seconds and show nothing meanwhile. Wait for *Done.* before leaving the page. If you leave early, the action can be left half-done, and the same picture can be added twice.

**In the game:** the 12-06 build adds the pack fine (*Added Kit Demo: 7 pictures…*) but has no **Crowd packs** screen yet. Sending and voting from inside the game comes with Guidepost PR 38.

![Game, 12-06](img/live/c9-game-1206.png)
