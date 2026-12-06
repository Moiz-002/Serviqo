// Module 11: AI voice and chatbot assistant.
//
// handleMessage runs one user turn:
//   1. The Gemini agent (Python AI service) reads the message and picks tools.
//   2. The backend runs those tools with the caller's permissions
//      (services/assistantTools.js) and sends results back for the reply.
//   3. If the AI service is disabled or unavailable, a deterministic rules
//      engine answers instead, so the assistant degrades rather than fails.
// Nothing is ever written to platform data here: changes become pending
// actions that only confirmAction (an explicit user confirmation) applies.

const mongoose = require('mongoose');
const AssistantConversation = require('../models/AssistantConversation');
const AssistantMessage = require('../models/AssistantMessage');
const AssistantAction = require('../models/AssistantAction');
const catalog = require('./assistantCatalog');
const { toolsForRole, runTool, missingDraftFields } = require('./assistantTools');
const { postAiService, AiServiceError } = require('./aiService');
const { createCustomerJob, updateCustomerJob, cancelCustomerJob, JobRuleError } = require('./jobs');
const { notifySafely } = require('./realtime');

const MAX_MESSAGE_LENGTH = 2000;
const HISTORY_TURNS = 10;
const MAX_AGENT_ROUNDS = 3;

class AssistantError extends Error {
  constructor(status, message) {
    super(message);
    this.name = 'AssistantError';
    this.status = status;
  }
}

function aiEnabled() {
  return process.env.ASSISTANT_AI_ENABLED !== 'false';
}

function planTimeoutMs() {
  return Number(process.env.ASSISTANT_AI_TIMEOUT_MS) || 25_000;
}

function cleanText(value, maxLength) {
  return String(value ?? '').trim().slice(0, maxLength);
}

function hasUrduScript(text) {
  return /[؀-ۿ]/u.test(text);
}

// Urdu script always gets an Urdu reply; otherwise the UI's language choice
// wins, so Roman Urdu typed with "اردو" selected is answered in Urdu.
function detectLanguage(text, requested) {
  if (hasUrduScript(text)) return 'ur';
  if (requested === 'en' || requested === 'ur') return requested;
  return 'en';
}

function localized(language, english, urdu) {
  return language === 'ur' ? urdu : english;
}

function findCategory(text) {
  return catalog.findCategory(text);
}

// True when a draft has every field a job request needs (same rules as the
// draft_job_request tool, which mirror the job form).
function validateJobDraft(payload) {
  return missingDraftFields({
    title: cleanText(payload.title, 120),
    description: cleanText(payload.description, 5000),
    category: cleanText(payload.category, 100),
    city: cleanText(payload.city, 100),
    area: cleanText(payload.area, 150),
    urgency: cleanText(payload.urgency, 20),
  }).length === 0;
}

// ------------------------------------------------------------ intent rules

