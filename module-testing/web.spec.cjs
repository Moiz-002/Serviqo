const { test, expect } = require('../fyp-demo/node_modules/@playwright/test');
const { isolate, installPointer } = require('../fyp-demo/lib/presentation.cjs');
const speakeasy = require('../frontend/node_modules/speakeasy');
const fs = require('node:fs/promises');
const path = require('node:path');

const root = __dirname;
const api = process.env.FYP_API;
const password = process.env.FYP_PASSWORD;
const record = process.env.SERVIQO_MODULE_RECORD === '1';
const width = 1920, height = 1080;
const viewport = { width, height };
const raw = path.join(root, 'output', 'raw');
const customerMessage = 'Please bring a half-inch connector for the test repair.';
const proposal = 'I can inspect the pipe, replace the connector, and test for leaks.';
const sample = title => ({ title, description: 'Inspect the leaking plumbing fitting under the kitchen sink and replace the worn connector.',
  category: 'plumbing', urgency: 'flexible', budgetRange: 'standard', city: 'Lahore', area: 'Johar Town' });

async function request(page, endpoint, data, method = data ? 'POST' : 'GET', code = 200) {
  const res = await page.request.fetch(`${api}${endpoint}`, { method, ...(data ? { data } : {}), timeout: 15_000 });
  const parsed = await res.json();
  if (code === 200 && !res.ok() || code !== 200 && res.status() !== code) {
    throw new Error(`${method} ${endpoint} returned ${res.status()}: ${parsed.error || parsed.message || 'unexpected response'}`);
  }
  return parsed;
}

async function login(page, role) {
  const data = { identifier: `${role}@example.test`, password };
  if (role === 'admin') data.totp = speakeasy.totp({ secret: process.env.ADMIN_2FA_SECRET, encoding: 'base32' });
  return (await request(page, role === 'admin' ? '/auth/admin-login' : '/auth/login', data)).user;
}

async function session(browser, caseId) {
  const context = await browser.newContext({ baseURL: process.env.FYP_WEB, viewport, locale: 'en-US', serviceWorkers: 'block',
    ...(record && caseId ? { recordVideo: { dir: path.join(raw, '.capture'), size: viewport } } : {}) });
  await isolate(context);
  if (record && caseId) await context.addInitScript(installPointer);
  const page = await context.newPage();
  page.setDefaultTimeout(9000);
  return page;
}

async function go(page, location, proof) {
  // Compile and serve the Next.js route before timing the client-side mount.
  // A dev-server Fast Refresh on a cold route can interrupt the first mount.
  const warm = await page.request.get(location, { timeout: 45_000 });
  expect(warm.ok()).toBeTruthy();
  for (let attempt=0; attempt<3; attempt++) {
    try {
      const response = await page.goto(location, { waitUntil: 'load', timeout: 30_000 });
      expect(response?.ok()).toBeTruthy();
      await expect.poll(() => new URL(page.url()).pathname, { timeout: 7000 }).toBe(location.split('?')[0]);
      if (proof) await expect(proof).toBeVisible({ timeout: attempt===2 ? 16000 : 5000 });
      break;
    } catch (error) {
      if (attempt===2) throw error;
    }
  }
  await page.evaluate(() => document.fonts.ready);
}

function headings(page, name) {
  return page.getByRole('heading', { name }).first();
}

async function smooth(page, element, click = false) {
  await element.scrollIntoViewIfNeeded();
  const box = await element.boundingBox();
  if (box && record) {
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await page.mouse.move(point.x, point.y, { steps: 19 });
    await element.evaluate(el => {
      el.setAttribute('data-demo-highlight', '');
      setTimeout(() => el.removeAttribute('data-demo-highlight'), 2300);
    });
  }
  if (click) await element.click();
}

async function fixture(customer, worker, title, state = 'open') {
  const { job } = await request(customer, '/jobs', sample(title));
  expect(job.title).toBe(title);
  expect(job.status).toBe('open');
  if (state === 'open') return { job };
  const { bid } = await request(worker, '/bids', { jobId: job._id, amount: 3600, estimatedDays: 1, proposal });
  expect(bid.amount).toBe(3600);
  if (state === 'active') await request(customer, `/bids/${bid._id}/accept`, {}, 'PUT');
  return { job, bid };
}

