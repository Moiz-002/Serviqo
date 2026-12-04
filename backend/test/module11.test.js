const test = require('node:test');
const assert = require('node:assert/strict');

const assistant = require('../services/assistant');
const assistantController = require('../controllers/assistant');

function response() {
  return {
    statusCode: 200,
    body: undefined,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(value) {
      this.body = value;
      return this;
    },
  };
}

test('assistant detects English, Urdu, and service categories', () => {
  assert.equal(assistant.detectLanguage('I need a plumber', 'en'), 'en');
  assert.equal(assistant.detectLanguage('مجھے پلمبر چاہیے'), 'ur');
  assert.equal(assistant.findCategory('The kitchen tap has a leak'), 'Plumbing');
  assert.equal(assistant.findCategory('Need a ceiling fan wiring repair'), 'Electrical');
});

test('assistant recognizes natural-language requests for posted job statuses', () => {
  const requests = [
    'I need to find how many jobs I have posted and their statuses',
    'How many jobs have I posted and what is the status of each job?',
    'Show me my posted jobs',
    'List all existing jobs I posted',
    'What is the status of my jobs?',
    'میرے پوسٹ کیے گئے کاموں کا حال بتائیں',
  ];
  requests.forEach((request) => {
    assert.equal(assistant.isCustomerJobsRequest(request), true);
  });

  test('assistant recognizes worker-contact and recent-job-bid questions', () => {
    assert.equal(assistant.isCustomerWorkerContactsRequest('how many workers I have been contacted?'), true);
    assert.equal(assistant.isCustomerWorkerContactsRequest('How many workers have I contacted?'), true);
    assert.equal(assistant.isCustomerJobBidsRequest('what is the status of my recently posted new job? Have it received any new bids yet?'), true);
    assert.equal(assistant.isCustomerJobBidsRequest('Has my latest job received any offers?'), true);
  });
});

test('assistant validates a complete job draft and rejects incomplete drafts', () => {
  assert.equal(assistant.validateJobDraft({
    title: 'Plumbing service request',
    description: 'The kitchen tap is leaking and needs professional repair.',
    category: 'Plumbing',
    city: 'Lahore',
    area: 'DHA Phase 6',
    urgency: 'today',
  }), true);
  assert.equal(assistant.validateJobDraft({ title: 'Short' }), false);
});

test('assistant controller validates language and input mode before service work', async () => {
  const invalidLanguage = response();
  await assistantController.sendAssistantMessage({
    body: { text: 'Hello', language: 'fr' },
    user: { _id: 'customer-id', role: 'customer' },
  }, invalidLanguage);
  assert.equal(invalidLanguage.statusCode, 400);

  const invalidMode = response();
  await assistantController.sendAssistantMessage({
    body: { text: 'Hello', language: 'en', inputMode: 'audio-file' },
    user: { _id: 'customer-id', role: 'customer' },
  }, invalidMode);
  assert.equal(invalidMode.statusCode, 400);
});

const catalog = require('../services/assistantCatalog');
const { toolsForRole } = require('../services/assistantTools');
const { resolveAudioType } = require('../services/assistantVoice');
const { rateLimit } = require('../middlewares/rateLimit');

test('assistant catalog normalizes categories, cities, urgency and budget from English, Roman Urdu and Urdu', () => {
  assert.equal(catalog.normalizeCategory('ac & hvac'), 'AC & HVAC');
  assert.equal(catalog.normalizeCategory('پلمبنگ'), 'Plumbing');
  assert.equal(catalog.normalizeCategory('my fridge stopped working'), 'Appliance Repair');
  assert.equal(catalog.normalizeCity('pindi'), 'Rawalpindi');
  assert.equal(catalog.normalizeCity('لاہور'), 'Lahore');
  assert.equal(catalog.normalizeCity('Sargodha'), 'Sargodha');
  assert.equal(catalog.normalizeUrgency('abhi chahiye, urgent'), 'emergency');
  assert.equal(catalog.normalizeUrgency('آج'), 'today');
  assert.equal(catalog.normalizeUrgency('tomorrow morning'), 'scheduled');
  assert.equal(catalog.normalizeBudget('around 7000'), '2,000 - 10,000 PKR');
  assert.equal(catalog.budgetFromEstimate({ min: 800, max: 1500 }), '500 - 2,000 PKR');
  assert.equal(catalog.budgetFromEstimate(null), '2,000 - 10,000 PKR');
});

test('assistant extracts an area and recognizes spoken yes/no confirmations', () => {
  assert.equal(assistant.extractArea('Lahore, area: DHA Phase 6, today'), 'DHA Phase 6');
  assert.equal(assistant.extractArea('علاقہ: گلبرگ'), 'گلبرگ');
  ['yes', 'Confirm.', 'جی ہاں', 'haan', 'theek hai'].forEach((reply) => assert.match(reply, assistant.AFFIRMATIVE));
  ['no', 'cancel', 'نہیں', 'nahi'].forEach((reply) => assert.match(reply, assistant.NEGATIVE));
  assert.doesNotMatch('yes but change the city to Karachi', assistant.AFFIRMATIVE);
});

test('assistant tool lists follow role permissions', () => {
  const customer = toolsForRole('customer').map((tool) => tool.name);
  const worker = toolsForRole('worker').map((tool) => tool.name);
  assert.ok(customer.includes('draft_job_request'));
  assert.ok(customer.includes('get_my_jobs'));
  assert.ok(!customer.includes('find_open_jobs'));
  assert.ok(worker.includes('find_open_jobs'));
  assert.ok(worker.every((name) => !name.startsWith('draft_') && name !== 'get_my_jobs' && name !== 'estimate_price'));
  assert.deepEqual(toolsForRole('admin'), []);
});

test('voice accepts web and mobile recording formats and rejects others', () => {
  assert.equal(resolveAudioType('audio/webm;codecs=opus'), 'audio/webm');
  assert.equal(resolveAudioType('application/octet-stream', 'recording.m4a'), 'audio/mp4');
  assert.equal(resolveAudioType('video/mp4'), 'audio/mp4');
  assert.equal(resolveAudioType('audio/aac'), 'audio/aac');
  assert.equal(resolveAudioType('text/plain', 'notes.txt'), '');
});

test('assistant controller validates confirmations, speech and transcription input', async () => {
  const noFlag = response();
  await assistantController.confirmAssistantAction({ body: { actionId: 'abc' }, user: { _id: 'u', role: 'customer' } }, noFlag);
  assert.equal(noFlag.statusCode, 400);
  const noText = response();
  await assistantController.speakText({ body: { text: ' ' }, query: {}, user: { _id: 'u', role: 'customer' } }, noText);
  assert.equal(noText.statusCode, 400);
  const noAudio = response();
  await assistantController.transcribeAudio({ body: {}, user: { _id: 'u', role: 'customer' } }, noAudio);
  assert.equal(noAudio.statusCode, 400);
});

test('rate limiter allows a burst, then answers 429 with retry hints', () => {
  const limiter = rateLimit({ keyPrefix: 'unit', windowMs: 60_000, max: 2, key: () => 'same-user' });
  const headers = {};
  const res = { ...response(), set(name, value) { headers[name] = value; } };
  let passed = 0;
  for (let i = 0; i < 3; i += 1) limiter({}, res, () => { passed += 1; });
  assert.equal(passed, 2);
  assert.equal(res.statusCode, 429);
  assert.equal(res.body.code, 'RATE_LIMITED');
  assert.ok(Number(headers['Retry-After']) > 0);
});
