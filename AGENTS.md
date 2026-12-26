# Shoe Deal Watcher

Use Bun for scripts, builds and tests: `bunx tsc --noEmit`, `bun test`, `bun run build:site`.

- This repository is public. Never commit watches, email addresses, keys or prices. They belong in the private `deal-watcher-data` repository.
- The app must keep running on GitHub alone, without a PC or any AI service.
- Respect each store’s robots rules, request gaps and 12-hour pause after a refusal. Never work around blocking.
- eBay and StockX are read only through their official interfaces.
- Pushing to `main` publishes the page and changes the code the next check uses.
- `docs`, `archive` and `operations` describe Lacey, the discontinued project this is based on.
