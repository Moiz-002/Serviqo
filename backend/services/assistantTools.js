// Tools the Module 11 assistant can ask the backend to run.
//
// Security model (FE-6, FE-8, FE-9):
// - Gemini only names a tool; this file runs it with the authenticated user.
// - Each tool lists the roles allowed to call it, and every query is scoped to
//   the caller's own records (or public open-job fields for workers).
// - No tool writes platform data. draft_* tools only store a short-lived
//   AssistantAction that the user must confirm through POST /confirm.

const mongoose = require('mongoose');
const Job = require('../models/Job');
const Bid = require('../models/Bid');
const Conversation = require('../models/Conversation');
const AssistantAction = require('../models/AssistantAction');
const { estimatePrice } = require('./pricing');
const { loadOwnedOpenJob } = require('./jobs');
const catalog = require('./assistantCatalog');

const ACTION_TTL_MS = 15 * 60 * 1000;
const JOB_STATUSES = ['open', 'active', 'completed', 'cancelled'];
const BID_STATUSES = ['pending', 'accepted', 'rejected'];

class ToolError extends Error {}

function text(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

function jobSummary(job) {
  return {
    _id: String(job._id),
    title: job.title,
    category: job.category,
    status: job.status,
    urgency: job.urgency,
    budgetRange: job.budgetRange,
    location: job.location ? { city: job.location.city, area: job.location.area } : undefined,
    totalBids: job.totalBids || 0,
    createdAt: job.createdAt,
  };
}

function compactEstimate(estimate) {
  if (!estimate) return null;
  return {
    min: estimate.min,
    max: estimate.max,
    currency: estimate.currency || 'PKR',
    confidence: estimate.confidence,
    summary: estimate.summary,
  };
}

async function safeEstimate(fields) {
  try {
    return await estimatePrice(fields);
  } catch (error) {
    console.warn('Assistant price estimate unavailable:', error.message);
    return null;
  }
}

function draftFields(args, base = {}) {
  const merged = {
    title: text(args.title, 120) || base.title || '',
    description: text(args.description, 5000) || base.description || '',
    category: catalog.normalizeCategory(args.category) || base.category || '',
    city: catalog.normalizeCity(args.city) || base.city || '',
    area: text(args.area, 150) || base.area || '',
    urgency: catalog.normalizeUrgency(args.urgency) || base.urgency || '',
    budgetRange: catalog.normalizeBudget(args.budgetRange) || base.budgetRange || '',
  };
  const quantity = Number(args.quantity || base.quantity);
  if (Number.isInteger(quantity) && quantity > 0 && quantity <= 100) merged.quantity = quantity;
  if (!merged.title && merged.category) merged.title = `${merged.category} service request`;
  return merged;
}

function missingDraftFields(fields) {
  const missing = [];
  if (!fields.category) missing.push('category');
  if (!fields.city) missing.push('city');
  if (!fields.area) missing.push('area');
  if (fields.description.length < 20) missing.push('description (at least 20 characters)');
  if (!fields.urgency) missing.push('urgency');
  if (fields.title.length < 5) missing.push('title');
  return missing;
}

async function createPendingAction(context, action, payload, summary) {
  await AssistantAction.updateMany(
    { conversation: context.conversation._id, user: context.user._id, status: 'pending_confirmation' },
    { status: 'cancelled' },
  );
  const record = await AssistantAction.create({
    conversation: context.conversation._id,
    user: context.user._id,
    action,
    payload,
    summary,
    language: context.language,
    expiresAt: new Date(Date.now() + ACTION_TTL_MS),
  });
  context.pendingAction = {
    id: String(record._id),
    action,
    summary,
    payload,
    expiresAt: record.expiresAt,
  };
  return record;
}

const TOOLS = {
  list_service_categories: {
    roles: ['customer', 'worker'],
    description: 'List Serviqo service categories with what each covers. Use to help the user pick a category.',
    async run() {
      return { categories: catalog.CATEGORIES.map(({ name, urdu, description }) => ({ name, urdu, description })) };
    },
  },

  get_navigation_help: {
    roles: ['customer', 'worker'],
    description: 'Get step-by-step app guidance for a topic (args.topic), e.g. "accept a bid", "find jobs", "messages". Returns screens and paths for this user\'s role.',
    async run(context, args) {
      const entries = catalog.navigationFor(context.user.role, args.topic);
      context.data.navigation = entries.map(({ topic, screen, path }) => ({ topic, screen, path }));
      return {
        currentPage: context.pagePath || 'unknown',
        guides: entries.map((entry) => ({ topic: entry.topic, screen: entry.screen, path: entry.path, steps: context.language === 'ur' ? entry.ur : entry.en })),
      };
    },
  },

  get_my_jobs: {
    roles: ['customer'],
    description: 'List the customer\'s own job requests (newest first, max 20) with status and bid counts. Optional args.status: open, active, completed or cancelled.',
    async run(context, args) {
      const filter = { customer: context.user._id };
      if (JOB_STATUSES.includes(args.status)) filter.status = args.status;
      const [jobs, total, counts] = await Promise.all([
        Job.find(filter).select('title category status urgency budgetRange location totalBids createdAt').sort({ createdAt: -1 }).limit(20).lean(),
        Job.countDocuments(filter),
        Job.aggregate([{ $match: { customer: new mongoose.Types.ObjectId(String(context.user._id)) } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      ]);
      const summaries = jobs.map(jobSummary);
      context.data.jobs = summaries;
      return {
        total,
        byStatus: Object.fromEntries(counts.map((row) => [row._id, row.count])),
        jobs: summaries,
      };
    },
  },

  get_job_details: {
    roles: ['customer', 'worker'],
    description: 'Get one job by args.jobId. Customers may read only their own jobs; workers may read open jobs or jobs assigned to them.',
    async run(context, args) {
      if (!mongoose.Types.ObjectId.isValid(args.jobId)) return { error: 'Unknown job ID. Ask the user which job they mean or call get_my_jobs.' };
      const job = await Job.findById(args.jobId).select('title description category status urgency budgetRange location totalBids createdAt customer assignedWorker pricingEstimate').lean();
      const userId = String(context.user._id);
      const allowed = job && (context.user.role === 'customer'
        ? String(job.customer) === userId
        : job.status === 'open' || String(job.assignedWorker || '') === userId);
      if (!allowed) return { error: 'Job not found or you do not have access to it.' };
      const summary = { ...jobSummary(job), description: text(job.description, 800), priceEstimate: compactEstimate(job.pricingEstimate) };
      context.data.jobs = [jobSummary(job)];
      return { job: summary };
    },
  },

  get_job_bids: {
    roles: ['customer'],
    description: 'List bids on one of the customer\'s own jobs (args.jobId): worker name, amount, estimated days and status.',
    async run(context, args) {
      if (!mongoose.Types.ObjectId.isValid(args.jobId)) return { error: 'Unknown job ID. Call get_my_jobs first.' };
      const job = await Job.findOne({ _id: args.jobId, customer: context.user._id }).select('title status').lean();
      if (!job) return { error: 'Job not found or you do not have access to it.' };
      const bids = await Bid.find({ job: job._id })
        .populate('worker', 'name rating totalReviews')
        .select('amount estimatedDays status worker createdAt')
        .sort({ amount: 1 })
        .limit(20)
        .lean();
      const rows = bids.map((bid) => ({
        _id: String(bid._id),
        amount: bid.amount,
        estimatedDays: bid.estimatedDays,
        status: bid.status,
        worker: bid.worker ? { name: bid.worker.name, rating: bid.worker.rating, totalReviews: bid.worker.totalReviews } : null,
      }));
      context.data.bids = rows.map((row) => ({ ...row, job: { _id: String(job._id), title: job.title } }));
      return { job: { _id: String(job._id), title: job.title, status: job.status }, count: rows.length, bids: rows };
    },
  },

  get_contacted_workers: {
    roles: ['customer'],
    description: 'Count and list the workers the customer has message conversations with.',
    async run(context) {
      const conversations = await Conversation.find({ participants: context.user._id })
        .populate('participants', 'name role')
        .select('participants')
        .limit(100)
        .lean();
      const workers = new Map();
      conversations.flatMap((item) => item.participants || [])
        .filter((participant) => participant?.role === 'worker')
        .forEach((worker) => workers.set(String(worker._id), worker.name));
      return { count: workers.size, workers: [...workers.values()].slice(0, 20) };
    },
  },

  get_my_bids: {
    roles: ['worker'],
    description: 'List the worker\'s own bids (newest first, max 20) with job title, amount and status. Optional args.status: pending, accepted or rejected.',
    async run(context, args) {
      const filter = { worker: context.user._id };
      if (BID_STATUSES.includes(args.status)) filter.status = args.status;
      const bids = await Bid.find(filter).populate('job', 'title status location').select('amount status estimatedDays job createdAt').sort({ createdAt: -1 }).limit(20).lean();
      const rows = bids.map((bid) => ({
        _id: String(bid._id),
        amount: bid.amount,
        status: bid.status,
        estimatedDays: bid.estimatedDays,
        job: bid.job ? { _id: String(bid.job._id), title: bid.job.title, status: bid.job.status, city: bid.job.location?.city } : null,
      }));
      context.data.bids = rows;
      return { count: rows.length, bids: rows };
    },
  },

  find_open_jobs: {
    roles: ['worker'],
    description: 'Find open jobs workers can bid on. Optional args.city and args.category filters. Returns at most 10.',
    async run(context, args) {
      const filter = { status: 'open' };
      const category = catalog.normalizeCategory(args.category);
      const city = catalog.normalizeCity(args.city);
      if (category) filter.category = category;
      if (city) filter['location.city'] = new RegExp(`^${city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
      const jobs = await Job.find(filter).select('title category status urgency budgetRange location totalBids createdAt').sort({ createdAt: -1 }).limit(10).lean();
      const summaries = jobs.map(jobSummary);
      context.data.jobs = summaries;
      return { filters: { city: city || 'any', category: category || 'any' }, count: summaries.length, jobs: summaries };
    },
  },

  estimate_price: {
    roles: ['customer'],
    description: 'Estimate a PKR price range for a described job. Needs args.category and args.description; city, urgency and quantity improve accuracy.',
    async run(context, args) {
      const fields = draftFields(args, context.conversation.draft || {});
      if (!fields.category || fields.description.length < 10) return { error: 'Need the service category and a short description first.' };
      const estimate = await safeEstimate({
        title: fields.title || `${fields.category} service request`,
        description: fields.description,
        category: fields.category,
        city: fields.city,
        urgency: fields.urgency,
        quantity: fields.quantity,
      });
      return estimate ? { estimate: compactEstimate(estimate), note: 'Guidance only; workers set their own bids.' } : { error: 'Price estimate is unavailable right now.' };
    },
  },

  draft_job_request: {
    roles: ['customer'],
    description: 'Prepare a NEW job request for the user to confirm. Pass every field you know: title, description, category, city, area, urgency, optional budgetRange and quantity. Fields are merged with the current draft. Returns missing fields if incomplete.',
    async run(context, args) {
      const fields = draftFields(args, context.conversation.draft || {});
      context.conversation.draft = fields;
      context.data.draft = fields;
      const missing = missingDraftFields(fields);
      if (missing.length) return { status: 'incomplete', missing, draft: fields };

      const estimate = await safeEstimate({ ...fields });
      if (!fields.budgetRange) fields.budgetRange = catalog.budgetFromEstimate(estimate);
      const payload = { ...fields, pricingEstimate: estimate || undefined };
      await createPendingAction(context, 'create_job', payload, `${fields.title} · ${fields.category} · ${fields.area}, ${fields.city} · ${fields.urgency} · ${fields.budgetRange}`);
      context.conversation.draft = {};
      return {
        status: 'awaiting_user_confirmation',
        draft: fields,
        priceEstimate: compactEstimate(estimate),
        instruction: 'Tell the user to review the confirmation card and press Confirm to post, or Cancel.',
      };
    },
  },

  draft_job_update: {
    roles: ['customer'],
    description: 'Prepare a change to one of the customer\'s OPEN jobs (args.jobId) for confirmation. Pass only the fields to change: title, description, category, city, area, urgency, budgetRange.',
    async run(context, args) {
      let job;
      try {
        job = await loadOwnedOpenJob(context.user, args.jobId);
      } catch (error) {
        return { error: error.status === 400 && /open/.test(error.message) ? 'Only open jobs can be edited.' : 'Job not found or you do not have access to it.' };
      }
      const changes = {};
      if (text(args.title, 120)) changes.title = text(args.title, 120);
      if (text(args.description, 5000)) changes.description = text(args.description, 5000);
      if (catalog.normalizeCategory(args.category)) changes.category = catalog.normalizeCategory(args.category);
      if (catalog.normalizeCity(args.city)) changes.city = catalog.normalizeCity(args.city);
      if (text(args.area, 150)) changes.area = text(args.area, 150);
      if (catalog.normalizeUrgency(args.urgency)) changes.urgency = catalog.normalizeUrgency(args.urgency);
      if (catalog.normalizeBudget(args.budgetRange)) changes.budgetRange = catalog.normalizeBudget(args.budgetRange);
      if (!Object.keys(changes).length) return { status: 'incomplete', missing: ['which fields to change'] };
      if (changes.title && changes.title.length < 5) return { status: 'incomplete', missing: ['title (at least 5 characters)'] };
      if (changes.description && changes.description.length < 20) return { status: 'incomplete', missing: ['description (at least 20 characters)'] };
      const summary = `Update "${job.title}": ${Object.entries(changes).map(([key, value]) => `${key} → ${value}`).join(', ')}`;
      await createPendingAction(context, 'update_job', { jobId: String(job._id), changes }, summary);
      context.data.jobs = [jobSummary(job)];
      return { status: 'awaiting_user_confirmation', job: jobSummary(job), changes, instruction: 'Tell the user to press Confirm to apply the change.' };
    },
  },

  draft_job_cancel: {
    roles: ['customer'],
    description: 'Prepare cancelling one of the customer\'s OPEN jobs (args.jobId) for confirmation. Pending bids on it will be declined.',
    async run(context, args) {
      let job;
      try {
        job = await loadOwnedOpenJob(context.user, args.jobId);
      } catch (error) {
        return { error: error.status === 400 && /open/.test(error.message) ? 'Only open jobs can be cancelled here.' : 'Job not found or you do not have access to it.' };
      }
      await createPendingAction(context, 'cancel_job', { jobId: String(job._id) }, `Cancel "${job.title}" (${job.totalBids || 0} bids will be declined)`);
      context.data.jobs = [jobSummary(job)];
      return { status: 'awaiting_user_confirmation', job: jobSummary(job), instruction: 'Tell the user to press Confirm to cancel the job.' };
    },
  },
};

function toolsForRole(role) {
  return Object.entries(TOOLS)
    .filter(([, tool]) => tool.roles.includes(role))
    .map(([name, tool]) => ({ name, description: tool.description }));
}

async function runTool(name, args, context) {
  const tool = TOOLS[name];
  if (!tool) throw new ToolError(`Unknown tool ${name}`);
  if (!tool.roles.includes(context.user.role)) return { error: 'This action is not available for your account type.' };
  return tool.run(context, args || {});
}

module.exports = { TOOLS, toolsForRole, runTool, draftFields, missingDraftFields, createPendingAction, ToolError, ACTION_TTL_MS };
