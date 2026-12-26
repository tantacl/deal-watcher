import { robotsAllows } from "./twentyone";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { gunzipSync } from "node:zlib";
import { feedStores, pageStores } from "./store-list";
import { join } from "node:path";
const origins = new Set([
  "https://ie.sportsdirect.com",
  "https://www.misterrunning.com",
  "https://www.runningwarehouse.eu",
  "https://www.lifestylesports.com",
  "https://www.runningwarehouse.com",
  "https://www.altrarunning.com",
  "https://heartbreak.run",
  "https://www.fit2run.com",
  "https://www.runnersplus.com",
  "https://lukeslocker.com",
  "https://portlandrunning.com",
  "https://www.fleetfeet.com",
  ...[...feedStores, ...pageStores].map((s) => s.url),
]);
// US shops, read with the standard curl client under this app's own name.
const usHosts = ["www.runningwarehouse.com", "www.altrarunning.com", "heartbreak.run", "www.fit2run.com", "www.runnersplus.com", "lukeslocker.com", "portlandrunning.com", "www.fleetfeet.com", ...[...feedStores, ...pageStores].map((s) => new URL(s.url).hostname)];
const policies = new Map<string, { text: string; until: number }>(),
  slots = new Map<string, number>();
let warehouseCookies: string | undefined;
let warehousePreferences: Promise<void> | undefined;
function warehouseCookieJar() {
  if (!warehouseCookies) {
    const directory = mkdtempSync(join(tmpdir(), "lacey-warehouse-"));
    warehouseCookies = join(directory, "cookies");
    writeFileSync(warehouseCookies, "", { mode: 0o600 });
    process.once("exit", () => rmSync(directory, { recursive: true, force: true }));
  }
  return warehouseCookies;
}
export class RetailerRequestError extends Error {
  constructor(
    message: string,
    readonly retryable = false,
  ) {
    super(message);
  }
}
async function document(url: URL, irelandVAT = false): Promise<string> {
  const at = Math.max(Date.now(), (slots.get(url.origin) ?? 0) + (url.hostname === "www.runningwarehouse.com" ? 5000 : url.hostname === "www.fleetfeet.com" ? 2000 : url.hostname === "www.hibbett.com" ? 4000 : 1000));
  slots.set(url.origin, at);
  if (at > Date.now()) await Bun.sleep(at - Date.now());
  let status: number, text: string;
  if (
    ["ie.sportsdirect.com", "www.runningwarehouse.eu", ...usHosts].includes(url.hostname)
  ) {
    // This storefront stalls Bun's HTTP transport. Use the standard curl
    // client, without browser automation, impersonation, proxies or blocked APIs.
    // Warehouse retains only this worker's anonymous language/country session.
    if (!Bun.which("curl"))
      throw new RetailerRequestError(
        "This retailer requires the curl HTTP transport on this worker",
      );
    const child = Bun.spawn(
      [
        "curl",
        "--silent",
        "--show-error",
        "--compressed",
        "--proto",
        "=https",
        "--connect-timeout",
        "8",
        "--max-time",
        "20",
        "--max-filesize",
        "10000000",
        "--write-out",
        "\n%{http_code}",
        ...(url.hostname === "www.runningwarehouse.eu"
          ? ["--cookie", warehouseCookieJar(), "--cookie-jar", warehouseCookieJar()]
          : []),
        ...(usHosts.includes(url.hostname) ? ["--include", "--user-agent", "DealWatcher/0.5 (personal price checks)"] : []),
        ...(irelandVAT ? ["--data", "lang=en&vat=IE"] : []),
        url.href,
      ],
      { stdout: "pipe", stderr: "pipe" },
    );
    const [code, bytes] = await Promise.all([
      child.exited,
      new Response(child.stdout).arrayBuffer().then((b) => Buffer.from(b)),
      new Response(child.stderr).text(),
    ]);
    if (code !== 0)
      throw new RetailerRequestError(
        `Retailer HTTP transport failed (${code})`,
        [5, 6, 7, 18, 28, 35, 52, 55, 56, 92].includes(code),
      );
    const cut = bytes.lastIndexOf("\n");
    status = Number(bytes.subarray(cut + 1).toString());
    let body = bytes.subarray(0, cut);
    // Some site maps are stored compressed.
    const start = usHosts.includes(url.hostname) ? body.indexOf("\r\n\r\n") + 4 : 0;
    if (body[start] === 0x1f && body[start + 1] === 0x8b)
      body = Buffer.concat([body.subarray(0, start), gunzipSync(body.subarray(start), { maxOutputLength: 40000000 })]);
    text = body.toString();
    if (usHosts.includes(url.hostname)) {
      const split = text.indexOf("\r\n\r\n"),
        currency = text.slice(0, split).match(/^set-cookie:\s*cart_currency=([A-Z]{3})/im)?.[1];
      text = text.slice(split + 4);
      // Shops can price by visitor location, for example while traveling.
      if (status === 200 && currency && currency !== "USD")
        throw new RetailerRequestError(`Shop is showing ${currency} prices here instead of US dollars`);
    }
  } else {
    try {
      const r = await fetch(url, {
        redirect: "manual",
        headers: { "User-Agent": "Lacey/0.4 (+https://lacey.january.ie)",
          // Category pagination must not reuse a stale cached page-one body.
          ...(url.hostname==='www.misterrunning.com'&&url.pathname.endsWith('-running-shoes/')?{'Cache-Control':'no-cache'}:{}) },
        signal: AbortSignal.timeout(20000),
      });
      status = r.status;
      text = await r.text();
    } catch (error) {
      const cause = error as { name?: string; code?: string };
      const type = [cause.name, cause.code].filter(part => part && /^[\w-]{1,50}$/.test(part)).join("/");
      throw new RetailerRequestError(`Retailer network request failed (${url.hostname}${type ? `; ${type}` : ''})`, true);
    }
  }
  if ([401, 403, 406, 429].includes(status))
    throw new RetailerRequestError(
      `Retailer paused: HTTP ${status}; retry after 12 hours`,
    );
  if (status !== 200)
    throw new RetailerRequestError(`Retailer HTTP ${status}`, status >= 500);
  if (text.length > (url.pathname.endsWith(".gz") ? 40000000 : 10000000))
    throw new RetailerRequestError(
      "Retailer document exceeded 10 MB; snapshot withheld",
    );
  return text;
}
export async function retailerPage(
  value: string,
  { irelandVAT = false }: { irelandVAT?: boolean } = {},
) {
  const url = new URL(value);
  if (
    !origins.has(url.origin) ||
    url.username ||
    url.password ||
    url.port ||
    url.pathname.includes("..")
  )
    throw new Error("Unapproved retailer URL");
  if (irelandVAT && url.hostname !== "www.runningwarehouse.eu")
    throw new Error("VAT preference is only supported by Warehouse");
  if (url.pathname === "/robots.txt") return document(url);
  let policy = policies.get(url.origin);
  if (!policy || policy.until < Date.now()) {
    policy = {
      text: await document(new URL("/robots.txt", url)),
      until: Date.now() + 30 * 60000,
    };
    policies.set(url.origin, policy);
  }
  if (!robotsAllows(policy.text, url.pathname + url.search))
    throw new RetailerRequestError(
      "Retailer robots rules do not allow this page",
    );
  if (irelandVAT) {
    warehousePreferences ??= (async () => {
      // Match the public preference form once, then browse with that session.
      // Reposting a country form on every shoe is not the browser's journey.
      if (!robotsAllows(policy.text, "/"))
        throw new RetailerRequestError("Warehouse preference page is disallowed");
      await document(new URL("/", url));
      const selected = await document(new URL("/", url), true);
      if (!/value="IE"[^>]*selected/.test(selected))
        throw new RetailerRequestError("Warehouse Ireland session was not confirmed");
    })();
    try { await warehousePreferences; }
    catch (error) { warehousePreferences = undefined; throw error; }
  }
  return document(url);
}
