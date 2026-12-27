// Connects one of your accounts. Run it in your own terminal, or double-click
// the matching "Connect ..." file:
//   bun run connect gmail | resend | ebay | stockx
// Everything you type here is tested with that service first, then kept in
// Windows Credential Manager, never in a file, and copied to the encrypted
// secrets of your private GitHub repository, where the checks run.
import { gmailTransport } from '../src/mailer';
import { ebayToken, stockxToken } from '../src/marketplaces';
import { save, saved, type Secrets } from '../src/secrets';
const stop = (message: string): never => {
  console.error(`\n${message} Nothing was saved.`);
  process.exit(1);
};
function askHidden(question: string): Promise<string> {
  process.stdout.write(question);
  return new Promise((resolve) => {
    let typed = '';
    process.stdin.setRawMode(true);
    process.stdin.setEncoding('utf8');
    process.stdin.resume();
    const read = (chunk: string) => {
      for (const c of chunk) {
        if (c === '\u0003') process.exit(1);
        if (c === '\r' || c === '\n') {
          process.stdin.off('data', read);
          process.stdin.setRawMode(false);
          process.stdin.pause();
          process.stdout.write('\n');
          return resolve(typed.trim());
        }
        if (c === '\b' || c === '\u007f') {
          if (typed) process.stdout.write('\b \b');
          typed = typed.slice(0, -1);
        } else if (c >= ' ') {
          typed += c;
          process.stdout.write('*');
        }
      }
    };
    process.stdin.on('data', read);
  });
}
const ask = (question: string) => (prompt(question) ?? '').trim();
function askEmail(question: string) {
  const user = ask(question).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(user) ? user : stop('That doesn’t look like an email address.');
}
const hello = { subject: 'Shoe Deal Watcher is connected', text: 'Your shoe deal alerts will arrive at this address.' };

