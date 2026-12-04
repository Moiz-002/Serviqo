// Static product facts the Module 11 assistant may state. Keep these in sync
// with frontend/src/config/worker-constants.js and job-constants.js; the
// assistant never invents categories, pages or budget bands outside this file.

const CATEGORIES = [
  {
    name: 'Plumbing',
    urdu: 'پلمبنگ',
    description: 'Pipes, leaks, taps, drainage, water heaters (geysers), bathroom fittings',
    keywords: ['plumb', 'tap', 'pipe', 'leak', 'drain', 'geyser', 'faucet', 'flush', 'toilet', 'nalka', 'پلمب', 'نل', 'پائپ', 'لیک', 'گیزر', 'نلکا'],
  },
  {
    name: 'Electrical',
    urdu: 'بجلی کا کام',
    description: 'Wiring, fans, lights, sockets, breakers, UPS/inverter and solar wiring',
    keywords: ['electric', 'wiring', 'fan', 'light', 'socket', 'switch', 'breaker', 'inverter', 'ups', 'solar', 'bijli', 'بجلی', 'وائر', 'پنکھا', 'لائٹ', 'سوئچ'],
  },
  {
    name: 'Cleaning',
    urdu: 'صفائی',
    description: 'Home deep cleaning, sofa, carpet, kitchen and water-tank cleaning',
    keywords: ['clean', 'sofa', 'carpet', 'wash', 'tank', 'safai', 'صفائی', 'قالین', 'صوفہ', 'ٹینکی'],
  },
  {
    name: 'Carpentry',
    urdu: 'بڑھئی کا کام',
    description: 'Doors, furniture repair and assembly, cabinets, wood work',
    keywords: ['carpent', 'door', 'furniture', 'wood', 'cabinet', 'cupboard', 'wardrobe', 'بڑھئی', 'دروازہ', 'فرنیچر', 'الماری'],
  },
  {
    name: 'AC & HVAC',
    urdu: 'اے سی اور کولنگ',
    description: 'AC installation, gas refilling, servicing and cooling problems',
    keywords: ['air condition', ' ac ', 'a/c', 'hvac', 'cooling', 'split', 'inverter ac', 'اے سی', 'ایئر کنڈیشن', 'کولنگ'],
  },
  {
    name: 'Appliance Repair',
    urdu: 'آلات کی مرمت',
    description: 'Fridge, washing machine, microwave, oven and other home appliances',
    keywords: ['appliance', 'fridge', 'refrigerator', 'washing machine', 'microwave', 'oven', 'freezer', 'فریج', 'واشنگ مشین', 'مائیکروویو'],
  },
];

const CITIES = [
  ['Islamabad', ['islamabad', 'اسلام آباد']],
  ['Rawalpindi', ['rawalpindi', 'pindi', 'راولپنڈی', 'پنڈی']],
  ['Lahore', ['lahore', 'لاہور']],
  ['Karachi', ['karachi', 'کراچی']],
  ['Peshawar', ['peshawar', 'پشاور']],
  ['Faisalabad', ['faisalabad', 'فیصل آباد']],
  ['Multan', ['multan', 'ملتان']],
  ['Quetta', ['quetta', 'کوئٹہ']],
  ['Sialkot', ['sialkot', 'سیالکوٹ']],
  ['Gujranwala', ['gujranwala', 'گوجرانوالہ']],
  ['Hyderabad', ['hyderabad', 'حیدرآباد']],
  ['Abbottabad', ['abbottabad', 'ایبٹ آباد']],
];

const URGENCY_LEVELS = ['emergency', 'today', 'scheduled', 'flexible'];

const BUDGET_RANGES = [
  { range: '500 - 2,000 PKR', max: 2000 },
  { range: '2,000 - 10,000 PKR', max: 10000 },
  { range: '10,000 - 50,000 PKR', max: 50000 },
  { range: 'Above 50,000 PKR', max: Infinity },
];

