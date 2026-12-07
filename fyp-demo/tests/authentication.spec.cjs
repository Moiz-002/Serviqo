const { test, expect } = require('@playwright/test');
const { perform, isolate } = require('../lib/presentation.cjs');
const speakeasy = require('../../frontend/node_modules/speakeasy');

const api = process.env.FYP_API;
const password = process.env.FYP_PASSWORD;
const endpoint = name => api + name;
const credentials = role => ({ identifier: `${role}@example.test`, password });
const signIn = page => page.getByRole('button', { name: 'Sign in', exact: true });
const ready = page => expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
const authResponse = (page, route) => page.waitForResponse(response =>
  response.url() === endpoint('/auth/' + route) && response.request().method() === 'POST');

async function submit(page, p, role, suppliedPassword = password) {
  await p.type(page.locator('#identifier'), credentials(role).identifier);
  await p.type(page.locator('#password'), suppliedPassword);
  const response = authResponse(page, 'login');
  await p.click(signIn(page));
  return response;
}

async function dashboard(page, role) {
  await expect(page).toHaveURL(new RegExp(`/${role}/dashboard$`));
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
}

async function cookiesCleared(page) {
  const names = (await page.context().cookies()).map(cookie => cookie.name);
  expect(names).not.toContain('token');
  expect(names).not.toContain('serviqo_session');
}

async function profile(page, status, role) {
  const response = await page.request.get(endpoint('/user/me'));
  expect(response.status()).toBe(status);
  if (role) expect((await response.json()).user.role).toBe(role);
}

function demo(id, name, run) {
  test(`${id} ${name} @video`, async ({ browser, page }) => {
    await perform(browser, page, id, run);
  });
}

demo('AUTH-01', 'Required fields prevent submission', async (page, p) => {
  let requests = 0;
  page.on('request', request => {
    if (request.method() === 'POST' && request.url() === endpoint('/auth/login')) requests++;
  });
  await page.goto('/login');
  await ready(page);
  await p.begin();
  await p.cue(0, async () => {
    await p.click(signIn(page));
    await expect(page.locator('#identifier-error')).toContainText('Enter your mobile number or email.');
    await expect(page.locator('#password-error')).toContainText('Enter your password.');
    await expect(page.locator('#identifier')).toBeFocused();
    expect(requests).toBe(0);
  });
  await p.cue(1, async () => {
    await p.highlight(page.locator('#identifier-error'));
    await p.highlight(page.locator('#password-error'));
    await cookiesCleared(page);
    expect(requests).toBe(0);
  });
});

demo('AUTH-02', 'Incorrect password returns 401 and no session', async (page, p) => {
  const alert = page.locator('form').getByRole('alert');
  await page.goto('/login');
  await ready(page);
  await p.begin();
  await p.cue(0, async () => {
    expect((await submit(page, p, 'customer', 'InvalidDemo!9')).status()).toBe(401);
    await expect(alert).toHaveText('Mobile number or password is not correct.');
    await expect(page).toHaveURL(/\/login$/);
    await cookiesCleared(page);
    await profile(page, 401);
  });
  await p.cue(1, () => p.highlight(alert));
});

demo('AUTH-03', 'Customer reaches dashboard and session survives reload', async (page, p) => {
  await page.goto('/login');
  await ready(page);
  await p.begin();
  await p.cue(0, async () => {
    expect((await submit(page, p, 'customer')).status()).toBe(200);
    await dashboard(page, 'customer');
    await profile(page, 200, 'customer');
  });
  await p.cue(1, async () => {
    await page.reload();
    await dashboard(page, 'customer');
    await profile(page, 200, 'customer');
    const token = (await page.context().cookies()).find(cookie => cookie.name === 'token');
    expect(token?.httpOnly).toBe(true);
    expect(await page.evaluate(() => document.cookie.split('; ').some(item => item.startsWith('token=')))).toBe(false);
    await p.highlight(page.getByRole('heading', { level: 1 }));
  });
});

demo('AUTH-04', 'Worker role routes correctly and cannot access customer or admin areas', async (page, p) => {
  await page.goto('/login');
  await ready(page);
  await p.begin();
  await p.cue(0, async () => {
    await p.click(page.getByRole('button', { name: 'Worker', exact: true }));
    expect((await submit(page, p, 'worker')).status()).toBe(200);
    await dashboard(page, 'worker');
    await profile(page, 200, 'worker');
  });
  await p.cue(1, async () => {
    await p.highlight(page.getByRole('heading', { level: 1 }));
    await page.goto('/customer/dashboard');
    await dashboard(page, 'worker');
    await page.goto('/admin/dashboard');
    await dashboard(page, 'worker');
  });
  await p.cue(2, async () => {
    expect((await page.request.get(endpoint('/admin/analytics'))).status()).toBe(403);
    await p.highlight(page.getByRole('heading', { level: 1 }));
  });
});

demo('AUTH-05', 'Sign out clears browser cookies and blocks later access', async (page, p) => {
  await page.goto('/login');
  await ready(page);
  const direct = { type: (locator, value) => locator.fill(value), click: locator => locator.click() };
  expect((await submit(page, direct, 'customer')).status()).toBe(200);
  await dashboard(page, 'customer');
  await profile(page, 200, 'customer');
  await p.begin();
  await p.cue(0, async () => {
    const response = authResponse(page, 'logout');
    await p.click(page.getByRole('button', { name: 'Sign out', exact: true }).filter({ visible: true }));
    expect((await response).status()).toBe(200);
    await expect(page).toHaveURL(/\/$/);
    await cookiesCleared(page);
  });
  await p.cue(1, async () => {
    await page.goto('/customer/dashboard');
    await expect(page).toHaveURL(/\/login\?role=customer$/);
    await ready(page);
    await profile(page, 401);
    await p.highlight(page.getByRole('heading', { name: 'Welcome back' }));
  });
});

