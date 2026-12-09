const { test, expect } = require('../../fyp-demo/node_modules/@playwright/test');
const speakeasy = require('../../frontend/node_modules/speakeasy');
const fs = require('node:fs/promises');
const path = require('node:path');

const web = process.env.FYP_WEB;
const api = process.env.FYP_API;
const password = process.env.FYP_PASSWORD;
const directory = path.resolve(__dirname, '../.runtime/web');
const receiptId = '000000000000000000000034';
const sizes = [['desktop', 1440, 960], ['responsive', 390, 844]];
const payment = {
  _id: receiptId, amount: 3200, commissionRate: 0.1, commissionAmount: 320,
  workerPayout: 2880, method: 'safepay', currency: 'PKR', status: 'succeeded',
  reference: 'SQ-SANDBOX-001', receiptNumber: 'SQ-RCPT-001', isSimulated: true,
  gateway: 'safepay', gatewayEnvironment: 'sandbox', environment: 'sandbox',
  job: { title: 'Bathroom tap replacement' }, customer: { name: 'Demo Customer' },
  worker: { name: 'Demo Worker' }, instrumentLabel: 'Safepay sandbox',
  createdAt: '2026-12-07T10:00:00Z',
};

async function pageFor(browser) {
  const context = await browser.newContext({ baseURL: web, locale: 'en-US', serviceWorkers: 'block' });
  const apiOrigin = new URL(api).origin;
  await context.route('**/*', async route => {
    const address = new URL(route.request().url());
    if (![web, apiOrigin].includes(address.origin)) return route.abort();
    if (address.href === api + '/payments/' + receiptId) return route.fulfill({
      json: { payment }, headers: { 'Access-Control-Allow-Origin': web, 'Access-Control-Allow-Credentials': 'true' },
    });
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  await page.emulateMedia({ media: 'screen', reducedMotion: 'reduce' });
  return page;
}

async function request(page, endpoint, data, method = 'POST') {
  const response = await page.request.fetch(api + endpoint, { method, data, timeout: 12_000 });
  if (!response.ok()) throw new Error(endpoint + ' returned ' + response.status());
  return response.json();
}

async function login(page, role) {
  const data = { identifier: `${role}@example.test`, password };
  if (role === 'admin') data.totp = speakeasy.totp({ secret: process.env.ADMIN_2FA_SECRET, encoding: 'base32' });
  return (await request(page, role === 'admin' ? '/auth/admin-login' : '/auth/login', data)).user;
}

async function open(page, route) {
  const navigate = () => page.goto(route, { waitUntil: 'domcontentloaded', timeout: 45_000 });
  const response = await navigate().catch(error => {
    if (!String(error.message).includes('ERR_ABORTED')) throw error;
    return navigate();
  });
  if (response && !response.ok()) throw new Error('Navigation returned ' + response.status());
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 16_000 }).toBe(route.split('?')[0]);
  await page.waitForFunction(() => Array.from(document.querySelectorAll('h1,h2,h3')).some(el => el.getBoundingClientRect().height && el.textContent.trim()), null, { timeout: 18_000 });
}

async function vector(page, slug) {
  await page.addStyleTag({ content: '*, *::before, *::after { animation: none !important; transition: none !important; }' });
  for (const [layout,w,h] of sizes) {
    await page.setViewportSize({ width: w, height: h });
    await page.evaluate(async () => {
      document.scrollingElement.scrollTop = 0;
      await document.fonts.ready;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    });
    const base = path.join(directory, layout, slug);
    await page.screenshot({ path: base + '.png', animations: 'disabled', caret: 'hide' });
    await page.pdf({
      path: base + '.pdf', width: w + 'px', height: h + 'px', printBackground: true,
      pageRanges: '1', margin: { top: 0, right: 0, bottom: 0, left: 0 },
    });
  }
  console.log(slug);
}

