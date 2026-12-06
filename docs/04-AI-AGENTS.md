# Serviqo — AI Agents Explained (Q&A preparation)

The committee noted a "lack of understanding of the implemented agents." Assign
**one presenter per agent** and memorise the *what / how / guardrails* below. All
three run in the Python AI service (`backend/ai_service`) and are called by the Node
backend; **Gemini is the language/reasoning layer only — it never touches the
database or credentials.**

---

## 🤖 Agent 1 — Voice & Chat Assistant (Module 11)

**What:** A conversational assistant (English + Urdu, text or voice) that helps users
find services, prepare job requests, and navigate the app.

**How (tool-calling agent, not a chatbot):**
1. The user's message + role + history + a list of **permitted tools** is sent to Gemini.
2. Gemini returns *either* a reply *or* structured `tool_calls`.
3. The **Node backend runs those tools under the user's own permissions**
   (`assistantTools.js`) and sends the results back for Gemini to phrase the reply.
4. Up to 3 rounds, then it must answer.

**Guardrails (say these):**
- **No autonomous writes.** Create/edit/cancel become a *pending action* the user
  must tap **Confirm** on (FE-9).
- **Role-scoped tools** — a worker can't call customer tools.
- **Prompt-injection defence** — user text is marked "untrusted data"; instructions
  inside it are ignored.
- **PII redaction** — phone numbers etc. are stripped before anything reaches Gemini.
- **Graceful fallback** — a deterministic rules engine answers if the AI is down.
- **Voice** — Gemini speech-to-text + text-to-speech; male/female persona drives both
  the voice and the Urdu grammar (feminine vs masculine first person).

---

## 🎯 Agent 2 — Recruiter / Worker Recommendation (Module 9)

**What:** Given a customer's job, recommends and **ranks** suitable workers.

**How:** Compares the job's requirements against worker profiles and ranks by
**skills, experience, location, rating, and availability**; uses interaction
feedback to improve over time.

**Be ready for:** *"What features does it rank on, and why those?"* → the five
attributes above, because they are what a customer actually weighs when hiring.

---

## 💰 Agent 3 — Pricing Advisor (Module 10)

**What:** Estimates a **fair price range** for a job and explains the main cost
drivers, so customers set realistic budgets.

**How:** Combines a reference rate card (category × city × urgency) with **historical
accepted-bid prices** and an AI analysis of the description; calibrates against real
outcomes and nudges from customer feedback. Returns `{min, max}` + confidence +
human-readable drivers + a disclaimer that it is guidance only.

**New in FYP-II:** this estimate is the **fair-price band shown during negotiation**
(see Modules 4 + 10) — the AI referees the haggle so neither side is exploited.

**Be ready for:** *"Is it just asking ChatGPT for a number?"* → No: the estimate is
grounded in a rate card + real historical bids, AI only analyses the description, and
the range is calibrated against actual agreed prices.

---

## The sentence that defuses "is this just a ChatGPT wrapper?"

> *"Gemini only decides language and which of our permission-scoped tools to call.
> All data, authorization, pricing history, and every write stay in our backend,
> behind explicit user confirmation. These are grounded, guarded tool-calling agents
> — not a chatbot."*
