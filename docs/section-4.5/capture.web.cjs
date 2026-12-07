const { test, expect } = require('../../fyp-demo/node_modules/@playwright/test');
const speakeasy = require('../../frontend/node_modules/speakeasy');
const { mkdir } = require('node:fs/promises');
const path = require('node:path');

const origin = process.env.FYP_WEB;
const api = process.env.FYP_API;
const folder = path.join(__dirname, 'figures');
const password = process.env.FYP_PASSWORD;

async function session(browser) {
  const context = await browser.newContext({
    baseURL: origin,
    viewport: { width: 1440, height: 960 },
    deviceScaleFactor: 2,
    locale: 'en-US',
    serviceWorkers: 'block',
  });
  const allowed = [origin, new URL(api).origin];
  await context.route('**/*', route => allowed.includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort());
  return context.newPage();
}

async function open(page, route, heading) {
  await page.goto(route, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: heading }).first()).toBeVisible();
}

async function shot(page, file, area = page) {
  await page.evaluate(() => document.fonts.ready);
  await area.screenshot({ path: path.join(folder, file + '.png'), animations: 'disabled', caret: 'hide', timeout: 25_000 });
  console.log(file);
}

async function login(page, role) {
  const data = { identifier: `${role}@example.test`, password };
  const endpoint = role === 'admin' ? '/auth/admin-login' : '/auth/login';
  if (role === 'admin') {
    data.totp = speakeasy.totp({ secret: process.env.ADMIN_2FA_SECRET, encoding: 'base32' });
  }
  return (await post(page, endpoint, data)).user;
}

async function post(page, route, data, method = 'POST') {
  const response = await page.request.fetch(api + route, { method, data });
  if (!response.ok()) throw new Error(`${method} ${route} returned ${response.status()}.`);
  return response.json();
}

