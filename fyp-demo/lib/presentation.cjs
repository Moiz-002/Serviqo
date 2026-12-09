const fs = require('node:fs/promises');
const path = require('node:path');
const { performance } = require('node:perf_hooks');

const output = path.resolve(__dirname, '../output');
const recording = process.env.FYP_MODE === 'record';
const pause = ms => new Promise(resolve => setTimeout(resolve, Math.max(0, ms)));

function installPointer() {
  if (!document.documentElement) {
    document.addEventListener('DOMContentLoaded', installPointer, { once: true });
    return;
  }
  const cursor = document.createElement('div');
  cursor.style.cssText = 'width:19px;height:19px;border:3px solid white;border-radius:50%;background:#0e4b35;box-shadow:0 0 0 2px #0e4b35,0 2px 8px #04241b80;position:fixed;top:0;left:0;pointer-events:none;z-index:2147483647;transform:translate(-40px,-40px)';
  const style = document.createElement('style');
  style.textContent = '[data-demo-highlight] { outline:3px solid #4e9426 !important; outline-offset:4px !important; }';
  document.documentElement.append(style, cursor);
  document.addEventListener('mousemove', event => {
    cursor.style.transform = `translate(${event.clientX - 9}px,${event.clientY - 9}px)`;
  });
  document.addEventListener('pointerdown', event => {
    const ring = document.createElement('div');
    ring.style.cssText = `position:fixed;left:${event.clientX - 16}px;top:${event.clientY - 16}px;width:32px;height:32px;border:3px solid #4e9426;border-radius:50%;pointer-events:none;z-index:2147483646`;
    document.documentElement.append(ring);
    ring.animate([{ transform: 'scale(0.65)', opacity: 1 }, { transform: 'scale(2.25)', opacity: 0 }],
      { duration: 540, easing: 'ease-out' }).finished.then(() => ring.remove());
  }, true);
}

async function isolate(context) {
  const origins = new Set([new URL(process.env.FYP_WEB).origin, new URL(process.env.FYP_API).origin]);
  await context.route('**/*', route => {
    return origins.has(new URL(route.request().url()).origin) ? route.continue() : route.abort();
  });
}

async function perform(browser, normalPage, id, action) {
  if (!recording) {
    await isolate(normalPage.context());
    return action(normalPage, {
      begin: async () => {},
      cue: async (_, work) => work?.(),
      click: locator => locator.click(),
      type: (locator, value) => locator.fill(value),
      highlight: async () => {},
      hold: async () => {},
    });
  }

  const durations = JSON.parse(await fs.readFile(path.join(output, 'audio', 'timings.json'), 'utf8'))[id];
  if (!durations) throw new Error(`Generate narration before recording ${id}.`);
  const viewport = { width: 1920, height: 1080 };
  const directory = path.join(output, 'raw');
  const context = await browser.newContext({
    baseURL: process.env.FYP_WEB,
    viewport,
    locale: 'en-US',
    serviceWorkers: 'block',
    recordVideo: { dir: path.join(directory, '.capture'), size: viewport },
  });
  await isolate(context);
  await context.addInitScript(installPointer);
  const zero = performance.now();
  const page = await context.newPage();
  const video = page.video();
  const clock = () => (performance.now() - zero) / 1000;
  let start;
  let end;
  let success = false;
  let verified;
  let pointer = { x: 60, y: 105 };
  const cues = [];
  const controls = {
    begin: async () => {
      await page.evaluate(async () => document.fonts.ready);
      await pause(350);
      start = clock();
      await pause(330);
    },
    cue: async (index, work) => {
      const position = clock();
      cues.push({ index, position });
      await work?.();
      if (index === durations.length - 1) {
        // Ask Chromium to paint the asserted result before closing a scene.
        // Under load, the recorder can otherwise end on a previous frame.
        await page.screenshot({ timeout: 12_000 });
      }
      verified = clock();
      const minimumHold = index === durations.length - 1 ? 3000 : 0;
      await pause(Math.max(minimumHold, (position + durations[index] + 0.62 - clock()) * 1000));
    },
    hold: pause,
    highlight: locator => locator.evaluate(element => {
      element.setAttribute('data-demo-highlight', '');
      setTimeout(() => element.removeAttribute('data-demo-highlight'), 3100);
    }),
    click: async locator => {
      await locator.scrollIntoViewIfNeeded();
      const box = await locator.boundingBox();
      if (!box) throw new Error('Could not locate the visible click target.');
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      await page.mouse.move(pointer.x, pointer.y);
      for (let frame = 1; frame <= 17; frame++) {
        const t = frame / 17;
        const progress = t * t * (3 - 2 * t);
        await page.mouse.move(pointer.x + (point.x - pointer.x) * progress,
          pointer.y + (point.y - pointer.y) * progress);
        await pause(14);
      }
      pointer = point;
      await controls.highlight(locator);
      await locator.click();
    },
    type: async (locator, value) => {
      await controls.click(locator);
      await locator.pressSequentially(value, { delay: 52 });
    },
  };

  try {
    await action(page, controls);
    if (start === undefined || cues.length !== durations.length) throw new Error(`Missing recording cues for ${id}.`);
    success = true;
  } finally {
    end = clock();
    await context.close();
    await video.saveAs(path.join(directory, `${id}.webm`));
    await video.delete();
    await fs.writeFile(path.join(directory, `${id}.json`), JSON.stringify({ start, end, cues, success, verified }, null, 2));
  }
}

module.exports = { perform, isolate, installPointer };