const connect: Record<keyof Secrets, () => Promise<string>> = {
  async gmail() {
    console.log('This needs an app password (myaccount.google.com/apppasswords), not your normal password.\n');
    const user = askEmail('Your Gmail address:'),
      pass = (await askHidden('App password (16 letters, hidden as you type): ')).replace(/\s/g, '');
    if (!/^[a-z]{16}$/i.test(pass)) stop('An app password is exactly 16 letters. Please don’t use your normal password.');
    const transport = gmailTransport({ user, pass });
    try {
      await transport.verify();
      await transport.sendMail({ from: { name: 'Shoe Deal Watcher', address: user }, to: user, ...hello });
    } catch (error) {
      const { responseCode, code } = error as { responseCode?: number; code?: string };
      stop([534, 535].includes(responseCode ?? 0) ? 'Gmail didn’t accept that address and app password.' : `Couldn’t reach Gmail (${responseCode ?? code ?? 'unknown error'}).`);
    } finally {
      transport.close();
    }
    await save('gmail', { user, pass });
    return 'Connected. A test email is on its way to your inbox.';
  },
  async resend() {
    console.log('Make a free account at resend.com with the email address that should get your alerts.\nThen open API Keys there and create a key with "Sending access".\n');
    const user = askEmail('The email address of your Resend account:'),
      key = await askHidden('Resend API key (starts with re_, hidden as you type): ');
    if (!/^re_\w{10,}$/.test(key)) stop('A Resend key starts with re_.');
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Shoe Deal Watcher <onboarding@resend.dev>', to: [user], ...hello }),
      signal: AbortSignal.timeout(15000),
    }).catch(() => stop('Couldn’t reach Resend.'));
    if (response.status === 403) stop('Resend only delivers to its account’s own email address, and this isn’t it.');
    if (!response.ok) stop(response.status === 401 || response.status === 400 ? 'Resend didn’t accept that key.' : `Resend answered with error ${response.status}.`);
    await save('resend', { user, key });
    return 'Connected. A test email is on its way. If it lands in Spam, mark it "Not spam" once.';
  },
  async ebay() {
    console.log('Sign in at developer.ebay.com and open Application Keysets.\nUse the Production keyset, not Sandbox.\n');
    const id = ask('App ID (Client ID):'),
      secret = await askHidden('Cert ID (Client Secret, hidden as you type): ');
    if (!id || !secret) stop('Both values are needed.');
    await ebayToken({ id, secret }).catch(() => stop('eBay didn’t accept those keys. Check that they are the Production ones and that the keyset is enabled.'));
    await save('ebay', { id, secret });
    return 'Connected. eBay is included from the next check.';
  },
  async stockx() {
    console.log('Sign in at developer.stockx.com. You need an approved application and its API key.\n');
    const key = await askHidden('API key (hidden as you type): '),
      id = ask('Client ID:'),
      secret = await askHidden('Client Secret (hidden as you type): '),
      callback = ask('Callback URI, exactly as entered in your StockX application:'),
      state = crypto.randomUUID();
    if (!key || !id || !secret || !/^https?:\/\//.test(callback)) stop('All four values are needed.');
    const signIn = `https://accounts.stockx.com/authorize?${new URLSearchParams({ response_type: 'code', client_id: id, redirect_uri: callback, scope: 'offline_access openid', audience: 'gateway.stockx.com', state })}`;
    Bun.spawn(['rundll32', 'url.dll,FileProtocolHandler', signIn]);
    console.log('\nStockX is opening in your browser. Sign in there and allow access.\nYou then land on a page that may not load. That’s fine: copy its whole address.');
    const landed = URL.parse(await askHidden('\nPaste that address here (hidden): ')),
      code = landed?.searchParams.get('code');
    if (!code || landed?.searchParams.get('state') !== state) stop('That address doesn’t come from this sign-in.');
    const response = await fetch('https://accounts.stockx.com/oauth/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'authorization_code', client_id: id, client_secret: secret, code: code!, redirect_uri: callback }).toString(),
      signal: AbortSignal.timeout(20000),
    }).catch(() => stop('Couldn’t reach StockX.'));
    const refresh = response.ok ? ((await response.json()) as { refresh_token?: string }).refresh_token : undefined;
    if (!refresh) stop('StockX didn’t accept that sign-in.');
    const account = { id, secret, key, refresh: refresh! };
    await stockxToken(account).catch(() => stop('StockX didn’t accept that sign-in.'));
    await save('stockx', account);
    return 'Connected. StockX is included from the next check.';
  },
};
const dataRepo = 'tantacl/deal-watcher-data';
async function copyToGitHub<K extends keyof Secrets>(name: K) {
  const a = (await saved(name)) as Record<string, string>,
    secrets: Record<string, string> = { gmail: { GMAIL_USER: a.user, GMAIL_PASS: a.pass }, resend: { RESEND_TO: a.user, RESEND_API_KEY: a.key }, ebay: { EBAY_ID: a.id, EBAY_SECRET: a.secret }, stockx: { STOCKX_ID: a.id, STOCKX_SECRET: a.secret, STOCKX_KEY: a.key, STOCKX_REFRESH: a.refresh } }[name];
  for (const [secret, value] of Object.entries(secrets)) {
    // The value goes in through standard input, so it never shows in a command line.
    let ok = false;
    try { ok = Bun.spawnSync(['gh', 'secret', 'set', secret, '--repo', dataRepo], { stdin: new TextEncoder().encode(value), stdout: 'ignore', stderr: 'ignore' }).exitCode === 0; } catch {}
    if (!ok) {
      console.error(`\nThe keys work, but they couldn’t be copied to GitHub. Run "gh auth login", then try again.\nOr add them yourself at https://github.com/${dataRepo}/settings/secrets/actions as: ${Object.keys(secrets).join(', ')}.`);
      process.exit(1);
    }
  }
}
// The bid check stays off, and uses no GitHub minutes, until StockX is there.
function startBidChecks() {
  let ok = false;
  try { ok = Bun.spawnSync(['gh', 'workflow', 'enable', 'bids.yml', '--repo', dataRepo], { stdout: 'ignore', stderr: 'ignore' }).exitCode === 0; } catch {}
  console.log(ok ? '\nYour StockX bids are now checked every 30 minutes.' : `\nTo have your bids checked, open https://github.com/${dataRepo}/actions/workflows/bids.yml and select "Enable workflow".`);
}
const name = process.argv[2] as keyof Secrets;
if (!Object.hasOwn(connect, name ?? '')) {
  console.error('Choose one: gmail, resend, ebay or stockx.');
  process.exit(1);
}
if (!process.stdin.isTTY) {
  console.error('Please run this in a terminal window.');
  process.exit(1);
}
const done = await connect[name]();
await copyToGitHub(name);
if (name === 'stockx') startBidChecks();
console.log(`\n${done}`);
process.exit(0);
