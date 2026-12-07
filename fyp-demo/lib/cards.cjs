const { chromium } = require('@playwright/test');
const fs = require('node:fs/promises');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const build = path.join(root, '.runtime', 'edit');
const data = name => fs.readFile(name).then(buffer => buffer.toString('base64'));
const font = weight => data(path.join(root, 'node_modules', '@fontsource', 'figtree', 'files',
  `figtree-latin-${weight}-normal.woff2`));

function statusLine(label, results) {
  const values = Object.values(results);
  const passed = values.filter(value => value === 'PASS').length;
  const failed = values.filter(value => value === 'FAIL').length;
  const skipped = values.filter(value => value === 'SKIP').length;
  return `<div class="result"><p>${label}</p><strong>${passed} <span>/ ${values.length}</span></strong>
    <p class="metrics">${passed} passed · ${failed} failed · ${skipped} skipped</p></div>`;
}

async function main() {
  const results = JSON.parse(await fs.readFile(path.join(build, 'results.json'), 'utf8'));
  const [logo, regular, bold] = await Promise.all([
    data(path.resolve(root, '../frontend/public/brand/logo-mark-reversed.png')), font(500), font(700),
  ]);
  const brand = `<div class="brand"><img src="data:image/png;base64,${logo}" alt="">Serviqo</div>`;
  const identity = '<div class="identity">COMSATS University Islamabad<br><span>Department of Computer Science</span></div>';
  const html = (content, foot) => `<!doctype html>
  <html lang="en"><meta charset="utf-8"><style>
  @font-face { font-family: Figtree; src: url(data:font/woff2;base64,${regular}); font-weight:500; }
  @font-face { font-family: Figtree; src: url(data:font/woff2;base64,${bold}); font-weight:700; }
  * { box-sizing:border-box; }
  body { margin:0; height:1080px; background:linear-gradient(130deg,#04241b 9%,#08372a 60%,#0e4b35);
    color:#fff; font:500 29px Figtree, sans-serif; position:relative; padding:76px 126px; overflow:hidden; }
  header { display:flex; align-items:center; justify-content:space-between; border-bottom:1px solid #ffffff35;
    padding-bottom:35px; position:relative; z-index:2; }
  .brand { display:flex; gap:18px; align-items:center; font-size:51px; font-weight:700; }
  .brand img { width:62px; height:62px; object-fit:contain; }
  .identity { text-align:right; font-size:27px; font-weight:700; line-height:1.45; }
  .identity span { color:#d3eec2; font-size:23px; font-weight:500; }
  .hero { display:flex; flex-direction:column; align-items:flex-start; gap:25px; padding-top:147px; }
  h1,p { margin:0; }
  h1 { font-size:126px; line-height:.97; letter-spacing:-.055em; }
  .label { color:#b5e39a; font-size:29px; font-weight:700; letter-spacing:.07em; text-transform:uppercase; }
  .sub { color:#e8f6e0; max-width:930px; font-size:36px; line-height:1.35; }
  .results { position:relative; padding-top:90px; }
  .results h1 { font-size:83px; margin:16px 0 42px; }
  .stats { display:grid; grid-template-columns:1fr 1fr; gap:28px; max-width:1320px; }
  .result { padding:30px 38px; background:#e8f6e0; color:#08372a; border-radius:28px; }
  .result p { font-size:28px; font-weight:700; }
  .result strong { font-size:83px; letter-spacing:-.06em; }
  .result strong span { font-size:39px; color:#2f6e3f; letter-spacing:-.025em; }
  .result .metrics { font-weight:500; font-size:24px; }
  .note { margin-top:30px; color:#d3eec2; font-size:25px; }
  .watermark { position:absolute; right:-104px; bottom:106px; width:720px; height:720px; opacity:.08; object-fit:contain; }
  footer { position:absolute; left:126px; right:126px; bottom:104px; border-top:1px solid #ffffff42; padding-top:20px;
    color:#d3eec2; font-size:23px; }
  </style>
  <body><header>${brand}${identity}</header><img class="watermark" src="data:image/png;base64,${logo}" alt="">
  ${content}<footer>${foot}</footer></body></html>`;

  const cards = {
    intro: html(`<main class="hero"><p class="label">Module 1 · Web application</p>
      <h1>User Registration<br>and Authentication</h1>
      <p class="sub">Automated functional testing pilot</p></main>`, 'FYP 100% Implementation'),
    outro: html(`<main class="results"><p class="label">Module 1 · Authentication</p><h1>Pilot results</h1>
      <div class="stats">${statusLine('Functional suite', results.functional)}
      ${statusLine('Recorded browser cases', results.recorded)}</div>
      <p class="note">Local test accounts · Simulated WhatsApp delivery</p></main>`, 'Playwright HTML and JSON reports accompany this video'),
  };
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    for (const [name, content] of Object.entries(cards)) {
      await page.setContent(content);
      await page.evaluate(() => document.fonts.ready);
      await page.screenshot({ path: path.join(build, name + '.png') });
    }
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