demo('AUTH-06', 'Guest is redirected from each protected role route', async (page, p) => {
  await page.goto('/worker/dashboard');
  await expect(page).toHaveURL(/\/login\?role=worker$/);
  await ready(page);
  await expect(page.getByRole('button', { name: 'Worker', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await p.begin();
  await p.cue(0, async () => {
    await p.highlight(page.getByRole('button', { name: 'Worker', exact: true }));
    await p.hold(1750);
    await page.goto('/customer/dashboard');
    await expect(page).toHaveURL(/\/login\?role=customer$/);
    await ready(page);
    await p.hold(950);
    await page.goto('/admin/dashboard');
    await expect(page).toHaveURL(/\/admin\/login$/);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/admin/i);
  });
  await p.cue(1, async () => {
    await p.highlight(page.getByRole('heading', { level: 1 }));
    await profile(page, 401);
    expect((await page.request.get(endpoint('/admin/analytics'))).status()).toBe(401);
    await cookiesCleared(page);
  });
});

for (const [id, role, national, landing, roleButton] of [
  ['AUTH-07', 'customer', '3019000007', '/customer/dashboard', /hire|customer/i],
  ['AUTH-08', 'worker', '3019000008', '/onboarding', /work|worker/i],
]) {
  test(`${id} ${role} registration and local account verification`, async ({ page, request }) => {
    await isolate(page.context());
    const email = `register-${role}@example.test`;
    await page.goto('/signup');
    await page.getByRole('button', { name: roleButton }).first().click();
    const next = page.locator('form button[type=submit]');
    await next.click();
    await page.locator('#fullName').fill('Pilot Fixture');
    await page.locator('#phone').fill(national);
    await page.locator('#email').fill(email);
    await next.click();
    await page.locator('#password').fill('weak1234');
    await page.locator('#confirmPassword').fill('weak1234');
    await next.click();
    await expect(page.locator('#password-error')).toBeVisible();
    await page.locator('#password').fill(password);
    await page.locator('#confirmPassword').fill(password);
    const registration = authResponse(page, 'signup');
    await next.click();
    const response = await registration;
    expect(response.status()).toBe(201);
    const { userId, otp } = await response.json();
    expect(/^\d{6}$/.test(otp)).toBe(true);
    const login = await request.post(endpoint('/auth/login'), { data: { identifier: email, password } });
    expect(login.status()).toBe(403);
    expect((await login.json()).error).toBe('Account not verified');
    await profile(page, 401);
    const wrong = otp === '000000' ? '111111' : '000000';
    expect((await request.post(endpoint('/auth/verify-otp'), { data: { userId, otp: wrong } })).status()).toBe(400);
    for (const [index, digit] of Array.from(otp).entries()) {
      await page.getByRole('textbox', { name: `Digit ${index + 1} of 6` }).fill(digit);
    }
    await expect(page).toHaveURL(new RegExp(landing + '$'));
    await profile(page, 200, role);
    expect((await request.post(endpoint('/auth/verify-otp'), { data: { userId, otp } })).status()).toBe(400);
  });
}

test('AUTH-09 Password reset replaces the password and consumes the local code', async ({ request }) => {
  const recover = await request.post(endpoint('/auth/forgot-password'), { data: { phone: '+923011000004' } });
  expect(recover.status()).toBe(200);
  const { userId, otp } = await recover.json();
  expect(/^\d{6}$/.test(otp)).toBe(true);
  const reset = data => request.post(endpoint('/auth/reset-password'), { data: { userId, otp, ...data } });
  const newPassword = password + 'X1!';
  expect((await reset({ newPassword, otp: otp === '000000' ? '111111' : '000000' })).status()).toBe(400);
  expect((await reset({ newPassword: 'weakonly' })).status()).toBe(400);
  expect((await reset({ newPassword })).status()).toBe(200);
  expect((await reset({ newPassword })).status()).toBe(400);
  expect((await request.post(endpoint('/auth/login'), { data: credentials('recovery') })).status()).toBe(401);
  const login = await request.post(endpoint('/auth/login'), { data: { ...credentials('recovery'), password: newPassword } });
  expect(login.status()).toBe(200);
  expect((await login.json()).user.role).toBe('customer');
});

test('AUTH-10 Admin credentials and authenticator are required before an admin session', async ({ page }) => {
  await isolate(page.context());
  const login = await page.request.post(endpoint('/auth/login'), { data: credentials('admin') });
  expect(login.status()).toBe(403);
  await page.goto('/admin/login');
  await page.locator('input[type=email]').fill(credentials('admin').identifier);
  await page.locator('input[type=password]').fill(password);
  await page.locator('button[type=submit]').click();
  const firstDigit = page.getByRole('textbox', { name: 'Digit 1 of 6' });
  await expect(firstDigit).toBeVisible();
  await profile(page, 401);
  const totp = speakeasy.totp({ secret: process.env.ADMIN_2FA_SECRET, encoding: 'base32' });
  for (const [index, digit] of Array.from(totp).entries()) {
    await page.getByRole('textbox', { name: `Digit ${index + 1} of 6` }).fill(digit);
  }
  await expect(page).toHaveURL(/\/admin\/dashboard$/);
  await profile(page, 200, 'admin');
  expect((await page.request.get(endpoint('/admin/analytics'))).status()).toBe(200);
});