test('Export Serviqo web screens for editable design files', async ({ browser }) => {
  if (!web || !api) throw new Error('Start this Playwright task through the isolated FYP runner.');
  const selected = process.env.SERVIQO_DESIGN_ONLY?.split(',').filter(Boolean);
  const existing = await fs.readFile(path.join(directory,'manifest.json'),'utf8').catch(()=>'[]');
  const manifest = new Map((selected ? JSON.parse(existing) : []).map(item => [item.slug, item]));
  for (const [layout] of sizes) await fs.mkdir(path.join(directory, layout), { recursive: true });
  const pages = Object.fromEntries(await Promise.all(['guest','customer','worker','admin'].map(async id => [id, await pageFor(browser)])));
  const { guest, customer, worker, admin } = pages;
  async function item(slug, role, route, title, detail) {
    if (selected && !selected.includes(slug)) return;
    try {
      await open(pages[role], route);
      await detail?.(pages[role]);
      await vector(pages[role], slug);
      manifest.set(slug, { slug, title, role, route: route.replace(/[a-f0-9]{24}/g, ':sample-id') });
    } catch (error) {
      console.log(`${slug}: ${String(error.message).split('\n')[0]}`);
      manifest.set(slug, { slug, title, role, error: String(error.message).split('\n')[0] });
    }
    await fs.writeFile(path.join(directory, 'manifest.json'), JSON.stringify([...manifest.values()], null, 2));
  }
  const batch = async (role, items) => {
    for (const [slug, route, title, detail] of items) await item(slug, role, route, title, detail);
  };
  try {
    await guest.goto('/login');
    const signup = await request(guest, '/auth/signup', {
      name: 'Demo Registration', email: 'registration@example.test', phone: '+923009000123', password, role: 'customer',
    });
    const reset = await request(guest, '/auth/forgot-password', { phone: '+923011000004' });
    await guest.evaluate(({ pending, recovery }) => {
      localStorage.setItem('pendingUserId', pending);
      localStorage.setItem('pendingPhone', '+923009000123');
      localStorage.setItem('resetUserId', recovery);
    }, { pending: signup.userId, recovery: reset.userId });
    const [customerUser, workerUser] = await Promise.all([login(customer,'customer'), login(worker,'worker'), login(admin,'admin')]);
    async function registration(page, type, stage) {
      await page.waitForFunction(() => Array.from(document.querySelectorAll('#role button')).some(
        button => Object.keys(button).some(key => key.startsWith('__reactProps$'))));
      const roleButton = page.locator('#role button').filter({ hasText: type });
      await roleButton.click();
      await expect(roleButton).toHaveAttribute('aria-pressed','true');
      const next = page.locator('form button[type=submit]');
      await next.click();
      await page.locator('#fullName').fill('Demo Registration');
      await page.locator('#phone').fill('3019000222');
      await page.locator('#email').fill('new.registration@example.test');
      if (stage === 'password') {
        await next.click();
        await expect(page.locator('#password')).toBeVisible();
      }
    }
    const details = {
      category: 'plumbing', budgetRange: 'standard', urgency: 'flexible', city: 'Lahore', area: 'Johar Town',
      description: 'Inspect the connection beneath the sink and replace the damaged plumbing fitting. Please check for leaks before leaving.',
    };
    const { job: openJob } = await request(customer, '/jobs', { ...details, title: 'Kitchen sink leak repair' });
    const { job: active } = await request(customer, '/jobs', { ...details, title: 'Bathroom tap replacement' });
    const { job: other } = await request(customer, '/jobs', { ...details, title: 'Replace ceiling fan regulator', category:'electrical', area:'Gulberg' });
    for (const job of [openJob,active]) {
      const { bid } = await request(worker,'/bids',{
        jobId:job._id, amount:job===active?3200:3800, estimatedDays:1,
        proposal:'I can inspect the fitting, replace the connector and test for leaks.',
      });
      if (job === active) await request(customer,`/bids/${bid._id}/accept`,{},'PUT');
    }
    await request(worker,`/jobs/${active._id}/progress`,{step:'on_the_way',note:'I have the replacement fitting and will arrive this afternoon.'},'PATCH');
    const { conversation } = await request(customer, '/messages/conversations', { jobId:active._id, participantId:workerUser._id });
    await request(customer,`/messages/conversations/${conversation._id}`,{text:'Please bring a half-inch connector for the replacement tap.'});
    await request(worker,`/messages/conversations/${conversation._id}`,{text:'I have the fitting and will arrive this afternoon.'});

    await batch('guest', [
      ['home','/','Public home'], ['login','/login','Sign in'], ['signup','/signup','Account role selection'],
      ['signup-details','/signup','Registration details',p=>registration(p,/need work done/i,'details')],
      ['signup-worker','/signup','Worker registration details',p=>registration(p,/find work/i,'details')],
      ['signup-password','/signup','Create account password',p=>registration(p,/need work done/i,'password')],
      ['sign-in-code','/login-otp','Code-based sign in'], ['forgot-password','/forgot-password','Forgot password'],
      ['verify-phone','/verify','Verify phone number'], ['reset-password','/reset-password','Reset password'],
      ['admin-login','/admin/login','Administrator sign in'],
      ['jobs','/jobs','Search available jobs'], ['job-detail',`/jobs/${openJob._id}`,'Public job details'],
      ['worker-public',`/workers/${workerUser._id}`,'Public worker profile'],
      ['privacy','/privacy-policy','Privacy policy'], ['terms','/terms-of-service','Terms of service'],
      ['cookies','/cookie-policy','Cookie policy'],
    ]);
    await batch('customer', [
      ['customer-dashboard','/customer/dashboard','Customer dashboard'],
      ['customer-post-job','/customer/post-job','Post a job'], ['customer-success','/customer/success','Job posted confirmation'],
      ['customer-jobs','/customer/my-jobs','My jobs'],
      ['customer-job-offers',`/customer/job/${openJob._id}`,'Job details and offers'],
      ['customer-job-progress',`/customer/job/${active._id}`,'Job details and progress'],
      ['customer-messages',`/customer/messages?conversation=${conversation._id}`,'Customer messages'],
      ['customer-payments','/customer/payments','Payment history'], ['customer-alerts','/customer/notifications','Customer notifications'],
      ['customer-profile','/customer/profile','Customer profile'], ['payment-receipt',`/receipts/${receiptId}`,'Payment receipt'],
      ['assistant','/customer/dashboard','Serviqo Assistant', p => p.getByRole('button',{name:/show serviqo assistant|ask for help/i}).first().click()],
    ]);
    await batch('worker', [
      ['worker-onboarding','/onboarding','Worker onboarding'], ['worker-dashboard','/worker/dashboard','Worker dashboard'],
      ['worker-profile','/worker/profile','Worker profile'], ['worker-skills','/worker/skills','Skills and services'],
      ['worker-portfolio','/worker/portfolio','Worker portfolio'], ['worker-availability','/worker/availability','Worker availability'],
      ['worker-reviews','/worker/reviews','Worker reviews'],
      ['worker-messages',`/worker/messages?conversation=${conversation._id}`,'Worker messages'],
      ['worker-alerts','/worker/notifications','Worker notifications'], ['worker-earnings','/worker/earnings','Earnings and withdrawals'],
      ['worker-job-offer',`/jobs/${other._id}`,'Worker view of an open job'],
    ]);
    await batch('admin', [
      ['admin-dashboard','/admin/dashboard','Administrator dashboard'], ['admin-users','/admin/users','User management'],
      ['admin-jobs','/admin/jobs','Platform activity'], ['admin-verification','/admin/verification','Worker verification'],
      ['admin-payments','/admin/payments','Payments and withdrawals'], ['admin-disputes','/admin/disputes','Disputes and complaints'],
      ['admin-analytics','/admin/analytics','Analytics and reporting'], ['admin-alerts','/admin/notifications','Administrator notifications'],
    ]);
    void customerUser;
  } finally {
    await Promise.all(Object.values(pages).map(page => page.context().close()));
  }
});
