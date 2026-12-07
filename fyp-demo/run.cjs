const { spawn } = require('node:child_process');
const { randomBytes } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const net = require('node:net');
const { pathToFileURL } = require('node:url');

const demo = __dirname;
const frontend = path.resolve(demo, '../frontend');
const runtime = path.join(demo, '.runtime', 'web-snapshot');
const next = path.join(frontend, 'node_modules', 'next', 'dist', 'bin', 'next');
const playwright = require.resolve('@playwright/test/cli');
const mode = process.argv[2];

async function webPort() {
  const socket = net.createServer();
  await new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.listen(0, '127.0.0.1', resolve);
  });
  const { port } = socket.address();
  await new Promise((resolve, reject) => socket.close(error => error ? reject(error) : resolve()));
  return port;
}

async function prepareFrontend() {
  await fs.mkdir(runtime, { recursive: true });
  for (const name of ['src', 'public']) {
    await fs.cp(path.join(frontend, name), path.join(runtime, name), { recursive: true });
  }
  const dependencies = path.join(runtime, 'node_modules');
  await fs.symlink(path.join(frontend, 'node_modules'), dependencies, 'junction').catch(error => {
    if (error.code !== 'EEXIST') throw error;
  });
  for (const name of ['package.json', 'package-lock.json', 'jsconfig.json', 'postcss.config.mjs', 'tailwind.config.js', 'middleware.js']) {
    await fs.copyFile(path.join(frontend, name), path.join(runtime, name));
  }
  const config = JSON.stringify(pathToFileURL(path.join(frontend, 'next.config.mjs')).href);
  await fs.writeFile(path.join(runtime, 'next.config.mjs'),
    `import config from ${config};\nexport default { ...config, devIndicators: false, outputFileTracingRoot: process.cwd() };\n`);

  // Use local copies of the same families so a Google CDN timeout cannot alter
  // the app's typography or hold up an isolated recording.
  const fonts = [
    { family: 'figtree', subset: 'latin', variable: '--font-figtree' },
    { family: 'noto-naskh-arabic', subset: 'arabic', variable: '--font-naskh' },
  ];
  const fontDir = path.join(runtime, 'src/app/demo-fonts');
  await fs.mkdir(fontDir, { recursive: true });
  const definitions = [];
  for (const { family, subset, variable } of fonts) {
    const src = [];
    for (const weight of ['400', '500', '600', '700']) {
      const file = `${family}-${subset}-${weight}-normal.woff2`;
      await fs.copyFile(path.join(demo, 'node_modules/@fontsource', family, 'files', file), path.join(fontDir, file));
      src.push(`{ path: './demo-fonts/${file}', weight: '${weight}' }`);
    }
    definitions.push(`const ${family === 'figtree' ? 'figtree' : 'naskh'} = localFont({ src: [${src.join(', ')}], variable: '${variable}', display: 'swap' });`);
  }
  const layout = path.join(runtime, 'src/app/layout.js');
  const content = await fs.readFile(layout, 'utf8');
  const originalFonts = /const figtree = Figtree\([\s\S]*?const naskh = Noto_Naskh_Arabic\([\s\S]*?\n\}\);/;
  if (!originalFonts.test(content)) throw new Error('Review the studio font adapter after the application layout changed.');
  await fs.writeFile(layout, content.replace("import { Figtree, Noto_Naskh_Arabic } from 'next/font/google';",
    "import localFont from 'next/font/local';").replace(originalFonts, definitions.join('\n')));
}

function child(script, args, cwd, env) {
  const process = spawn(require('node:process').execPath, [script, ...args], { cwd, env, stdio: 'inherit', windowsHide: true });
  const done = new Promise((resolve, reject) => {
    process.once('error', reject);
    process.once('exit', code => resolve(code ?? 1));
  });
  return { process, done };
}