// Web paths; the Flutter app maps `screen` to its own routes.
const NAVIGATION = {
  customer: [
    { topic: 'post a job', screen: 'post_job', path: '/customer/post-job', en: 'Open "Post a Job", choose a category, describe the work, add your city and area, pick a budget and urgency, then submit. I can also prepare it for you here.', ur: '"Post a Job" کھولیں، کیٹیگری منتخب کریں، کام کی تفصیل، شہر اور علاقہ لکھیں، بجٹ اور فوری ضرورت چنیں اور جمع کرائیں۔ میں یہیں آپ کے لیے بھی تیار کر سکتا ہوں۔' },
    { topic: 'my jobs and bids', screen: 'my_jobs', path: '/customer/my-jobs', en: 'Open "My Jobs" to see every request, its status and the bids workers sent. Open a job to compare bids and accept one.', ur: '"My Jobs" میں آپ کی تمام درخواستیں، ان کا اسٹیٹس اور ورکرز کی بولیاں نظر آتی ہیں۔ کسی کام کو کھول کر بولیاں دیکھیں اور ایک قبول کریں۔' },
    { topic: 'accept a bid / hire a worker', screen: 'job_detail', path: '/customer/job/{jobId}', en: 'Open the job from "My Jobs", review each bid with the worker\'s rating and reviews, then press Accept on the one you want. The job becomes active and other bids close.', ur: '"My Jobs" سے کام کھولیں، ہر بولی کے ساتھ ورکر کی ریٹنگ دیکھیں اور جسے چاہیں اس پر Accept دبائیں۔ کام فعال ہو جائے گا۔' },
    { topic: 'recommended workers', screen: 'job_detail', path: '/customer/job/{jobId}', en: 'Each open job shows recommended workers. You can invite one of them to bid.', ur: 'ہر کھلے کام پر تجویز کردہ ورکرز نظر آتے ہیں، آپ انہیں بولی کی دعوت دے سکتے ہیں۔' },
    { topic: 'messages / chat with worker', screen: 'messages', path: '/customer/messages', en: 'Open "Messages" to chat with workers about your jobs.', ur: 'ورکرز سے بات کرنے کے لیے "Messages" کھولیں۔' },
    { topic: 'complete a job and review', screen: 'job_detail', path: '/customer/job/{jobId}', en: 'When the work is done, open the active job, press "Mark Complete" and then leave a rating and review for the worker.', ur: 'کام مکمل ہونے پر فعال کام کھولیں، "Mark complete" دبائیں اور ورکر کو ریٹنگ دیں۔' },
    { topic: 'price estimate', screen: 'post_job', path: '/customer/post-job', en: 'While posting a job, Serviqo shows an estimated price range from reference rates and similar accepted bids. It is guidance only; workers set their own bids.', ur: 'کام پوسٹ کرتے وقت Serviqo ملتے جلتے کاموں کی بنیاد پر اندازاً قیمت دکھاتا ہے۔ یہ صرف رہنمائی ہے۔' },
    { topic: 'notifications', screen: 'notifications', path: '/customer/notifications', en: 'Open "Notifications" for new bids, messages and job updates.', ur: 'نئی بولیوں اور پیغامات کے لیے "Notifications" دیکھیں۔' },
    { topic: 'profile', screen: 'profile', path: '/customer/profile', en: 'Open "Profile" to update your name, email, phone or photo.', ur: 'نام، ای میل یا تصویر بدلنے کے لیے "Profile" کھولیں۔' },
    { topic: 'dispute / problem with a worker', screen: 'messages', path: '/customer/messages', en: 'First try to resolve it with the worker in "Messages". If that fails, contact Serviqo support; disputes are reviewed by the admin team.', ur: 'پہلے "Messages" میں ورکر سے بات کریں۔ مسئلہ حل نہ ہو تو Serviqo سپورٹ سے رابطہ کریں؛ ایڈمن ٹیم شکایات کا جائزہ لیتی ہے۔' },
  ],
  worker: [
    { topic: 'find jobs / bid on a job', screen: 'jobs', path: '/jobs', en: 'Open "Find Jobs", filter by category and city, open a job and submit a bid with your price, timeline and a short proposal.', ur: '"Find Jobs" کھولیں، کیٹیگری اور شہر سے فلٹر کریں، کام کھولیں اور اپنی قیمت اور تجویز کے ساتھ بولی لگائیں۔' },
    { topic: 'my bids', screen: 'dashboard', path: '/worker/dashboard', en: 'Your dashboard lists every bid with its status: pending, accepted or rejected.', ur: 'ڈیش بورڈ پر آپ کی تمام بولیاں اور ان کا اسٹیٹس نظر آتا ہے۔' },
    { topic: 'skills and categories', screen: 'skills', path: '/worker/skills', en: 'Open "Skills" to choose your service category and skills so you appear in recommendations.', ur: 'سفارشات میں آنے کے لیے "Skills" میں اپنی سروس اور مہارتیں منتخب کریں۔' },
    { topic: 'availability', screen: 'availability', path: '/worker/availability', en: 'Open "Availability" to set your working days and hours.', ur: 'کام کے دن اور اوقات "Availability" میں سیٹ کریں۔' },
    { topic: 'portfolio', screen: 'portfolio', path: '/worker/portfolio', en: 'Add photos of past work in "Portfolio" to win more jobs.', ur: '"Portfolio" میں پچھلے کام کی تصاویر شامل کریں۔' },
    { topic: 'verification / CNIC', screen: 'onboarding', path: '/onboarding', en: 'Upload both sides of your CNIC during signup or onboarding. An admin reviews it and your profile is marked verified.', ur: 'سائن اپ یا آن بورڈنگ کے دوران شناختی کارڈ کی دونوں سائیڈز اپ لوڈ کریں۔ ایڈمن جائزے کے بعد آپ کا پروفائل ویریفائیڈ ہو جائے گا۔' },
    { topic: 'reviews and rating', screen: 'reviews', path: '/worker/reviews', en: 'Open "Reviews" to see customer ratings.', ur: 'گاہکوں کی ریٹنگ "Reviews" میں دیکھیں۔' },
    { topic: 'messages / chat with customer', screen: 'messages', path: '/worker/messages', en: 'Open "Messages" to talk to customers.', ur: 'گاہکوں سے بات کرنے کے لیے "Messages" کھولیں۔' },
    { topic: 'notifications', screen: 'notifications', path: '/worker/notifications', en: 'Open "Notifications" for accepted bids, invitations and messages.', ur: 'قبول شدہ بولیوں اور دعوتوں کے لیے "Notifications" دیکھیں۔' },
  ],
};

