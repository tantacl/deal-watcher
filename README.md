<p align="center"><img src="public/icons/icon-192.png" width="96" alt="A maroon pixel octopus in five colorful running shoes"></p>
<h1 align="center">Shoe Deal Watcher</h1>

Watches US running stores for specific shoes in specific sizes, and alerts you when one meets your maximum price, your minimum discount, or both.

**Open it:** https://tantacl.github.io/deal-watcher/

## How it works

Everything runs on GitHub. No PC, server, AI service or paid subscription is involved.

| Part | Where it lives |
| --- | --- |
| The page | This repository, published with GitHub Pages |
| Your watches, filters and latest prices | A private repository, `deal-watcher-data` |
| The checks | GitHub Actions in the private repository, daily about 8:07 AM and 8:07 PM Eastern |
| Alerts | An issue in the private repository, which GitHub emails to you |

Each check reads the stores, compares every color in your size with your watches, confirms the price and stock once more, and then sends the alert. You hear about a shoe again only if its price drops further, or after 30 days.

Stores: Altra, Fleet Feet, Fit2Run, Heartbreak Hill Running Company, Luke’s Locker, Portland Running Company, Runners Plus and Running Warehouse. eBay and StockX join once their keys are added.

## Using a new device

Open the page and follow its three steps to create a GitHub access token. The token can reach only the private repository and is stored only in that browser. On Android, choose **Add to Home screen** in Chrome’s menu to install it like an app.

## Adding eBay and StockX

When your developer accounts are approved, double-click **Connect eBay** or **Connect StockX** in this folder on your PC. The keys are tested, then stored as encrypted secrets of the private repository. eBay counts only new, Buy It Now listings with Authenticity Guarantee.

Without the PC, add the secrets by hand in the private repository under **Settings > Secrets and variables > Actions**: `EBAY_ID`, `EBAY_SECRET`, and for StockX `STOCKX_ID`, `STOCKX_SECRET`, `STOCKX_KEY`, `STOCKX_REFRESH`.

## If something stops working

- **No alerts:** use **Send a Test Alert** in the page’s Settings. If nothing arrives, look at your [GitHub notification settings](https://github.com/settings/notifications).
- **“The latest check is late”:** open **See Recent Checks** in Settings. A red run shows what went wrong; **Re-run jobs** tries again.
- **The page asks for a token again:** the old one expired. Create a new one with the link on the page.
- **One store can’t be checked:** the others carry on, and that store is tried again at the next check.

## Changing the code

Install [Bun](https://bun.sh), then:

```powershell
bun install
bun test
bun run build:site
```

Pushing to `main` runs the tests and publishes the page. The next check uses the new code. `cloud/check.yml` is a copy of the workflow in the private repository; the checks themselves start in `scripts/cloud-check.ts`, and the stores are listed in `src/sources.ts`.

## Credits

Built on [Lacey](https://github.com/georgesterpu/lacey) by George Sterpu, under the [MIT license](LICENSE). The `archive`, `operations` and `docs` folders belong to that project.
