const { run } = require('node:test');
const { spawn } = require('node:child_process');
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomBytes } = require('node:crypto');

const root = path.resolve(__dirname, '..');
const reports = path.join(__dirname, 'output', 'reports');
const flutterRoot = path.resolve(root, '../serviqo-app-main');
const groups = {
  '02': ['test/module2.test.js'],
  '03': ['test/module3.test.js'],
  '04': ['test/module4.test.js', 'test/module4-negotiation.test.js'],
  '05': ['test/module5.test.js', 'test/jobProgress.test.js', 'test/module5-review.test.js'],
  '06': ['test/safepay.test.js', 'test/module6.test.js'],
  '07': ['e2e/platform.e2e.test.js'],
  '08': ['test/module8.test.js', 'test/module8-verification.test.js', 'e2e/module6.e2e.test.js'],
  '09': ['test/module9.test.js'],
  '10': ['e2e/module10.e2e.test.js'],
  '11': ['e2e/module11.e2e.test.js'],
};

function safeEnvironment() {
  const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    !/^(?:.*MONGO|.*DATABASE|ADMIN_|CLOUDINARY_|FIREBASE_|GEMINI_|SAFEPAY_|AWS_|E2E_|AI_|NEXT_PUBLIC_|DOTENV_|NODE_OPTIONS)/i.test(key)));
  return { ...environment, NODE_ENV: 'test', JWT_SECRET: randomBytes(32).toString('hex'),
    WHATSAPP_OTP_ENABLED: 'false', AI_SERVICE_URL: 'http://127.0.0.1:1', NEXT_TELEMETRY_DISABLED: '1' };
}

async function nodeReport(module, files) {
  const cases = [];
  const fullPaths = files.map(file => path.join(root, 'backend', file));
  for await (const event of run({ files: fullPaths, concurrency: 1, cwd: __dirname })) {
    if (!['test:pass','test:fail'].includes(event.type)) continue;
    const item = event.data;
    if (item.details?.type === 'suite') continue;
    cases.push({ name: item.name, source: path.relative(root, item.file || fullPaths[0]), depth: item.nesting,
      status: item.skip || item.todo ? 'SKIP' : event.type === 'test:pass' ? 'PASS' : 'FAIL',
      durationMs: item.details?.duration_ms ?? 0,
      ...(event.type === 'test:fail' ? { error: String(item.details?.error?.message ?? 'Test failed') } : {}) });
  }
  // Avoid counting a parent's repeated outcome when its leaf checks are reported.
  const leaves = cases.filter((item,index) => !(index>0 && cases[index-1].source===item.source
    && cases[index-1].depth>item.depth));
  // The legacy payment suite is registered in the same file as the dispute suite.
  const filtered = module === '08' ? leaves.filter(item => !item.name.startsWith('Module 6:')) : leaves;
  return { module, runner: 'Node test runner', cases: filtered };
}

async function flutterReport() {
  const bin = process.env.SERVIQO_FLUTTER || 'C:\\src\\flutter\\bin\\flutter.bat';
  const files = ['auth_service_test.dart','worker_screens_test.dart','module_visual_test.dart',
    'module45_test.dart','new_modules_screens_test.dart','unread_badges_test.dart'];
  const command = `"${bin}" test --no-pub --reporter json ${files.map(file => `test/${file}`).join(' ')}`;
  const child = spawn(process.env.ComSpec || 'cmd.exe', ['/d','/s','/c', `"${command}"`],
    { cwd: flutterRoot, windowsHide: true, windowsVerbatimArguments: true, env: safeEnvironment() });
  const done = new Promise((resolve, reject) => { child.once('error', reject); child.once('close', resolve); });
  const chunks = [];
  const diagnostic = [];
  child.stdout.on('data', value => chunks.push(value));
  child.stderr.on('data', value => diagnostic.push(value));
  const exitCode = await done;
  const raw = Buffer.concat(chunks).toString('utf8');
  await fs.writeFile(path.join(reports, 'flutter-events.jsonl'), raw);
  await fs.writeFile(path.join(reports, 'flutter-stderr.log'), Buffer.concat(diagnostic));
  const scheduled = new Map();
  const cases = [];
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim().startsWith('{')) continue;
    const event = JSON.parse(line);
    if (event.type === 'testStart') scheduled.set(event.test.id, event.test);
    if (event.type !== 'testDone' || event.hidden) continue;
    const test = scheduled.get(event.testID);
    if (!test) continue;
    cases.push({ name: test.name, source: test.url?.split('/').at(-1) || '',
      status: event.skipped ? 'SKIP' : event.result === 'success' ? 'PASS' : 'FAIL' });
  }
  return { module: 'flutter', runner: 'Flutter widget and client tests', exitCode, cases };
}

async function save(report) {
  await fs.writeFile(path.join(reports, `${report.module}.json`), JSON.stringify(report, null, 2));
  const counts = Object.fromEntries(['PASS','FAIL','SKIP'].map(status =>
    [status, report.cases.filter(item => item.status === status).length]));
  console.log(`${report.module}: ${counts.PASS} passed, ${counts.FAIL} failed, ${counts.SKIP} skipped`);
  if (!report.cases.length || counts.FAIL || report.exitCode) process.exitCode = 1;
}

async function main() {
  process.chdir(__dirname);
  const environment = safeEnvironment();
  for (const key of Object.keys(process.env)) if (!(key in environment)) delete process.env[key];
  Object.assign(process.env, environment);
  await fs.mkdir(reports, { recursive: true });
  const pick = process.argv.slice(2);
  if (pick.includes('flutter')) return save(await flutterReport());
  const selected = Object.entries(groups).filter(([id]) => !pick.length || pick.includes(id));
  if (!selected.length) throw new Error('Supply a module ID from 02 through 11, or flutter.');
  for (const [id, files] of selected) await save(await nodeReport(id, files));
}

main().catch(error => { console.error(error); process.exitCode = 1; });
