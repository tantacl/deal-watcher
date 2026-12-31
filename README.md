<p align="center"><img src="public/icons/icon-192.png" width="96" alt="A maroon pixel octopus in five colorful running shoes"></p>
<h1 align="center">Shoe Deal Watcher</h1>

Watches US shoe stores and brand sites for specific men’s shoes in specific sizes, and alerts you when one meets your maximum price, your minimum discount, or both.

**Open it:** https://tantacl.github.io/deal-watcher/

## How it works

Everything runs on GitHub. No PC, server, AI service or paid subscription is involved.

| Part | Where it lives |
| --- | --- |
| The page | This repository, published with GitHub Pages |
| Your watches, filters and latest prices | A private repository, `deal-watcher-data` |
| The checks | GitHub Actions in the private repository, twice a day, set for 8:07 AM and 8:07 PM Eastern (GitHub usually starts them around 9) |
| StockX bid checks | GitHub Actions in the private repository, about every hour once StockX is connected |
| Alerts | An issue in the private repository, which GitHub emails to you |

Each check reads the stores, compares every color in your size with your watches, confirms the price and stock once more, and then sends the alert. You hear about a shoe again only if its price drops further, or after 30 days.

Only men’s and unisex shoes are read; women’s and kids’ are left out. Each shoe is sorted by its model name into running (everyday, support, racing or trail), basketball, casual, boots or sandals. Cleats, golf, tennis, training, work, hiking and dress shoes have no type of their own and show up under **Any type**. The rules are in `src/shoe-type.ts`.

## Stores

- **Running stores:** Altra, Fleet Feet, Fit2Run, Heartbreak Hill Running Company, Luke’s Locker, Portland Running Company, Runners Plus and Running Warehouse.
- **Shoe stores:** Champs Sports, DTLR, Foot Locker, Hibbett, Journeys, Rack Room Shoes, Shoe Palace, Shoebacca, WSS and Zappos.
- **Sneaker boutiques:** A Ma Maniére, Bodega, Concepts, Extra Butter, Feature, Kith, Lapstone & Hammer, Oneness Boutique, Sneaker Politics, Social Status and Undefeated.
- **Brand sites:** Allbirds, Clarks, Cole Haan, Crocs, DC Shoes, K-Swiss, Nike, OluKai, Puma, Reebok, Skechers, Sperry, Steve Madden and Under Armour.
- **eBay and StockX** join once their keys are added.

Good to know:

- Nike and Puma don’t say which sizes are left, so their alerts ask you to check your size.
- Champs, Clarks, Crocs, Fleet Feet, Foot Locker, Hibbett, Journeys, Rack Room, Skechers and Zappos are searched only for shoes you watch by name.
- Nike, Puma and Under Armour are also read a part at a time, so their other markdowns show up on the Deals page.
- Adidas, ASICS, Brooks, Converse, Dick’s, DSW, Famous Footwear, Finish Line, Hoka, JD Sports, New Balance, Timberland, UGG and Vans turn automated checks away. The app respects that; many of these brands are sold at the stores above.

## Using a new device

Open the page and follow its three steps to create a GitHub access token. The token can reach only the private repository and is stored only in that browser. On Android, choose **Add to Home screen** in Chrome’s menu to install it like an app.

## Adding eBay and StockX

When your developer accounts are approved, double-click **Connect eBay** or **Connect StockX** in this folder on your PC. The keys are tested, then stored as encrypted secrets of the private repository. eBay counts only new, Buy It Now listings with Authenticity Guarantee.

Without the PC, add the secrets by hand in the private repository under **Settings > Secrets and variables > Actions**: `EBAY_ID`, `EBAY_SECRET`, and for StockX `STOCKX_ID`, `STOCKX_SECRET`, `STOCKX_KEY`, `STOCKX_REFRESH`.

## StockX bids

StockX’s official interface doesn’t let apps see or place bids; it only tells the highest bid for a size. So:

1. Place your bid on StockX, then add it under **Bids** with the shoe’s link, your size and the amount.
2. About every hour the highest bid is compared with yours. If yours was beaten, you get an email with both amounts.
3. Select **Bid $… on StockX** in the email, enter the amount there and confirm. Then select **I Raised My Bid**, so the app watches the new amount.

You hear about the same bid again only if the highest bid goes up. A matching bid can’t be told apart from yours.

This check is switched off until StockX is connected; **Connect StockX** switches it on. By hand: in the private repository, open **Actions > Check StockX bids > Enable workflow**.

### GitHub usage

GitHub’s free plan includes $12 of machine time a month for all private repositories together; public ones are free. The bid check runs on GitHub’s smallest machine ($0.002 a minute), about $1.50 a month at once an hour. To check less often, change the `cron` line in the private repository’s `.github/workflows/bids.yml`, for example to `22 */2 * * *` for every two hours. See your usage at https://github.com/settings/billing.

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

Pushing to `main` runs the tests and publishes the page. The next check uses the new code. `cloud/check.yml` and `cloud/bids.yml` are copies of the workflows in the private repository; the checks themselves start in `scripts/cloud-check.ts`, and the stores are listed in `src/sources.ts` and `src/store-list.ts`.

## Credits

Built on [Lacey](https://github.com/georgesterpu/lacey) by George Sterpu, under the [MIT license](LICENSE). The `archive`, `operations` and `docs` folders belong to that project.