test('Capture current web interfaces using the isolated FYP backend', async ({ browser }) => {
  if (!origin || !api || !password) throw new Error('Run the Playwright config via fyp-demo/run.cjs.');
  await mkdir(folder, { recursive: true });
  const customer = await session(browser);
  const worker = await session(browser);
  const admin = await session(browser);
  const missed = [];
  async function capture(file, page, work) {
    try {
      const target = await work();
      await shot(page, file, target || page);
    } catch (error) {
      missed.push(file);
      console.log(`${file}: ${error.message}`);
    }
  }
  async function openPublicHome() {
    await open(customer, '/', /./);
    await expect(customer.getByRole('banner').getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  }
  try {
    if (process.env.SERVIQO_DOC_OTP === '1') {
      await capture('fig-4-38-web-code-sign-in', customer, () => open(customer, '/login-otp', /sign in|log in|code/i));
      await capture('fig-4-21-web-home', customer, openPublicHome);
      expect(missed).toEqual([]);
      return;
    }
    const extra = process.env.SERVIQO_DOC_EXTRA === '1';
    if (extra) {
      await capture('fig-4-21-web-home', customer, openPublicHome);
      for (const [file, route, heading] of [
        ['fig-4-22-web-password-recovery', '/forgot-password', /password/i],
        ['fig-4-35-web-admin-login', '/admin/login', /serviqo admin/i],
      ]) {
        await capture(file, customer, () => open(customer, route, heading));
      }
    } else {
      await open(customer, '/signup', /how will you use serviqo/i);
      await shot(customer, 'fig-4-01-web-registration');
      await open(customer, '/login', 'Welcome back');
      await shot(customer, 'fig-4-02-web-login');
    }
    await login(customer, 'customer');
    const workerUser = await login(worker, 'worker');
    await login(admin, 'admin');

    const jobTemplate = {
      description: 'Water collects beneath the kitchen sink. Please inspect the leaking connection and replace or reseal the fitting.',
      category: 'plumbing',
      budgetRange: 'standard',
      urgency: 'flexible',
      city: 'Lahore',
      area: 'Johar Town',
      quantity: 1,
    };
    const { job: openJob } = await post(customer, '/jobs', { ...jobTemplate, title: 'Kitchen sink leak repair' });
    const { job: activeJob } = await post(customer, '/jobs', { ...jobTemplate, title: 'Bathroom tap replacement' });
    const offer = (job, amount) => post(worker, '/bids', {
      jobId: job._id, amount, estimatedDays: 1,
      proposal: 'I can inspect the fitting, replace the damaged connector and check for leaks before I leave.',
    });
    await offer(openJob, 3800);
    const { bid } = await offer(activeJob, 3200);
    await post(customer, `/bids/${bid._id}/accept`, {}, 'PUT');
    await post(worker, `/jobs/${activeJob._id}/progress`, {
      step: 'on_the_way', note: 'I have the replacement fitting and will arrive this afternoon.',
    }, 'PATCH');
    const { conversation } = await post(customer, '/messages/conversations', {
      jobId: activeJob._id, participantId: workerUser._id,
    });
    const chat = `/messages/conversations/${conversation._id}`;
    await post(customer, chat, { text: 'Please bring a half-inch connector for the replacement tap.' });
    await post(worker, chat, { text: 'I have the connector and will arrive this afternoon.' });

    if (extra) {
      for (const [file, page, route, heading] of [
        ['fig-4-23-web-worker-profile', worker, '/worker/profile', /profile/i],
        ['fig-4-24-web-alerts', customer, '/customer/notifications', /alerts|notifications/i],
        ['fig-4-25-web-worker-earnings', worker, '/worker/earnings', 'Earnings'],
        ['fig-4-26-web-admin-users', admin, '/admin/users', 'User Management'],
        ['fig-4-27-web-admin-payments', admin, '/admin/payments', 'Payments'],
        ['fig-4-28-web-admin-disputes', admin, '/admin/disputes', 'Disputes & Complaints'],
        ['fig-4-36-web-admin-analytics', admin, '/admin/analytics', 'Analytics & Reporting'],
      ]) {
        await capture(file, page, () => open(page, route, heading));
      }
      expect(missed).toEqual([]);
      return;
    }

    await capture('fig-4-03-web-onboarding', worker, () => open(worker, '/onboarding', 'Tell customers about yourself'));
    await capture('fig-4-04-web-customer-dashboard', customer, async () => {
      await open(customer, '/customer/dashboard', /hello|welcome/i);
      await expect(customer.getByText(openJob.title, { exact: true }).first()).toBeVisible();
    });
    await capture('fig-4-05-web-post-job', customer, () => open(customer, '/customer/post-job', 'Post your job'));
    await capture('fig-4-06-web-worker-dashboard', worker, async () => {
      await open(worker, '/worker/dashboard', /demo/i);
      await expect(worker.getByText(activeJob.title, { exact: true }).first()).toBeVisible();
    });
    await capture('fig-4-07-web-admin-dashboard', admin, () => open(admin, '/admin/dashboard', 'Dashboard Overview'));

    const publicPage = await session(browser);
    try {
      await capture('fig-4-10-web-job-discovery', publicPage, async () => {
        await publicPage.goto('/jobs', { waitUntil: 'domcontentloaded' });
        await expect(publicPage.getByText(openJob.title, { exact: true }).first()).toBeVisible();
      });
    } finally {
      await publicPage.context().close();
    }
    await capture('fig-4-11-web-proposals', customer, async () => {
      await open(customer, `/customer/job/${openJob._id}`, openJob.title);
      await expect(customer.getByText('I can inspect the fitting, replace the damaged connector and check for leaks before I leave.', { exact: true })).toBeVisible();
      return customer.getByRole('heading', { name: 'Offers received' }).locator('../..');
    });
    await capture('fig-4-15a-web-pricing-advisor', customer, async () => {
      const guidance = customer.getByRole('heading', { name: 'Price guidance for this job' });
      await expect(guidance).toBeVisible();
      return guidance.locator('xpath=ancestor::section[1]');
    });
    await capture('fig-4-15b-web-recommendations', customer, async () => {
      const recommendations = customer.locator('section[aria-labelledby="worker-recommendations-heading"]');
      await expect(recommendations).toBeVisible();
      return recommendations;
    });
    await capture('fig-4-12-web-job-tracking', customer, async () => {
      await open(customer, `/customer/job/${activeJob._id}`, activeJob.title);
      const progress = customer.getByText('I have the replacement fitting and will arrive this afternoon.', { exact: true });
      await expect(progress).toBeVisible();
      return progress.locator('xpath=ancestor::section[1]');
    });
    await capture('fig-4-13-web-messaging', customer, async () => {
      await customer.goto(`/customer/messages?conversation=${conversation._id}`, { waitUntil: 'domcontentloaded' });
      await expect(customer.getByText('Please bring a half-inch connector for the replacement tap.', { exact: true })).toBeVisible();
    });
    await capture('fig-4-14-web-payment-history', customer, () => open(customer, '/customer/payments', 'Payments'));
    await capture('fig-4-17-web-worker-verification', admin, () => open(admin, '/admin/verification', 'Worker Verification'));
    await capture('fig-4-20-web-admin-jobs', admin, async () => {
      await open(admin, '/admin/jobs', /jobs/i);
      await expect(admin.getByText(openJob.title, { exact: true }).first()).toBeVisible();
    });
    await capture('fig-4-16-web-assistant', customer, async () => {
      await open(customer, '/customer/dashboard', /hello|welcome/i);
      await customer.getByRole('button', { name: /show serviqo assistant|ask for help/i }).first().click();
      const panel = customer.getByRole('region', { name: 'Serviqo Assistant' });
      await expect(panel).toBeVisible();
      return panel;
    });
    expect(missed).toEqual([]);
  } finally {
    await Promise.all([customer, worker, admin].map(page => page.context().close()));
  }
});
