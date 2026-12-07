// Keep CATEGORIES in step with frontend/src/config/worker-constants.js.
// Voice-assisted worker registration: turns a spoken answer (already
// transcribed, Urdu, English or mixed) into a form value.
//
// Simple answers are parsed here without AI, so they are instant and work
// even when the AI service is down: phone numbers (digits, Urdu/Arabic-Indic
// digits and spoken number words), yes/no, years of experience, city and
// trade keywords. Free-form answers (which skills, an unclear trade, a name
// with filler words) fall back to the AI service, which may only return
// values from the allowed lists.

const { postAiService } = require('./aiService');

const CATEGORIES = {
  electrical: [
    'Circuit breaker repair', 'LED installation', 'Inverter wiring', 'CCTV installation', 'Solar panel wiring',
    'Generator maintenance', 'Ceiling fan installation', 'Electrical troubleshooting', 'Home automation setup', 'Backup power systems',
  ],
  plumbing: [
    'Pipe fitting', 'Leak detection', 'Water heater installation', 'Bathroom fitting', 'Drainage cleaning',
    'Tap replacement', 'Sewer line repair', 'Water pressure regulation', 'Geyser installation', 'Underground pipe work',
  ],
  carpentry: [
    'Furniture assembly', 'Custom cabinet making', 'Door installation', 'Wooden flooring', 'Shelving design',
    'Bed frame construction', 'Wood finishing', 'Repair restoration', 'Deck building', 'Interior woodwork',
  ],
  cleaning: [
    'Deep cleaning', 'Routine maintenance', 'Carpet cleaning', 'Window cleaning', 'Post-construction cleanup',
    'Move-in/out cleaning', 'Commercial cleaning', 'Stain removal', 'Upholstery cleaning', 'Pressure washing',
  ],
  appliance: [
    'Washing machine repair', 'Refrigerator repair', 'Microwave repair', 'Dishwasher repair', 'Oven repair',
    'Dryer repair', 'Water dispenser maintenance', 'Appliance diagnostics', 'Parts replacement', 'Electrical troubleshooting',
  ],
  hvac: [
    'AC installation', 'AC servicing', 'Gas refill', 'Compressor repair', 'Ductwork installation',
    'Thermostat setup', 'Preventive maintenance', 'Refrigerant charging', 'Condenser cleaning', 'Air quality assessment',
  ],
};

// Spoken words for each trade (Urdu script, Roman Urdu, English).
const CATEGORY_WORDS = {
  hvac: ['اے سی', 'اےسی', 'ائیر کنڈیشن', 'ایئر کنڈیشنر', 'گیس بھر', 'ac ', 'a.c', 'air condition', 'hvac'],
  electrical: ['بجلی', 'الیکٹریشن', 'الیکٹریکل', 'وائرنگ', 'بجلی کا', 'electric', 'wiring', 'bijli'],
  plumbing: ['پلمبر', 'پلمبنگ', 'نلکا', 'نلکے', 'پائپ', 'پانی کی لائن', 'گیزر', 'plumb', 'pipe', 'nalka'],
  carpentry: ['بڑھئی', 'ترکھان', 'کارپینٹر', 'لکڑی', 'فرنیچر', 'carpent', 'wood', 'furniture', 'tarkhan'],
  cleaning: ['صفائی', 'کلیننگ', 'جھاڑو', 'clean', 'safai'],
  appliance: ['فریج', 'واشنگ مشین', 'مائیکرو ویو', 'اوون', 'appliance', 'fridge', 'washing machine', 'microwave'],
};

