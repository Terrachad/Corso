// One headless Chrome screenshot, software-rendered (no GPU), at idle priority, with its own profile folder so
// it never joins a Chrome that is already open. Usage: node tools/brand/shot.mjs <url> <out.png> <width> <height> [wait ms]
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';

export function shot(url, out, width, height, wait = 2500) {
  return new Promise((done, fail) => {
    const profile = mkdtempSync(join(tmpdir(), 'corso-shot-'));
    const child = spawn(CHROME, [
      '--headless=new', '--disable-gpu', '--allow-file-access-from-files', '--hide-scrollbars', '--no-first-run', '--force-device-scale-factor=1',
      `--user-data-dir=${profile}`, `--window-size=${width},${height}`, `--virtual-time-budget=${wait}`,
      `--screenshot=${resolve(out)}`, url,
    ], { stdio: 'ignore' });
    try { os.setPriority(child.pid, os.constants.priority.PRIORITY_LOW); } catch { /* already gone */ }
    const timer = setTimeout(() => child.kill(), 60_000);
    child.on('exit', (code) => {
      clearTimeout(timer);
      try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome still letting go of it */ }
      code === 0 ? done() : fail(new Error(`chrome exited with ${code} for ${url}`));
    });
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [url, out, w, h, wait] = process.argv.slice(2);
  await shot(url, out, Number(w), Number(h), wait ? Number(wait) : undefined);
  console.log(out);
}
