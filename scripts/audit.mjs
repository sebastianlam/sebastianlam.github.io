import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';

const VERSIONS = {
  serve: 'serve@14.2.8',
  htmlValidate: 'html-validate@11.30.0',
  linkinator: 'linkinator@8.1.0',
  axe: '@axe-core/cli@4.14.1',
  lhci: '@lhci/cli@0.18.0',
};

const PORT = 4173;
const URL = `http://127.0.0.1:${PORT}`;
const LH_URL = `http://localhost:${PORT}`;
const skipAxe = process.argv.includes('--skip-axe');

function run(cmd, args, opts = {}) {
  console.log(`\n==> ${cmd} ${args.join(' ')}`);
  const res = spawnSync(cmd, args, { stdio: 'inherit', ...opts });
  if (res.status !== 0) {
    throw new Error(`Command failed (${res.status}): ${cmd} ${args.join(' ')}`);
  }
}

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Timed out waiting for server at ${url}`);
}

function findChrome() {
  if (process.env.CHROME_PATH && fs.existsSync(process.env.CHROME_PATH)) {
    return process.env.CHROME_PATH;
  }
  const candidates = [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ];
  return candidates.find((p) => fs.existsSync(p));
}

run('npm', ['run', 'build']);
run('npx', ['-y', VERSIONS.htmlValidate, 'dist/index.html']);

const server = spawn('npx', ['-y', VERSIONS.serve, '-s', 'dist', '-l', String(PORT)], {
  stdio: 'ignore',
});

try {
  await waitForServer(URL);
  run('npx', ['-y', VERSIONS.linkinator, LH_URL, '--config', 'linkinator.config.json']);

  const chromePath = findChrome();
  const env = chromePath ? { ...process.env, CHROME_PATH: chromePath } : process.env;

  run('npx', ['-y', VERSIONS.lhci, 'collect', `--url=${LH_URL}`, '--numberOfRuns=3', '--config=lighthouserc.json'], { env });
  run('npx', ['-y', VERSIONS.lhci, 'assert', '--config=lighthouserc.json'], { env });

  if (!skipAxe) {
    const axeArgs = ['-y', VERSIONS.axe, URL, '--chrome-options=no-sandbox,disable-dev-shm-usage', '--exit', '--stdout'];
    if (chromePath) axeArgs.push('--chrome-path', chromePath);
    if (process.env.CHROMEDRIVER_PATH) {
      axeArgs.push('--chromedriver-path', process.env.CHROMEDRIVER_PATH);
    }
    try {
      run('npx', axeArgs, { env });
    } catch (err) {
      console.error(
        '\nNote: If @axe-core/cli failed due to a Chrome/ChromeDriver version mismatch locally,\n' +
          'set CHROMEDRIVER_PATH or run `npx browser-driver-manager install chrome`, or pass `--skip-axe`.'
      );
      throw err;
    }
  }
  console.log('\nAll audits passed.');
} finally {
  server.kill('SIGTERM');
}