function findCategory(text) {
  const normalized = ` ${String(text || '').toLowerCase()} `;
  return CATEGORIES.find((category) => category.keywords.some((word) => normalized.includes(word)))?.name || '';
}

function normalizeCategory(value) {
  const text = String(value || '').trim().toLowerCase();
  if (!text) return '';
  const exact = CATEGORIES.find((category) => category.name.toLowerCase() === text || category.urdu === value);
  if (exact) return exact.name;
  return findCategory(text);
}

function findCity(text) {
  const normalized = String(text || '').toLowerCase();
  return CITIES.find(([, aliases]) => aliases.some((alias) => normalized.includes(alias)))?.[0] || '';
}

function normalizeCity(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  return findCity(text) || text.replace(/\s+/g, ' ').slice(0, 100);
}

function normalizeUrgency(value) {
  const text = String(value || '').trim().toLowerCase();
  if (URGENCY_LEVELS.includes(text)) return text;
  if (/(emergency|urgent|asap|immediately|فوری|ہنگامی|abhi)/u.test(text)) return 'emergency';
  if (/(today|tonight|آج|aaj)/u.test(text)) return 'today';
  if (/(schedule|tomorrow|weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday|کل|kal)/u.test(text)) return 'scheduled';
  if (/(flexible|any ?time|no rush|کوئی جلدی نہیں)/u.test(text)) return 'flexible';
  return '';
}

function budgetFromEstimate(estimate) {
  const midpoint = estimate?.min && estimate?.max ? (estimate.min + estimate.max) / 2 : 0;
  if (!midpoint) return BUDGET_RANGES[1].range;
  return BUDGET_RANGES.find((band) => midpoint <= band.max).range;
}

function normalizeBudget(value) {
  const text = String(value || '').trim();
  if (!text) return '';
  const known = BUDGET_RANGES.find((band) => band.range.toLowerCase() === text.toLowerCase());
  if (known) return known.range;
  const amount = Number(text.replace(/[^\d.]/g, ''));
  if (Number.isFinite(amount) && amount > 0) return BUDGET_RANGES.find((band) => amount <= band.max).range;
  return '';
}

const STOPWORDS = new Set(['how', 'can', 'the', 'and', 'for', 'with', 'what', 'where', 'does', 'do', 'my', 'get', 'want', 'need', 'please', 'serviqo', 'app', 'kaise', 'kahan']);

function navigationFor(role, topic) {
  const entries = NAVIGATION[role] || [];
  const words = String(topic || '').toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .split(/\s+/)
    .map((word) => word.replace(/s$/, ''))
    .filter((word) => word.length > 2 && !STOPWORDS.has(word));
  if (!words.length) return entries;
  const scored = entries
    .map((entry, index) => ({
      entry,
      index,
      score: words.reduce((sum, word) => sum
        + (entry.topic.includes(word) ? 3 : 0)
        + (entry.en.toLowerCase().includes(word) ? 1 : 0), 0),
    }))
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((item) => item.entry);
  return scored.length ? scored.slice(0, 3) : entries;
}

module.exports = {
  CATEGORIES,
  CITIES,
  URGENCY_LEVELS,
  BUDGET_RANGES,
  NAVIGATION,
  findCategory,
  normalizeCategory,
  findCity,
  normalizeCity,
  normalizeUrgency,
  normalizeBudget,
  budgetFromEstimate,
  navigationFor,
};