const cases = {
  '02': async ({page, capture}) => {
    const worker = await login(page,'worker');
    const bio = 'Residential plumbing, fixture installation, and leak repair in Lahore.';
    await request(page, '/worker/profile', { bio, city: 'Lahore', experience: 5 }, 'PUT');
    await request(page, '/worker/skills', { serviceCategory:'Plumbing', skills:['Pipe repair','Fixture installation'] }, 'PUT');
    await go(page, `/workers/${worker._id}`, headings(page,/Demo Worker/i));
    await capture(page.getByText('Pipe repair',{exact:true}), 'Saved specialization on the public profile');
    await go(page, '/worker/availability', headings(page,/availability/i));
    await capture(headings(page,/availability/i), 'Worker availability settings');
  },
  '03': async ({page, capture}) => {
    await login(page,'customer');
    const title = 'Repair a leaking kitchen connector';
    const { job } = await fixture(page, null, title);
    await go(page, '/customer/post-job', headings(page,/post.*job|create.*request/i));
    const input = page.getByPlaceholder('Describe the job in a few words');
    if (await input.count()) {
      await smooth(page,input,true);
      if (record) await input.pressSequentially(title,{delay:38}); else await input.fill(title);
    }
    await capture(headings(page,/post.*job|create.*request/i), 'Customer request form');
    const updated = { ...sample(title), title: 'Replace a leaking kitchen connector' };
    await request(page, `/jobs/${job._id}`, updated, 'PUT');
    await go(page, '/customer/my-jobs', page.getByText(updated.title,{exact:true}).first());
    await capture(page.getByText(updated.title,{exact:true}).first(), 'Edited request appears on the customer list');
  },
  '04': async ({page, auxiliary, capture}) => {
    await login(page,'customer');
    await login(auxiliary,'worker');
    const { job, bid } = await fixture(page, auxiliary, 'Replace a leaking garden tap', 'bid');
    await go(page, `/customer/job/${job._id}`, page.getByText(proposal,{exact:true}).first());
    await capture(page.getByText(proposal,{exact:true}).first(), 'Customer view shows the worker proposal');
    await request(page, `/bids/${bid._id}/accept`, {}, 'PUT');
    const details = await request(page, `/jobs/${job._id}`);
    expect(details.job.status).toBe('active');
  },
  '05': async ({page, auxiliary, capture}) => {
    await login(page,'customer');
    const worker = await login(auxiliary,'worker');
    const { job } = await fixture(page,auxiliary,'Service a faulty bathroom tap','active');
    await request(auxiliary, `/jobs/${job._id}/progress`, { step:'on_the_way', note:'Bringing a replacement tap connector.' }, 'PATCH');
    const { conversation } = await request(page,'/messages/conversations',{jobId:job._id,participantId:worker._id});
    await request(page,`/messages/conversations/${conversation._id}`,{text:customerMessage});
    await request(auxiliary,`/messages/conversations/${conversation._id}`,{text:'I have the connector and will arrive this afternoon.'});
    const tracked = await request(page,`/jobs/${job._id}`);
    expect(tracked.job.status).toBe('active');
    await go(page, `/customer/messages?conversation=${conversation._id}`, page.getByText(customerMessage,{exact:true}));
    await capture(page.getByText(customerMessage,{exact:true}), 'Persisted test message in the conversation');
  },
  '06': async ({page, auxiliary, capture}) => {
    await login(page,'customer'); await login(auxiliary,'worker');
    const { job } = await fixture(page,auxiliary,'Replace a sink mixer for the payment demo','active');
    const {quote} = await request(page, `/payments/jobs/${job._id}/quote`);
    expect(quote.amount).toBe(3600);
    expect(quote.commissionAmount + quote.workerPayout).toBe(quote.amount);
    await go(page,'/customer/payments', headings(page,/paymen|transaction/i));
    await capture(headings(page,/paymen|transaction/i), 'Customer payment history in the web client');
  },
  '08': async ({page, auxiliary, capture}) => {
    await login(page,'admin'); await login(auxiliary,'customer');
    await request(auxiliary,'/admin/analytics',undefined,'GET',403);
    await request(page,'/admin/analytics');
    await request(page,'/admin/users');
    await request(page,'/admin/verifications');
    await go(page,'/admin/dashboard', headings(page,/dashboard|overview/i));
    await capture(headings(page,/dashboard|overview/i), 'Administrator sees platform summaries');
  },
  '09': async ({page, auxiliary, capture}) => {
    await login(page,'customer'); await login(auxiliary,'worker');
    const {job} = await fixture(page,null,'Repair a leaking kitchen tap and connector');
    await request(auxiliary,`/jobs/${job._id}/recommendations`,undefined,'GET',403);
    await go(page,`/customer/job/${job._id}`,page.locator('#worker-recommendations-heading'));
    await capture(page.locator('#worker-recommendations-heading'), 'Owner sees the recommendation consent panel');
    const button = page.locator('section[aria-labelledby="worker-recommendations-heading"] button').first();
    if (await button.isVisible()) {
      await smooth(page,button,true);
      await capture(page.locator('#worker-recommendations-heading'), 'Recommendation request in the customer workflow');
    }
  },
  '10': async ({page, capture}) => {
    await login(page,'customer');
    const details = sample('Estimate the cost of installing a bathroom tap');
    const {estimate} = await request(page,'/pricing/estimate',details);
    expect(estimate.max).toBeGreaterThanOrEqual(estimate.min);
    await go(page,'/customer/post-job',headings(page,/post.*job|create.*request/i));
    const field = page.locator('main textarea').first();
    if (await field.count()) {
      await smooth(page,field,true);
      const description = 'Replace a bathroom tap and check the water connection.';
      if (record) await field.pressSequentially(description,{delay:35}); else await field.fill(description);
    }
    await capture(headings(page,/post.*job|create.*request/i), 'Posting form and Pricing Advisor entry point');
  },
  '11': async ({page, auxiliary, capture}) => {
    await login(page,'customer'); await login(auxiliary,'worker');
    const customer = await request(page,'/assistant/config');
    const worker = await request(auxiliary,'/assistant/config');
    expect(customer.suggestions).not.toEqual(worker.suggestions);
    await go(page,'/customer/dashboard',headings(page,/hello|welcome/i));
    const button = page.getByRole('button',{name:/show serviqo assistant|ask for help/i}).first();
    await smooth(page,button,true);
    const field = page.getByPlaceholder('Ask Serviqo…');
    await expect(field).toBeVisible();
    const prompt = 'Where can I see my jobs?';
    await smooth(page,field,true);
    if (record) await field.pressSequentially(prompt,{delay:42}); else await field.fill(prompt);
    await smooth(page,page.getByRole('button',{name:/send/i}).last(),true);
    await capture(page.getByText(prompt,{exact:true}).last(), 'Customer sends a navigation question');
  },
};

for (const [id, checks] of Object.entries(cases)) {
  test(`M${id}-WEB · browser and isolated API evidence`, async ({ browser }) => {
    if (!api || !password) throw new Error('Launch this suite through fyp-demo/run.cjs');
    if (record) await fs.mkdir(raw,{recursive:true});
    const start = Date.now();
    const [page, auxiliary] = await Promise.all([session(browser,id),session(browser)]);
    const video = page.video();
    const marks = [];
    const capture = async (locator,label) => {
      await expect(locator).toBeVisible();
      await smooth(page,locator);
      if (record) {
        const file = `M${id}-${marks.length+1}.png`;
        await page.screenshot({path:path.join(raw,file),animations:'disabled'});
        const now = (Date.now()-start)/1000;
        await page.waitForTimeout(1600);
        marks.push({ time:now, file, label });
      }
    };
    try {
      await checks({page,auxiliary,capture});
    } finally {
      await Promise.all([page.context().close(),auxiliary.context().close()]);
      if (video) {
        await video.saveAs(path.join(raw,`M${id}.webm`));
        await video.delete();
        await fs.writeFile(path.join(raw,`M${id}.json`),JSON.stringify(marks,null,2));
      }
    }
  });
}