const CITY_WORDS = {
  Islamabad: ['اسلام آباد', 'اسلام اباد', 'islamabad', 'isb'],
  Rawalpindi: ['راولپنڈی', 'پنڈی', 'rawalpindi', 'pindi'],
  Lahore: ['لاہور', 'lahore'],
  Karachi: ['کراچی', 'karachi'],
  Peshawar: ['پشاور', 'peshawar'],
  Faisalabad: ['فیصل آباد', 'فیصلآباد', 'faisalabad'],
  Multan: ['ملتان', 'multan'],
  Quetta: ['کوئٹہ', 'کوئٹا', 'quetta'],
  Sialkot: ['سیالکوٹ', 'sialkot'],
  Gujranwala: ['گوجرانوالہ', 'گوجرانوالا', 'gujranwala'],
  Hyderabad: ['حیدرآباد', 'حیدر آباد', 'hyderabad'],
  Abbottabad: ['ایبٹ آباد', 'ایبٹآباد', 'abbottabad'],
};
const CITIES = Object.keys(CITY_WORDS);

const DIGIT_WORDS = {
  صفر: '0', زیرو: '0', zero: '0', oh: '0', sifar: '0',
  ایک: '1', one: '1', aik: '1', ek: '1',
  دو: '2', two: '2', do: '2',
  تین: '3', three: '3', teen: '3',
  چار: '4', four: '4', char: '4',
  پانچ: '5', five: '5', panch: '5',
  چھ: '6', چھے: '6', چھہ: '6', six: '6', chay: '6', che: '6',
  سات: '7', seven: '7', saat: '7',
  آٹھ: '8', eight: '8', aath: '8',
  نو: '9', nine: '9', nau: '9',
};
const NUMBER_WORDS = {
  ...Object.fromEntries(Object.entries(DIGIT_WORDS).map(([word, digit]) => [word, Number(digit)])),
  دس: 10, ten: 10, das: 10,
  گیارہ: 11, eleven: 11, بارہ: 12, twelve: 12, تیرہ: 13, thirteen: 13, چودہ: 14, fourteen: 14,
  پندرہ: 15, fifteen: 15, سولہ: 16, sixteen: 16, سترہ: 17, seventeen: 17, اٹھارہ: 18, eighteen: 18,
  انیس: 19, nineteen: 19, بیس: 20, twenty: 20, پچیس: 25, تیس: 30, thirty: 30,
};
const HUNDRED = new Set(['سو', 'hundred', 'sau']);
const DOUBLE = new Set(['ڈبل', 'double']);
const TRIPLE = new Set(['ٹرپل', 'triple']);

const YES = ['جی ہاں', 'ہاں', 'ہاں جی', 'جی', 'ٹھیک', 'درست', 'صحیح', 'بالکل', 'اوکے', 'yes', 'yeah', 'yep', 'ok', 'okay', 'correct', 'right', 'haan', 'han', 'theek', 'ji'];
const NO = ['نہیں', 'نہی', 'نا', 'غلط', 'no', 'nope', 'wrong', 'nahi', 'nahin', 'galat'];

/** Urdu (۰-۹) and Arabic-Indic (٠-٩) digits → ASCII. */
function asciiDigits(text) {
  return String(text || '')
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660));
}

