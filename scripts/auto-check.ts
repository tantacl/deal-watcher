// The unattended check Windows runs twice a day (see scripts/schedule.ts). It
// uses the app if it is already open, or starts it just for this check.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const root = join(import.meta.dir, '..'),
  data = join(root, process.env.DATA_DIR ?? '.data'),
  logFile = join(data, 'auto-check.log'),
  base = process.env.APP_URL ?? 'http://localhost:3000';
mkdirSync(data, { recursive: true });
// Keep the latest few hundred lines.
if (existsSync(logFile)) writeFileSync(logFile, readFileSync(logFile, 'utf8').split('\n').slice(-400).join('\n'));
const log = (text: string) => {
  for (const line of text.split(/\r?\n/).filter((l) => l.trim())) appendFileSync(logFile, `${new Date().toLocaleString('en-US')}  ${line}\n`);
};
const running = async () => {
  try {
    const health = (await (await fetch(new URL('/api/health', base), { signal: AbortSignal.timeout(5000) })).json()) as object;
    return 'emailReady' in health;
  } catch {
    return false;
  }
};
let app: Bun.Subprocess | undefined;
let code = 1;
try {
  log('Check started');
  if (!(await running())) {
    app = Bun.spawn([process.execPath, 'src/local.ts'], { cwd: root, stdout: 'ignore', stderr: Bun.file(join(data, 'auto-check-app.log')), windowsHide: true });
    for (let i = 0; i < 60 && !(await running()); i++) await Bun.sleep(500);
    if (!(await running())) throw new Error('The app did not start');
  }
  const check = Bun.spawn([process.execPath, 'scripts/check-deals.ts'], { cwd: root, stdout: 'pipe', stderr: 'pipe', windowsHide: true });
  const [out, err] = await Promise.all([new Response(check.stdout).text(), new Response(check.stderr).text()]);
  code = await check.exited;
  log(out);
  if (code) log(`Check failed: ${err}`);
  else log('Check finished');
} catch (error) {
  log(`Check failed: ${(error as Error).message}`);
} finally {
  app?.kill();
}
process.exit(code);
