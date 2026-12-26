// Builds the page that GitHub Pages serves: bun run build:site
import { cp, mkdir, rm } from 'node:fs/promises';
const out = 'dist/site';
await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
const build = await Bun.build({ entrypoints: ['site/app.ts'], outdir: out, target: 'browser', minify: true });
if (!build.success) throw new Error(String(build.logs));
for (const f of ['index.html', 'style.css', 'manifest.webmanifest']) await cp(`site/${f}`, `${out}/${f}`);
for (const f of ['favicon.ico', 'favicon-32.png', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png']) await cp(`public/icons/${f}`, `${out}/${f}`);
console.log(`Built ${out}`);