async function waitForWeb(url, server) {
  const poll = async () => {
    for (let attempt = 0; attempt < 90; attempt++) {
      if (server.process.exitCode !== null || server.process.signalCode !== null) {
        throw new Error('Next.js exited while starting.');
      }
      const response = await fetch(url, { signal: AbortSignal.timeout(70_000) }).catch(() => null);
      if (response?.ok) {
        await response.text();
        return;
      }
      await response?.body?.cancel();
      if (response) throw new Error(`Next.js returned HTTP ${response.status} for ${url}.`);
      await new Promise(resolve => setTimeout(resolve, 1000));
    }
    throw new Error('The isolated Next.js instance did not become ready.');
  };
  await Promise.race([poll(), server.done.then(code => {
    throw new Error(`Next.js exited while starting (${code}).`);
  })]);
}

async function main() {
  if (!['test', 'record'].includes(mode)) throw new Error('Expected test or record.');
  process.chdir(demo);
  delete process.env.E2E_MONGODB_URI;
  for (const name of Object.keys(process.env)) {
    if (/^(ADMIN_|NEXT_PUBLIC_|CLOUDINARY_|FIREBASE_|GEMINI_|SAFEPAY_)/i.test(name)) delete process.env[name];
  }
  const password = `Aa1!${randomBytes(7).toString('hex')}`;
  const totpSecret = 'JBSWY3DPEHPK3PXP';
  const port = await webPort();
  const web = `http://127.0.0.1:${port}`;
  Object.assign(process.env, {
    NODE_ENV: 'development',
    JWT_SECRET: randomBytes(32).toString('hex'),
    WHATSAPP_OTP_ENABLED: 'false',
    RATE_LIMIT_DISABLED: 'false',
    ADMIN_2FA_SECRET: totpSecret,
    ALLOWED_ORIGINS: web,
    FRONTEND_ORIGIN: web,
    NEXT_TELEMETRY_DISABLED: '1',
    FYP_WEB: web,
    FYP_PASSWORD: password,
    FYP_MODE: mode,
  });
  const { createHarness } = require('../backend/e2e/helpers');
  const bcrypt = require('../backend/node_modules/bcrypt');
  const harness = createHarness('serviqo_fyp_auth_e2e');
  let server;
  try {
    await prepareFrontend();
    await harness.start();
    if (!harness.server) throw new Error(harness.skipReason);
    Object.assign(process.env, { FYP_API: harness.baseUrl, NEXT_PUBLIC_API_BASE: harness.baseUrl });
    const passwordHash = await bcrypt.hash(password, 10);
    for (const role of ['customer', 'worker', 'admin', 'recovery']) {
      await harness.createUser(role === 'recovery' ? 'customer' : role, {
        email: `${role}@example.test`,
        name: `Demo ${role[0].toUpperCase()}${role.slice(1)}`,
        password: passwordHash,
      });
    }
    server = child(next, ['dev', '--webpack', '--hostname', '127.0.0.1', '--port', String(port)], runtime, process.env);
    await waitForWeb(`${web}/login`, server);
    if (mode === 'record') {
      for (const role of ['customer', 'worker']) {
        const signedIn = await harness.api('/auth/login', { method: 'POST', body: { identifier: `${role}@example.test`, password } });
        if (signedIn.status !== 200) throw new Error(`Could not warm the ${role} dashboard.`);
        const cookie = signedIn.headers.getSetCookie().map(value => value.split(';')[0]).join('; ');
        const warm = await fetch(`${web}/${role}/dashboard`, { headers: { cookie }, signal: AbortSignal.timeout(70_000) });
        if (!warm.ok) throw new Error(`Dashboard warm-up returned HTTP ${warm.status}.`);
        await warm.text();
      }
      for (const route of ['/admin/login', '/admin/dashboard', '/']) {
        const response = await fetch(web + route, { signal: AbortSignal.timeout(70_000) });
        if (!response.ok) throw new Error(`Could not warm ${route} (HTTP ${response.status}).`);
        await response.text();
      }
    }
    const args = ['test', ...process.argv.slice(3)];
    if (mode === 'record') args.push('--grep', '@video');
    process.exitCode = await child(playwright, args, demo, process.env).done;
  } finally {
    if (server) {
      const kill = spawn('taskkill.exe', ['/PID', String(server.process.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
      await new Promise(resolve => {
        kill.once('error', resolve);
        kill.once('exit', resolve);
      });
      await server.done;
    }
    await harness.stop();
  }
}

main().catch(error => {
  console.error(error.message);
  process.exitCode = 1;
});
