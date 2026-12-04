// End-to-end test for Module 11 (AI voice and chatbot assistant).
// Part 1 runs the deterministic rules engine (AI disabled), part 2 drives the
// Gemini agent path against a stand-in AI service, part 3 covers voice.
//
// Run with: npm run test:e2e

const test = require('node:test');
const assert = require('node:assert/strict');

process.env.PRICING_AI_ENABLED = 'false';
process.env.ASSISTANT_AI_ENABLED = 'false';

const { createHarness, startStubAiService } = require('./helpers');
const Job = require('../models/Job');
const Bid = require('../models/Bid');
const AssistantAction = require('../models/AssistantAction');
const AssistantMessage = require('../models/AssistantMessage');

const h = createHarness('serviqo_m11_e2e');
test.before(h.start);
test.after(h.stop);

function say(token, text, extra = {}) {
  return h.api('/assistant/message', { token, method: 'POST', body: { text, ...extra } });
}

test('Module 11 assistant end-to-end', async (t) => {
  if (h.skipReason) {
    t.skip(h.skipReason);
    return;
  }
  const customer = await h.createUser('customer', { name: 'Ayesha Khan' });
  const otherCustomer = await h.createUser('customer');
  const worker = await h.createUser('worker');
  const admin = await h.createUser('admin');

  await t.test('FE-8: requires authentication and a customer or worker role', async () => {
    assert.equal((await h.api('/assistant/message', { method: 'POST', body: { text: 'hi' } })).status, 401);
    assert.equal((await say(admin.token, 'hi')).status, 403);
    assert.equal((await say(customer.token, '')).status, 400);
    assert.equal((await say(customer.token, 'x'.repeat(2001))).status, 400);
    assert.equal((await say(customer.token, 'hi', { language: 'fr' })).status, 400);
    assert.equal((await say(customer.token, 'hi', { conversationId: 'not-an-id' })).status, 400);
  });

  await t.test('config describes languages, voice and role-specific suggestions for clients', async () => {
    const res = await h.api('/assistant/config', { token: customer.token });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.languages.map((item) => item.code), ['en', 'ur']);
    assert.equal(res.body.ai, false);
    assert.ok(res.body.voice.acceptedAudioTypes.includes('audio/mp4'));
    assert.ok(res.body.categories.some((category) => category.name === 'Plumbing'));
    assert.equal(res.body.role, 'customer');
  });

  let conversationId;
  let actionId;
  await t.test('FE-4/FE-5: rules engine collects job details over several turns', async () => {
    const first = await say(customer.token, 'I need a plumber, my kitchen tap is leaking badly');
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.equal(first.body.mode, 'rules');
    assert.equal(first.body.language, 'en');
    assert.match(first.body.reply, /city/i);
    conversationId = first.body.conversationId;

    const second = await say(customer.token, 'Lahore', { conversationId });
    assert.match(second.body.reply, /area/i);
    const third = await say(customer.token, 'area: DHA Phase 6', { conversationId });
    assert.match(third.body.reply, /how soon/i);
    const fourth = await say(customer.token, 'today please', { conversationId });
    assert.equal(fourth.status, 200);
    assert.ok(fourth.body.pendingAction, JSON.stringify(fourth.body));
    assert.equal(fourth.body.pendingAction.action, 'create_job');
    assert.equal(fourth.body.pendingAction.payload.category, 'Plumbing');
    assert.equal(fourth.body.pendingAction.payload.city, 'Lahore');
    assert.equal(fourth.body.pendingAction.payload.area, 'DHA Phase 6');
    assert.equal(fourth.body.pendingAction.payload.urgency, 'today');
    assert.ok(fourth.body.pendingAction.payload.budgetRange);
    actionId = fourth.body.pendingAction.id;
  });

  await t.test('FE-9: nothing is submitted before confirmation, and only the owner can confirm once', async () => {
    assert.equal(await Job.countDocuments({ customer: customer.user._id }), 0);
    const stranger = await h.api('/assistant/confirm', { token: otherCustomer.token, method: 'POST', body: { actionId, confirmed: true } });
    assert.equal(stranger.status, 404);
    assert.equal((await h.api('/assistant/confirm', { token: customer.token, method: 'POST', body: { actionId } })).status, 400);

    const confirmed = await h.api('/assistant/confirm', { token: customer.token, method: 'POST', body: { actionId, confirmed: true } });
    assert.equal(confirmed.status, 200, JSON.stringify(confirmed.body));
    assert.equal(confirmed.body.status, 'confirmed');
    const job = await Job.findById(confirmed.body.job._id).lean();
    assert.equal(String(job.customer), String(customer.user._id));
    assert.equal(job.location.area, 'DHA Phase 6');
    assert.equal(job.status, 'open');

    const again = await h.api('/assistant/confirm', { token: customer.token, method: 'POST', body: { actionId, confirmed: true } });
    assert.equal(again.status, 409);
    assert.equal(await Job.countDocuments({ customer: customer.user._id }), 1);
  });

  await t.test('expired confirmations are refused', async () => {
    const action = await AssistantAction.create({
      conversation: conversationId,
      user: customer.user._id,
      action: 'create_job',
      payload: { title: 'Expired job request', description: 'x'.repeat(30), category: 'Plumbing', city: 'Lahore', area: 'A', urgency: 'today', budgetRange: '500 - 2,000 PKR' },
      expiresAt: new Date(Date.now() - 1000),
    });
    const res = await h.api('/assistant/confirm', { token: customer.token, method: 'POST', body: { actionId: String(action._id), confirmed: true } });
    assert.equal(res.status, 410);
    assert.equal(await Job.countDocuments({ title: 'Expired job request' }), 0);
  });

  await t.test('FE-2/FE-6: Urdu questions get Urdu answers from the user\'s own data', async () => {
    const res = await say(customer.token, 'میرے کام دکھائیں');
    assert.equal(res.status, 200);
    assert.equal(res.body.language, 'ur');
    assert.match(res.body.reply, /[؀-ۿ]/u);
    assert.equal(res.body.data.jobs.length, 1);
    const other = await say(otherCustomer.token, 'show my jobs');
    assert.match(other.body.reply, /not posted any jobs/);
  });

  await t.test('FE-6/FE-8: workers see open jobs and their own bids, never customer tools', async () => {
    const jobs = await say(worker.token, 'find open jobs in Lahore');
    assert.equal(jobs.status, 200);
    assert.equal(jobs.body.data.jobs.length, 1);
    assert.equal(jobs.body.data.jobs[0].location.city, 'Lahore');
    assert.equal(jobs.body.pendingAction, null);

    const job = jobs.body.data.jobs[0];
    await Bid.create({ job: job._id, worker: worker.user._id, amount: 1800, proposal: 'I can fix it today.', estimatedDays: 1 });
    const bids = await say(worker.token, 'show my bids');
    assert.match(bids.body.reply, /1 bid/);
    assert.equal(bids.body.data.bids[0].amount, 1800);

    const sneaky = await say(worker.token, 'I need a plumber to fix my leaking tap in Lahore, area: Gulberg, today');
    assert.equal(sneaky.body.pendingAction, null);
    assert.equal(await AssistantAction.countDocuments({ user: worker.user._id }), 0);
  });

  await t.test('FE-7: navigation help points to real screens for the role', async () => {
    const res = await say(customer.token, 'How do I accept a bid?');
    assert.match(res.body.reply, /Accept/);
    assert.ok(res.body.data.navigation.some((entry) => entry.path.startsWith('/customer/job')));
    const workerHelp = await say(worker.token, 'how do I get verified with my CNIC?');
    assert.ok(workerHelp.body.data.navigation.some((entry) => entry.screen === 'onboarding'));
  });

  await t.test('a spoken "yes" confirms the open card and "no" cancels it', async () => {
    const draft = await say(customer.token, 'I need an electrician to install two ceiling fans in Lahore, area: Model Town, emergency');
    assert.ok(draft.body.pendingAction, JSON.stringify(draft.body));
    const yes = await say(customer.token, 'جی ہاں', { conversationId: draft.body.conversationId, inputMode: 'voice' });
    assert.equal(yes.body.confirmation.status, 'confirmed');
    assert.equal(await Job.countDocuments({ customer: customer.user._id, category: 'Electrical' }), 1);

    const second = await say(customer.token, 'I need a cleaner for deep cleaning of my house in Lahore, area: Johar Town, flexible');
    const no = await say(customer.token, 'no', { conversationId: second.body.conversationId });
    assert.equal(no.body.confirmation.status, 'cancelled');
    assert.equal(await Job.countDocuments({ customer: customer.user._id, category: 'Cleaning' }), 0);
  });

  await t.test('conversation history is private and can be paged and deleted', async () => {
    const list = await h.api('/assistant/conversations', { token: customer.token });
    assert.ok(list.body.conversations.length >= 1);
    const history = await h.api(`/assistant/conversations/${conversationId}`, { token: customer.token });
    assert.equal(history.status, 200);
    assert.ok(history.body.messages.length >= 8);
    assert.ok(history.body.messages.every((message) => ['user', 'assistant'].includes(message.sender)));
    assert.equal((await h.api(`/assistant/conversations/${conversationId}`, { token: otherCustomer.token })).status, 404);
    assert.equal((await say(otherCustomer.token, 'hello', { conversationId })).status, 404);
    assert.equal((await h.api(`/assistant/conversations/${conversationId}`, { token: otherCustomer.token, method: 'DELETE' })).status, 404);
    assert.equal((await h.api(`/assistant/conversations/${conversationId}`, { token: customer.token, method: 'DELETE' })).status, 200);
    assert.equal(await AssistantMessage.countDocuments({ conversation: conversationId }), 0);
  });

  await t.test('voice endpoints report unavailability cleanly when the AI service is down', async () => {
    process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
    const audio = new Blob([Buffer.alloc(2000, 1)], { type: 'audio/mp4' });
    const res = await h.api('/assistant/transcribe', { token: customer.token, method: 'POST', form: { audio: { blob: audio, filename: 'clip.m4a' }, language: 'en' } });
    assert.equal(res.status, 503);
    const speak = await h.api('/assistant/speak', { token: customer.token, method: 'POST', body: { text: 'Hello' } });
    assert.equal(speak.status, 503);
    delete process.env.AI_SERVICE_URL;
  });

  await t.test('Gemini agent path (stand-in AI service)', async (tt) => {
    const customerTools = [];
    const workerTools = [];
    const stub = await startStubAiService(async (url, body) => {
      if (url === '/v1/assistant/plan') {
        (body.role === 'customer' ? customerTools : workerTools).push(body.tools.map((tool) => tool.name));
        if (body.message === 'boom') return { status: 500, json: { detail: 'upstream failure' } };
        if (!body.toolResults.length) {
          if (/my jobs/i.test(body.message)) return { json: { reply: '', toolCalls: [{ name: 'get_my_jobs', args: {} }] } };
          if (/post it/i.test(body.message)) {
            return { json: { reply: '', toolCalls: [{ name: 'draft_job_request', args: { title: 'Fix AC not cooling', description: 'My split AC is running but not cooling at all since yesterday.', category: 'AC & HVAC', city: 'Lahore', area: 'Gulberg III', urgency: 'today' } }] } };
          }
          if (/rename/i.test(body.message)) {
            const jobId = /job (\w+)/.exec(body.message)[1];
            return { json: { reply: '', toolCalls: [{ name: 'draft_job_update', args: { jobId, title: 'Urgent kitchen tap repair' } }] } };
          }
          if (/cancel/i.test(body.message)) {
            const jobId = /job (\w+)/.exec(body.message)[1];
            return { json: { reply: '', toolCalls: [{ name: 'draft_job_cancel', args: { jobId } }] } };
          }
          if (/peek/i.test(body.message)) return { json: { reply: '', toolCalls: [{ name: 'get_my_jobs', args: {} }] } };
          return { json: { reply: 'Plumbing is the right category for a leaking tap.', toolCalls: [] } };
        }
        const result = JSON.parse(body.toolResults[0].result);
        if (result.error) return { json: { reply: `Sorry: ${result.error}`, toolCalls: [] } };
        if (body.toolResults[0].name === 'get_my_jobs') return { json: { reply: `You have ${result.total} jobs.`, toolCalls: [] } };
        return { json: { reply: 'Please review the card and press Confirm.', toolCalls: [] } };
      }
      if (url === '/v1/assistant/transcribe') {
        assert.ok(Buffer.from(body.audioBase64, 'base64').length > 0);
        return { json: { text: body.language === 'ur' ? 'میرے کام دکھائیں' : 'show my jobs', language: body.language } };
      }
      if (url === '/v1/assistant/speak') {
        return { json: { audioBase64: Buffer.from('RIFF0000WAVEfmt ').toString('base64'), mimeType: 'audio/wav' } };
      }
      return { status: 404, json: { detail: 'unknown' } };
    });
    process.env.ASSISTANT_AI_ENABLED = 'true';
    process.env.AI_SERVICE_URL = stub.url;
    process.env.AI_SERVICE_TOKEN = 'e2e-service-token';
    tt.after(async () => {
      process.env.ASSISTANT_AI_ENABLED = 'false';
      delete process.env.AI_SERVICE_URL;
      delete process.env.AI_SERVICE_TOKEN;
      await stub.close();
    });

    await tt.test('tool calls run with the caller\'s permissions and the model writes the reply', async () => {
      const res = await say(customer.token, 'what are my jobs?', { pagePath: '/customer/dashboard' });
      assert.equal(res.status, 200, JSON.stringify(res.body));
      assert.equal(res.body.mode, 'ai');
      assert.equal(res.body.reply, 'You have 2 jobs.');
      assert.equal(res.body.data.jobs.length, 2);
      const planCalls = stub.requests.filter((request) => request.url === '/v1/assistant/plan');
      assert.equal(planCalls[0].authorization, 'Bearer e2e-service-token');
      assert.equal(planCalls[0].body.pagePath, '/customer/dashboard');
      assert.equal(planCalls[0].body.userName, 'Ayesha');
      assert.equal(JSON.parse(planCalls[1].body.toolResults[0].result).total, 2);
    });

    await tt.test('role tool lists never expose customer write tools to workers', async () => {
      await say(worker.token, 'peek at my jobs');
      assert.ok(customerTools[0].includes('draft_job_request'));
      const offered = workerTools[0];
      assert.ok(offered.includes('find_open_jobs'));
      assert.ok(!offered.some((name) => name.startsWith('draft_') || name === 'get_my_jobs'));
      const last = stub.requests.filter((request) => request.url === '/v1/assistant/plan').at(-1);
      assert.match(JSON.parse(last.body.toolResults[0].result).error, /not available/);
    });

    await tt.test('the agent can draft, update and cancel jobs only through confirmation', async () => {
      const draft = await say(customer.token, 'post it');
      assert.equal(draft.body.pendingAction.action, 'create_job');
      assert.equal(draft.body.pendingAction.payload.category, 'AC & HVAC');
      assert.equal(await Job.countDocuments({ category: 'AC & HVAC' }), 0);
      await h.api('/assistant/confirm', { token: customer.token, method: 'POST', body: { actionId: draft.body.pendingAction.id, confirmed: true } });
      assert.equal(await Job.countDocuments({ category: 'AC & HVAC' }), 1);

      const tapJob = await Job.findOne({ customer: customer.user._id, category: 'Plumbing' });
      const rename = await say(customer.token, `rename job ${tapJob._id}`);
      assert.equal(rename.body.pendingAction.action, 'update_job');
      assert.equal((await Job.findById(tapJob._id)).title, tapJob.title);
      await h.api('/assistant/confirm', { token: customer.token, method: 'POST', body: { actionId: rename.body.pendingAction.id, confirmed: true } });
      assert.equal((await Job.findById(tapJob._id)).title, 'Urgent kitchen tap repair');

      const hijack = await say(otherCustomer.token, `cancel job ${tapJob._id}`);
      assert.equal(hijack.body.pendingAction, null);
      assert.match(hijack.body.reply, /not found/);

      const cancel = await say(customer.token, `cancel job ${tapJob._id}`);
      await h.api('/assistant/confirm', { token: customer.token, method: 'POST', body: { actionId: cancel.body.pendingAction.id, confirmed: true } });
      assert.equal((await Job.findById(tapJob._id)).status, 'cancelled');
      assert.equal((await Bid.findOne({ job: tapJob._id })).status, 'rejected');
    });

    await tt.test('an AI outage falls back to the rules engine', async () => {
      const res = await say(customer.token, 'boom');
      assert.equal(res.status, 200);
      assert.equal(res.body.mode, 'rules');
      assert.ok(res.body.reply.length > 0);
    });

    await tt.test('FE-3: voice clips from web and Flutter are transcribed; replies can be spoken', async () => {
      const m4a = new Blob([Buffer.alloc(4000, 7)], { type: 'application/octet-stream' });
      const multipart = await h.api('/assistant/transcribe', { token: customer.token, method: 'POST', form: { audio: { blob: m4a, filename: 'voice.m4a' }, language: 'ur' } });
      assert.equal(multipart.status, 200, JSON.stringify(multipart.body));
      assert.equal(multipart.body.text, 'میرے کام دکھائیں');
      assert.equal(stub.requests.at(-1).body.mimeType, 'audio/mp4');

      const json = await h.api('/assistant/transcribe', { token: customer.token, method: 'POST', body: { audioBase64: Buffer.alloc(3000, 3).toString('base64'), mimeType: 'audio/webm;codecs=opus' } });
      assert.equal(json.status, 200);
      assert.equal(json.body.text, 'show my jobs');

      const unsupported = await h.api('/assistant/transcribe', { token: customer.token, method: 'POST', form: { audio: { blob: new Blob(['x'], { type: 'text/plain' }), filename: 'notes.txt' } } });
      assert.equal(unsupported.status, 415);
      const huge = await h.api('/assistant/transcribe', { token: customer.token, method: 'POST', form: { audio: { blob: new Blob([Buffer.alloc(2 * 1024 * 1024 + 10)], { type: 'audio/wav' }), filename: 'long.wav' } } });
      assert.equal(huge.status, 413);
      assert.equal((await h.api('/assistant/transcribe', { token: customer.token, method: 'POST', body: {} })).status, 400);

      const speech = await h.api('/assistant/speak', { token: customer.token, method: 'POST', body: { text: 'آپ کے دو کام ہیں', language: 'ur' } });
      assert.equal(speech.status, 200);
      assert.equal(speech.body.mimeType, 'audio/wav');
      const binary = await h.api('/assistant/speak?format=binary', { token: customer.token, method: 'POST', body: { text: 'آپ کے دو کام ہیں', language: 'ur' } });
      assert.equal(binary.headers.get('content-type'), 'audio/wav');
      assert.equal(binary.body.subarray(0, 4).toString(), 'RIFF');
      assert.equal(stub.requests.filter((request) => request.url === '/v1/assistant/speak').length, 1, 'second identical request is served from cache');
    });
  });
});
