const test = require('node:test');
const assert = require('node:assert/strict');
const v = require('../services/voiceRegistration');
const controller = require('../controllers/voiceRegistration');

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; },
  };
}

test('phone numbers are understood from Urdu words, Urdu digits and plain digits', () => {
  assert.equal(v.parsePhone('صفر تین سو ایک دو تین چار پانچ چھ سات'), '3001234567');
  assert.equal(v.parsePhone('۰۳۴۵۱۲۳۴۵۶۷'), '3451234567');
  assert.equal(v.parsePhone('0321 4567890'), '3214567890');
  assert.equal(v.parsePhone('+92 300 1234567'), '3001234567');
  assert.equal(v.parsePhone('zero three double one two three four five six seven eight'), '3112345678');
  assert.equal(v.parsePhone('ایک دو تین'), null);
});

test('yes/no answers treat "جی نہیں" as no', () => {
  assert.equal(v.parseYesNo('جی ہاں'), true);
  assert.equal(v.parseYesNo('ٹھیک ہے'), true);
  assert.equal(v.parseYesNo('جی نہیں'), false);
  assert.equal(v.parseYesNo('no, wrong'), false);
  assert.equal(v.parseYesNo('now'), null);
});

test('experience maps spoken years to onboarding buckets', () => {
  assert.equal(v.parseExperience('ایک سال سے کم'), 'less-1');
  assert.equal(v.parseExperience('دو سال'), '1-2');
  assert.equal(v.parseExperience('پانچ سال'), '3-5');
  assert.equal(v.parseExperience('8 saal'), '6-10');
  assert.equal(v.parseExperience('بیس سال'), '10');
  assert.equal(v.parseExperience('پتہ نہیں'), null);
});

test('city and trade keywords are matched in Urdu and English', () => {
  assert.equal(v.parseCity('میں پنڈی میں رہتا ہوں'), 'Rawalpindi');
  assert.equal(v.parseCity('Lahore'), 'Lahore');
  assert.equal(v.parseCategory('میں پلمبر ہوں'), 'plumbing');
  assert.equal(v.parseCategory('بجلی کا کام'), 'electrical');
  assert.equal(v.parseCategory('AC ka kaam'), 'hvac');
});

test('names drop filler words and reject non-names', () => {
  assert.equal(v.parseName('میرا نام محمد اسلم ہے'), 'محمد اسلم');
  assert.equal(v.parseName('my name is Ali Raza'), 'Ali Raza');
  assert.equal(v.parseName('0300 1234567'), null);
});

test('extract validates the field and reports what it understood', async () => {
  const bad = response();
  await controller.extract({ body: { field: 'password', transcript: 'x' } }, bad);
  assert.equal(bad.statusCode, 400);

  const res = response();
  await controller.extract({ body: { field: 'phone', transcript: 'صفر تین سو ایک دو تین چار پانچ چھ سات' } }, res);
  assert.equal(res.body.value, '3001234567');
  assert.equal(res.body.understood, true);
});

test('public speech is limited to short prompts', async () => {
  const res = response();
  await controller.speakPrompt({ body: { text: 'x'.repeat(301), language: 'ur' } }, res);
  assert.equal(res.statusCode, 400);
});

test('spoken verification codes become digits', () => {
  assert.equal(v.parseCode('ایک دو تین چار پانچ چھ'), '123456');
  assert.equal(v.parseCode('48 21 93'), '482193');
  assert.equal(v.parseCode('دو تین'), null);
});

test('spoken rupee amounts', () => {
  assert.equal(v.parseAmount('1500'), 1500);
  assert.equal(v.parseAmount('1,500 روپے'), 1500);
  assert.equal(v.parseAmount('پندرہ سو'), 1500);
  assert.equal(v.parseAmount('دو ہزار روپے'), 2000);
  assert.equal(v.parseAmount('ڈھائی ہزار'), 2500);
  assert.equal(v.parseAmount('ساڑھے تین ہزار'), 3500);
  assert.equal(v.parseAmount('2 thousand 500'), 2500);
  assert.equal(v.parseAmount('پتہ نہیں'), null);
});