function isCustomerJobsRequest(text) {
  return /(my jobs|my requests|job status|job statuses|status of (my|the|each) jobs?|each job status|what (are|is) the status of (my|each|all) jobs?|how many jobs (do )?i have|how many jobs have i posted|how many have i posted|what jobs have i posted|jobs i have posted|jobs i've posted|show (me )?(all )?(my )?(posted|existing) jobs|list (all )?(my )?(posted|existing) jobs|posted jobs|میرے کام|میرے جاب|میرے کاموں کی حالت|جاب کا اسٹیٹس|درخواستوں کا حال|کتنے کام پوسٹ|پوسٹ کیے گئے کام)/iu.test(text);
}

function isCustomerJobBidsRequest(text) {
  return /(status of (my|the|my recent|my latest) (posted )?(new )?jobs?.*(bid|offer)|my (recent|latest) jobs?.*(bid|offer)|has (it|my job|the job) received.*(bid|offer)|new bids? (yet|on my)|کتنی بولیاں|میرے کام.*بولی|نئے بیڈ)/iu.test(text);
}

function isCustomerWorkerContactsRequest(text) {
  return /(how many workers.*(contact|message|chat)|workers.*(have|i have).*(contact|message|chat)|workers i have contacted|my contacted workers|workers contacted|کتنے ورکر.*(رابطہ|میسج|بات)|رابطہ کیے.*ورکر)/iu.test(text);
}

function isWorkerBidsRequest(text) {
  return /(my bids|my proposals|bid status|میرے بیڈ|میری بولیاں|میری تجاویز|بیڈ کا اسٹیٹس)/iu.test(text);
}

function isWorkerJobsRequest(text) {
  return /(available jobs|open jobs|find jobs|jobs near me|jobs in|نزدیک کام|دستیاب کام|کھلے کام|کام تلاش)/iu.test(text);
}

function isHelpRequest(text) {
  return /(^help$|what can you do|how can you help|مدد|کیا کر سکتے)/iu.test(text);
}

function isNavigationRequest(text) {
  return /(how (do|can) i|where (do|can|is)|how to|کیسے|کہاں)/iu.test(text);
}

function isJobIntent(text) {
  return /(post|create|need|hire|book|repair|fix|install|broken|leak|not working|کام|چاہیے|درخواست|خراب|ٹھیک|مرمت)/iu.test(text);
}

const AFFIRMATIVE = /^(yes|yes please|yeah|yep|ok|okay|confirm|confirmed|submit|go ahead|do it|haan|han|ji|ji haan|theek hai|ہاں|جی|جی ہاں|ٹھیک ہے|تصدیق|جمع کرائیں)[.!۔\s]*$/iu;
const NEGATIVE = /^(no|nope|cancel|stop|don'?t|nahi|nahin|mat karo|نہیں|منسوخ|رہنے دیں)[.!۔\s]*$/iu;

function extractArea(text) {
  const match = String(text).match(/(?:\barea\b|\blocality\b|\bsector\b|علاقہ)\s*(?:is|:|-|ہے)?\s*([^,.;\n۔]{2,60})/iu);
  return match ? match[1].trim() : '';
}

function extractRuleFields(text, draft) {
  const fields = {
    category: catalog.findCategory(text),
    city: catalog.findCity(text),
    area: extractArea(text),
    urgency: catalog.normalizeUrgency(text),
  };
  if (!draft.description && text.length >= 20) fields.description = text;
  return fields;
}

// ------------------------------------------------------------ persistence

async function getConversation(conversationId, user) {
  if (conversationId) {
    if (!mongoose.Types.ObjectId.isValid(conversationId)) throw new AssistantError(400, 'Invalid conversation');
    const conversation = await AssistantConversation.findOne({ _id: conversationId, user: user._id });
    if (!conversation) throw new AssistantError(404, 'Conversation not found');
    return conversation;
  }
  return AssistantConversation.create({ user: user._id, role: user.role });
}

async function saveMessage(conversation, user, values) {
  return AssistantMessage.create({
    conversation: conversation._id,
    user: user._id,
    language: values.language || 'en',
    inputMode: values.inputMode || 'text',
    sender: values.sender,
    text: cleanText(values.text, 5000) || '…',
    toolName: values.toolName,
    data: values.data,
  });
}

async function loadHistory(conversation) {
  const messages = await AssistantMessage.find({ conversation: conversation._id, sender: { $in: ['user', 'assistant'] } })
    .sort({ createdAt: -1 })
    .limit(HISTORY_TURNS)
    .select('sender text')
    .lean();
  return messages.reverse().map((message) => ({ sender: message.sender, text: cleanText(message.text, 2000) }));
}

// ------------------------------------------------------------ AI agent

async function runAgent(context, history) {
  const tools = toolsForRole(context.user.role);
  const toolResults = [];
  for (let round = 0; round < MAX_AGENT_ROUNDS; round += 1) {
    const finalRound = round === MAX_AGENT_ROUNDS - 1;
    const started = Date.now();
    const plan = await postAiService('/v1/assistant/plan', {
      role: context.user.role,
      language: context.language,
      message: context.text,
      pagePath: context.pagePath,
      persona: context.persona,
      userName: cleanText(context.user.name, 80).split(/\s+/)[0] || '',
      history,
      tools: finalRound ? [] : tools,
      toolResults,
      draft: context.conversation.draft || {},
      categories: catalog.CATEGORIES.map((category) => category.name),
      cities: catalog.CITIES.map(([city]) => city),
    }, planTimeoutMs());
    context.timings.push(Date.now() - started);

    const calls = Array.isArray(plan?.toolCalls) ? plan.toolCalls.slice(0, 3) : [];
    if (!calls.length) {
      const reply = cleanText(plan?.reply, 3000);
      if (!reply) throw new AiServiceError(503, 'Assistant returned an empty reply');
      return reply;
    }
    for (const call of calls) {
      let result;
      try {
        result = await runTool(call.name, call.args || {}, context);
      } catch (error) {
        console.warn(`Assistant tool ${call.name} failed:`, error.message);
        result = { error: 'This information is temporarily unavailable.' };
      }
      context.toolsUsed.push(call.name);
      toolResults.push({ name: call.name, result: JSON.stringify(result).slice(0, 12_000) });
    }
  }
  throw new AiServiceError(503, 'Assistant could not finish the request');
}

// ------------------------------------------------------------ rules engine

function helpReply(context) {
  return context.user.role === 'customer'
    ? localized(context.language,
      'I can find the right service, prepare or change a job request, estimate prices, show your jobs and bids, and explain how Serviqo works. I always ask you to confirm before anything is submitted.',
      'میں درست سروس ڈھونڈنے، کام کی درخواست تیار یا تبدیل کرنے، قیمت کا اندازہ لگانے، آپ کے کام اور بولیاں دکھانے اور Serviqo سمجھانے میں مدد کر سکتی ہوں۔ کچھ بھی جمع کرانے سے پہلے میں آپ سے تصدیق لیتی ہوں۔')
    : localized(context.language,
      'I can find open jobs by city and category, show your bids and their status, and explain how to use Serviqo.',
      'میں شہر اور کیٹیگری کے مطابق کھلے کام تلاش کر سکتی ہوں، آپ کی بولیوں کا اسٹیٹس دکھا سکتی ہوں اور Serviqo استعمال کرنا سمجھا سکتی ہوں۔');
}

const MISSING_PROMPTS = {
  category: ['Which service do you need? For example plumbing, electrical, cleaning, carpentry, AC or appliance repair.', 'آپ کو کون سی سروس چاہیے؟ مثلاً پلمبنگ، بجلی، صفائی، بڑھئی، اے سی یا آلات کی مرمت۔'],
  city: ['Which city are you in?', 'آپ کس شہر میں ہیں؟'],
  area: ['Which area or neighbourhood? You can say, for example, "area: DHA Phase 6".', 'کون سا علاقہ؟ مثلاً "علاقہ: ڈی ایچ اے فیز 6" لکھیں۔'],
  'description (at least 20 characters)': ['Please describe the work in a sentence or two.', 'براہ کرم کام کی ایک دو جملوں میں وضاحت کریں۔'],
  urgency: ['How soon do you need it: emergency, today, scheduled or flexible?', 'کتنی جلدی چاہیے: ہنگامی، آج، مقررہ وقت پر یا کسی بھی وقت؟'],
  title: ['Please describe the work in a sentence or two.', 'براہ کرم کام کی ایک دو جملوں میں وضاحت کریں۔'],
};

async function runRules(context) {
  const { user, language, text } = context;
  const customer = user.role === 'customer';
  const draft = context.conversation.draft || {};
  const draftInProgress = customer && Object.values(draft).some(Boolean);

  if (customer && isCustomerWorkerContactsRequest(text)) {
    const result = await runTool('get_contacted_workers', {}, context);
    return localized(language, `You have contacted ${result.count} worker(s).`, `آپ نے ${result.count} ورکرز سے رابطہ کیا ہے۔`);
  }
  if (customer && isCustomerJobBidsRequest(text)) {
    const { jobs } = await runTool('get_my_jobs', {}, context);
    if (!jobs.length) return localized(language, 'You have not posted any jobs yet.', 'آپ نے ابھی کوئی کام پوسٹ نہیں کیا۔');
    const latest = jobs[0];
    const { count } = await runTool('get_job_bids', { jobId: latest._id }, context);
    context.data.jobs = [{ ...latest, totalBids: count }];
    return localized(language,
      `Your most recent job "${latest.title}" is ${latest.status} and has received ${count} bid(s).`,
      `آپ کا حالیہ کام "${latest.title}" (${latest.status}) کو ${count} بولیاں موصول ہوئی ہیں۔`);
  }
  if (customer && isCustomerJobsRequest(text)) {
    const { total, jobs } = await runTool('get_my_jobs', {}, context);
    if (!total) return localized(language, 'You have not posted any jobs yet.', 'آپ نے ابھی کوئی کام پوسٹ نہیں کیا۔');
    const list = jobs.slice(0, 5).map((job) => `${job.title}: ${job.status}`).join(' | ');
    return localized(language, `You have ${total} posted job(s). ${list}`, `آپ کے ${total} پوسٹ کیے گئے کام ہیں۔ ${list}`);
  }
  if (!customer && isWorkerBidsRequest(text)) {
    const { count, bids } = await runTool('get_my_bids', {}, context);
    const list = bids.slice(0, 5).map((bid) => `${bid.job?.title || 'Job'}: ${bid.status}`).join(' | ');
    return localized(language, `You have ${count} bid(s). ${list}`, `آپ کی ${count} بولیاں ہیں۔ ${list}`);
  }
  if (!customer && (isWorkerJobsRequest(text) || catalog.findCity(text))) {
    const { count } = await runTool('find_open_jobs', { city: catalog.findCity(text), category: catalog.findCategory(text) }, context);
    return localized(language, `I found ${count} open job(s) for you.`, `آپ کے لیے ${count} کھلے کام ملے۔`);
  }
  if (isHelpRequest(text)) return helpReply(context);
  if (!draftInProgress && isNavigationRequest(text)) {
    const { guides } = await runTool('get_navigation_help', { topic: text }, context);
    return guides.slice(0, 2).map((guide) => guide.steps).join(' ');
  }
  if (customer && (draftInProgress || isJobIntent(text))) {
    const result = await runTool('draft_job_request', extractRuleFields(text, draft), context);
    if (result.status === 'awaiting_user_confirmation') {
      const estimate = result.priceEstimate;
      const price = estimate?.min ? ` Estimated cost: ${estimate.min.toLocaleString()}–${estimate.max.toLocaleString()} PKR.` : '';
      const urduPrice = estimate?.min ? ` اندازاً لاگت: ${estimate.min.toLocaleString()}–${estimate.max.toLocaleString()} روپے۔` : '';
      return localized(language,
        `I prepared a ${result.draft.category} request in ${result.draft.area}, ${result.draft.city}.${price} Please review it and press Confirm to post it.`,
        `میں نے ${result.draft.city} (${result.draft.area}) میں ${result.draft.category} کی درخواست تیار کر لی ہے۔${urduPrice} جائزہ لے کر پوسٹ کرنے کے لیے Confirm دبائیں۔`);
    }
    const [english, urdu] = MISSING_PROMPTS[result.missing[0]] || MISSING_PROMPTS.title;
    return localized(language, english, urdu);
  }
  const category = catalog.findCategory(text);
  if (category) {
    return customer
      ? localized(language, `${category} looks like the right service. Tell me your city, area and what needs doing, and I will prepare a request.`, `${category} مناسب سروس لگتی ہے۔ اپنا شہر، علاقہ اور کام بتائیں تاکہ میں درخواست تیار کر سکوں۔`)
      : localized(language, `I can look for open ${category} jobs. Which city?`, `میں ${category} کے کھلے کام تلاش کر سکتی ہوں۔ کون سا شہر؟`);
  }
  return helpReply(context);
}

// ------------------------------------------------------------ public API

function publicAction(action) {
  return action ? {
    id: String(action.id || action._id),
    action: action.action,
    summary: action.summary,
    payload: action.payload,
    expiresAt: action.expiresAt,
  } : null;
}

async function findPendingAction(conversation, user) {
  return AssistantAction.findOne({
    conversation: conversation._id,
    user: user._id,
    status: 'pending_confirmation',
    expiresAt: { $gt: new Date() },
  }).sort({ createdAt: -1 });
}

async function handleMessage({ user, conversationId, text, language, inputMode = 'text', pagePath = '', persona = 'female' }) {
  const message = cleanText(text, MAX_MESSAGE_LENGTH);
  if (!message) throw new AssistantError(400, 'Message text is required');
  const conversation = await getConversation(conversationId, user);
  const selectedLanguage = detectLanguage(message, language);
  const history = await loadHistory(conversation);
  await saveMessage(conversation, user, { sender: 'user', text: message, language: selectedLanguage, inputMode });
  if (!conversation.title) conversation.title = message.slice(0, 80);

  // A short spoken or typed "yes"/"no" answers the open confirmation card;
  // it is matched deterministically and never interpreted by the model.
  const pending = await findPendingAction(conversation, user);
  if (pending && (AFFIRMATIVE.test(message) || NEGATIVE.test(message))) {
    const outcome = await confirmAction(user, String(pending._id), AFFIRMATIVE.test(message), { conversation });
    return {
      conversationId: conversation._id,
      language: selectedLanguage,
      reply: outcome.message,
      data: outcome.job ? { jobs: [outcome.job] } : undefined,
      pendingAction: null,
      confirmation: { actionId: String(pending._id), status: outcome.status },
      mode: 'rules',
    };
  }

  const context = {
    user,
    conversation,
    language: selectedLanguage,
    text: message,
    pagePath: cleanText(pagePath, 200),
    persona: persona === 'male' ? 'male' : 'female',
    data: {},
    toolsUsed: [],
    timings: [],
    pendingAction: null,
  };
  const turnStarted = Date.now();

  let reply;
  let mode = 'ai';
  if (aiEnabled()) {
    try {
      reply = await runAgent(context, history);
    } catch (error) {
      if (!(error instanceof AiServiceError)) throw error;
      console.warn('Assistant AI unavailable; using rules engine:', error.message);
      // The agent may already have prepared a change before failing; describe
      // it instead of starting over so the user can still confirm it.
      if (context.pendingAction) {
        reply = localized(selectedLanguage,
          `I prepared this for you: ${context.pendingAction.summary}. Please review it and press Confirm.`,
          `میں نے یہ تیار کر دیا ہے: ${context.pendingAction.summary}۔ براہ کرم جائزہ لے کر Confirm دبائیں۔`);
        mode = 'rules';
      }
    }
  }
  if (!reply) {
    mode = 'rules';
    context.data = {};
    reply = await runRules(context);
  }

  conversation.language = selectedLanguage;
  conversation.lastMessageAt = new Date();
  conversation.markModified('draft');
  await conversation.save();

  const pendingAction = publicAction(context.pendingAction) || publicAction(await findPendingAction(conversation, user));
  const data = Object.keys(context.data).length ? context.data : undefined;
  if (context.toolsUsed.length) {
    await saveMessage(conversation, user, { sender: 'tool', text: context.toolsUsed.join(', '), language: selectedLanguage, toolName: context.toolsUsed.join(',') });
  }
  await saveMessage(conversation, user, {
    sender: 'assistant',
    text: reply,
    language: selectedLanguage,
    data: data || context.pendingAction ? { ...data, pendingAction: publicAction(context.pendingAction) || undefined } : undefined,
  });

  // One structured line per turn for latency and fallback monitoring; it
  // carries no message text or personal data.
  console.info(JSON.stringify({
    event: 'assistant_turn',
    mode,
    role: user.role,
    language: selectedLanguage,
    inputMode,
    tools: context.toolsUsed,
    aiCallsMs: context.timings,
    totalMs: Date.now() - turnStarted,
    drafted: Boolean(context.pendingAction),
  }));

  return {
    conversationId: conversation._id,
    language: selectedLanguage,
    reply,
    data,
    pendingAction,
    mode,
  };
}

const CONFIRM_MESSAGES = {
  create_job: ['Your job request has been posted. Workers can now send bids.', 'آپ کی درخواست پوسٹ ہو گئی ہے۔ اب ورکرز بولیاں بھیج سکتے ہیں۔'],
  update_job: ['Your job has been updated.', 'آپ کا کام اپ ڈیٹ ہو گیا ہے۔'],
  cancel_job: ['Your job has been cancelled.', 'آپ کا کام منسوخ کر دیا گیا ہے۔'],
};

async function executeAction(user, action) {
  if (user.role !== 'customer') throw new AssistantError(403, 'Action not permitted');
  if (action.action === 'create_job') return { job: await createCustomerJob(user, action.payload) };
  if (action.action === 'update_job') return { job: await updateCustomerJob(user, action.payload.jobId, action.payload.changes || {}) };
  if (action.action === 'cancel_job') {
    const { job, affectedWorkers } = await cancelCustomerJob(user, action.payload.jobId);
    await Promise.all(affectedWorkers.map((worker) => notifySafely(worker, {
      type: 'job_cancelled',
      title: 'Job cancelled',
      message: `The customer cancelled "${job.title}". Your pending bid was closed.`,
      href: '/worker/dashboard',
    })));
    return { job };
  }
  throw new AssistantError(400, 'Unsupported action');
}

async function confirmAction(user, actionId, confirmed, { conversation } = {}) {
  if (!mongoose.Types.ObjectId.isValid(actionId)) throw new AssistantError(400, 'Invalid action');
  const existing = await AssistantAction.findOne({ _id: actionId, user: user._id });
  if (!existing) throw new AssistantError(404, 'Action not found');
  const language = existing.language || 'en';
  if (existing.status !== 'pending_confirmation') throw new AssistantError(409, 'This action was already handled');
  if (existing.expiresAt < new Date()) {
    await AssistantAction.updateOne({ _id: existing._id, status: 'pending_confirmation' }, { status: 'cancelled', error: 'expired' });
    throw new AssistantError(410, localized(language, 'This confirmation has expired. Please ask me to prepare it again.', 'یہ تصدیق ختم ہو گئی ہے۔ براہ کرم دوبارہ تیار کرنے کا کہیں۔'));
  }

  // Claim atomically so a double tap cannot submit the same job twice.
  const action = await AssistantAction.findOneAndUpdate(
    { _id: existing._id, user: user._id, status: 'pending_confirmation' },
    { status: confirmed ? 'processing' : 'cancelled' },
    { new: true },
  );
  if (!action) throw new AssistantError(409, 'This action was already handled');
  const thread = conversation || await AssistantConversation.findById(action.conversation);

  if (!confirmed) {
    const message = localized(language, 'Okay, I have not submitted anything.', 'ٹھیک ہے، میں نے کچھ جمع نہیں کرایا۔');
    if (thread) await saveMessage(thread, user, { sender: 'assistant', text: message, language });
    return { status: 'cancelled', message };
  }

  try {
    const { job } = await executeAction(user, action);
    action.status = 'confirmed';
    action.confirmedAt = new Date();
    action.result = { jobId: job._id };
    await action.save();
    const [english, urdu] = CONFIRM_MESSAGES[action.action];
    const message = localized(language, english, urdu);
    const jobCard = { _id: String(job._id), title: job.title, category: job.category, status: job.status, location: job.location, totalBids: job.totalBids || 0 };
    if (thread) await saveMessage(thread, user, { sender: 'assistant', text: message, language, data: { jobs: [jobCard] } });
    return { status: 'confirmed', message, job };
  } catch (error) {
    action.status = 'failed';
    action.error = cleanText(error.message, 300);
    await action.save();
    if (error instanceof JobRuleError || error instanceof AssistantError) {
      throw new AssistantError(error.status === 403 ? 403 : 400, error.message);
    }
    throw error;
  }
}

async function listConversations(user, { limit = 20 } = {}) {
  const conversations = await AssistantConversation.find({ user: user._id })
    .sort({ lastMessageAt: -1 })
    .limit(Math.min(Math.max(Number(limit) || 20, 1), 50))
    .select('title language lastMessageAt createdAt')
    .lean();
  return conversations;
}

async function getConversationMessages(user, conversationId, { before, limit = 50 } = {}) {
  if (!mongoose.Types.ObjectId.isValid(conversationId)) throw new AssistantError(400, 'Invalid conversation');
  const conversation = await AssistantConversation.findOne({ _id: conversationId, user: user._id }).lean();
  if (!conversation) throw new AssistantError(404, 'Conversation not found');
  const filter = { conversation: conversation._id, sender: { $in: ['user', 'assistant'] } };
  if (before && !Number.isNaN(Date.parse(before))) filter.createdAt = { $lt: new Date(before) };
  const pageSize = Math.min(Math.max(Number(limit) || 50, 1), 100);
  const messages = await AssistantMessage.find(filter)
    .sort({ createdAt: -1 })
    .limit(pageSize)
    .select('sender text language inputMode data createdAt')
    .lean();
  const pending = await findPendingAction(conversation, user);
  return {
    conversation: { _id: conversation._id, title: conversation.title, language: conversation.language, lastMessageAt: conversation.lastMessageAt },
    messages: messages.reverse(),
    pendingAction: publicAction(pending),
    hasMore: messages.length === pageSize,
  };
}

async function deleteConversation(user, conversationId) {
  if (!mongoose.Types.ObjectId.isValid(conversationId)) throw new AssistantError(400, 'Invalid conversation');
  const conversation = await AssistantConversation.findOneAndDelete({ _id: conversationId, user: user._id });
  if (!conversation) throw new AssistantError(404, 'Conversation not found');
  await Promise.all([
    AssistantMessage.deleteMany({ conversation: conversation._id }),
    AssistantAction.updateMany({ conversation: conversation._id, status: 'pending_confirmation' }, { status: 'cancelled' }),
  ]);
}

module.exports = {
  AssistantError,
  handleMessage,
  confirmAction,
  listConversations,
  getConversationMessages,
  deleteConversation,
  detectLanguage,
  findCategory,
  validateJobDraft,
  extractArea,
  isCustomerJobsRequest,
  isCustomerJobBidsRequest,
  isCustomerWorkerContactsRequest,
  isWorkerBidsRequest,
  isWorkerJobsRequest,
  AFFIRMATIVE,
  NEGATIVE,
  MAX_MESSAGE_LENGTH,
};