function normalize(text) {
  return asciiDigits(text).toLowerCase().replace(/[،۔,.!?؟"'()]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Pakistani mobile number from speech: "صفر تین سو ایک دو تین..." or
 * "0300 1234567" or "double five". Returns the 10 digits after +92
 * (3XXXXXXXXX) or null.
 */
function spokenDigits(transcript) {
  const tokens = normalize(transcript).split(' ');
  let digits = '';
  let repeat = 1;
  for (const token of tokens) {
    if (/^\d+$/.test(token)) {
      digits += token.repeat(repeat);
      repeat = 1;
    } else if (DIGIT_WORDS[token] !== undefined) {
      digits += DIGIT_WORDS[token].repeat(repeat);
      repeat = 1;
    } else if (HUNDRED.has(token) && digits) {
      digits += '00';
    } else if (DOUBLE.has(token)) {
      repeat = 2;
    } else if (TRIPLE.has(token)) {
      repeat = 3;
    }
  }
  return digits;
}

function parsePhone(transcript) {
  let digits = spokenDigits(transcript);
  if (digits.startsWith('0092')) digits = digits.slice(4);
  else if (digits.startsWith('92') && digits.length === 12) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  return /^3\d{9}$/.test(digits) ? digits : null;
}

function includesWord(text, word) {
  // Latin words need word boundaries ("no" must not match "now"); Urdu
  // words are matched as whole space-separated words too.
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|\\s)${escaped}(?=\\s|$)`, 'i').test(text);
}

const FRACTIONS = { ڈیڑھ: 1.5, dedh: 1.5, ڈھائی: 2.5, dhai: 2.5 };
const MULTIPLIERS = { سو: 100, hundred: 100, sau: 100, ہزار: 1000, thousand: 1000, hazar: 1000, hazaar: 1000 };

/**
 * A spoken rupee amount: "1500", "پندرہ سو", "دو ہزار", "ڈھائی ہزار",
 * "ساڑھے تین ہزار", "2 thousand 500". Returns a number or null.
 */
function parseAmount(transcript) {
  // Join "1,500" before normalize() turns the comma into a space.
  const tokens = normalize(asciiDigits(transcript).replace(/(\d)[,،](\d)/g, '$1$2')).split(' ');
  let total = 0;
  let current = null;
  let half = false;
  for (const token of tokens) {
    if (/^\d+$/.test(token)) current = (current || 0) + Number(token);
    else if (NUMBER_WORDS[token] !== undefined) current = (current || 0) + NUMBER_WORDS[token];
    else if (FRACTIONS[token] !== undefined) current = FRACTIONS[token];
    else if (token === 'ساڑھے' || token === 'sarhe') half = true;
    else if (MULTIPLIERS[token]) {
      const base = (current ?? 1) + (half ? 0.5 : 0);
      total += base * MULTIPLIERS[token];
      current = null;
      half = false;
    }
  }
  if (current !== null) total += current;
  return total > 0 ? Math.round(total) : null;
}

/** A spoken verification code (4–8 digits) or null. */
function parseCode(transcript) {
  const digits = spokenDigits(transcript);
  return /^\d{4,8}$/.test(digits) ? digits : null;
}

/** true (yes), false (no) or null (unclear). "جی نہیں" is no. */
function parseYesNo(transcript) {
  const text = normalize(transcript);
  if (!text) return null;
  if (NO.some((word) => includesWord(text, word))) return false;
  if (YES.some((word) => includesWord(text, word))) return true;
  return null;
}

/** Years of experience → onboarding bucket: less-1 | 1-2 | 3-5 | 6-10 | 10. */
// Years of experience as a number (0.5 for "a few months"), or null.
function parseYears(transcript) {
  const text = normalize(transcript);
  if (/(کم|less|aadha|آدھا|چند مہینے|مہینے|month)/.test(text) && !/\d|سال سے زیادہ/.test(text.replace(/\d+\s*(مہینے|month)/, ''))) {
    return 0.5;
  }
  const number = text.match(/\d+/);
  if (number) return Number(number[0]);
  for (const token of text.split(' ')) {
    if (NUMBER_WORDS[token] !== undefined) return NUMBER_WORDS[token];
  }
  return null;
}

// The web's experience bucket for the same answer.
function parseExperience(transcript) {
  const years = parseYears(transcript);
  if (years === null) return null;
  if (years < 1) return 'less-1';
  if (years <= 2) return '1-2';
  if (years <= 5) return '3-5';
  if (years <= 10) return '6-10';
  return '10';
}

function parseCity(transcript) {
  const text = normalize(transcript);
  return CITIES.find((city) => CITY_WORDS[city].some((word) => text.includes(word.toLowerCase()))) || null;
}

function parseCategory(transcript) {
  const text = ` ${normalize(transcript)} `;
  return Object.keys(CATEGORY_WORDS).find((id) => CATEGORY_WORDS[id].some((word) => text.includes(word.toLowerCase()))) || null;
}

const NAME_FILLERS = [
  'میرا نام', 'مجھے', 'کہتے ہیں', 'میں ہوں', 'ہوں', 'ہے', 'جی', 'my name is', 'i am', "i'm", 'this is', 'mera naam', 'hai', 'name',
];
const NAME_PATTERN = /^[\p{L}\p{M}\s.'-]+$/u;

function parseName(transcript) {
  let text = String(transcript || '').replace(/[،۔,.!?؟"()]/g, ' ');
  for (const filler of NAME_FILLERS) {
    const escaped = filler.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp(`(^|\\s)${escaped}(?=\\s|$)`, 'gi'), ' ');
  }
  text = text.replace(/\s+/g, ' ').trim();
  if (text.length < 3 || text.length > 60 || !NAME_PATTERN.test(text) || text.split(' ').length > 5) return null;
  return text;
}

async function askAi(field, transcript, language, options) {
  try {
    // Short wait: the worker is waiting mid-conversation; the parsers cover most answers.
    return await postAiService('/v1/registration/extract', { field, transcript, language, options }, 8_000);
  } catch (error) {
    console.warn(`[voice-registration] AI extraction failed for ${field}:`, error.message);
    return null;
  }
}

/**
 * Extracts one field. Returns { value, values?, source } where source is
 * 'parser' or 'ai'; value is null when the answer was not understood.
 */
async function extractField({ field, transcript, language = 'ur', category }) {
  const text = String(transcript || '').trim().slice(0, 600);
  if (!text) return { value: null, source: 'parser' };
  switch (field) {
    case 'confirm':
      return { value: parseYesNo(text), source: 'parser' };
    case 'phone':
      return { value: parsePhone(text), source: 'parser' };
    case 'code':
      return { value: parseCode(text), source: 'parser' };
    case 'amount':
      return { value: parseAmount(text), source: 'parser' };
    case 'experience':
      // value: web bucket; years: the number, used by the mobile app.
      return { value: parseExperience(text), years: parseYears(text), source: 'parser' };
    case 'city': {
      const city = parseCity(text);
      if (city) return { value: city, source: 'parser' };
      const ai = await askAi('city', text, language, CITIES);
      return { value: ai?.value || null, source: 'ai' };
    }
    case 'category': {
      const id = parseCategory(text);
      if (id) return { value: id, source: 'parser' };
      const ai = await askAi('category', text, language, Object.keys(CATEGORIES));
      return { value: ai?.value || null, source: 'ai' };
    }
    case 'skills': {
      const options = CATEGORIES[category] || [...new Set(Object.values(CATEGORIES).flat())];
      const ai = await askAi('skills', text, language, options);
      if (ai?.values?.length) return { value: null, values: ai.values, source: 'ai' };
      // Without AI: match skill names said in English.
      const lower = normalize(text);
      const values = options.filter((skill) => lower.includes(skill.toLowerCase()));
      return { value: null, values, source: 'parser' };
    }
    case 'name': {
      const parsed = parseName(text);
      if (parsed) return { value: parsed, source: 'parser' };
      const ai = await askAi('name', text, language, []);
      const fromAi = ai?.value && NAME_PATTERN.test(ai.value) ? ai.value.trim() : null;
      return { value: fromAi, source: 'ai' };
    }
    default:
      return { value: null, source: 'parser' };
  }
}

const FIELDS = ['name', 'phone', 'code', 'amount', 'confirm', 'category', 'skills', 'city', 'experience'];

module.exports = {
  CATEGORIES,
  CITIES,
  FIELDS,
  asciiDigits,
  parsePhone,
  parseCode,
  parseAmount,
  parseYesNo,
  parseExperience,
  parseYears,
  parseCity,
  parseCategory,
  parseName,
  extractField,
};
