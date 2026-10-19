/**
 * ai-gateway — deterministic intent + retrieval planning.
 *
 * Runs BEFORE any model call. It answers two questions for every message:
 *
 *   1. Which authorized data should the gateway fetch so the model can answer
 *      from real rows instead of its imagination?
 *   2. Which task class does this look like, for Auto routing?
 *
 * Everything here is rule-based, Arabic + English aware, side-effect free and
 * unit-tested — no model is involved in deciding what data to touch. The model
 * only ever sees the retrieved, field-trimmed payloads (see prompts.ts).
 */

import type { AiTask, CallerContext } from "./types.ts";

export interface PlannedTool {
  tool: string;
  args: Record<string, unknown>;
  reason: string;
}

export interface RetrievalPlan {
  task: AiTask;
  tools: PlannedTool[];
}

const AR_STOPWORDS = new Set([
  "من", "في", "على", "عن", "إلى", "الى", "هل", "ما", "ماذا", "كيف", "أين", "اين", "متى",
  "عندكم", "عندكوا", "عايز", "عاوز", "عايزة", "ممكن", "لو", "سمحت", "بعد", "قبل", "أنت", "انت",
  "أنا", "انا", "هو", "هي", "ده", "دي", "ال", "و", "أو", "او", "مع", "بدون", "عشان", "لأن", "لان",
  "بحب", "بتاع", "بتاعت", "شي", "حاجة", "حاجه", "فيه", "فيها", "هنا", "هناك", "اي", "أي",
]);

const EN_STOPWORDS = new Set([
  "the", "a", "an", "of", "for", "in", "on", "at", "to", "from", "is", "are", "was",
  "do", "does", "did", "can", "could", "i", "you", "we", "they", "it", "this", "that",
  "and", "or", "with", "without", "please", "help", "me", "my", "your", "have", "has",
  "there", "here", "what", "which", "how", "when", "where", "why", "want", "need",
]);

const GREETINGS = [
  "سلام", "السلام عليكم", "مرحبا", "أهلا", "اهلا", "هاي", "هلا", "صباح الخير", "مساء الخير",
  "hi", "hello", "hey", "good morning", "good evening", "thanks", "thank you", "شكرا", "شكرًا", "تسلم",
];

const ORDER_WORDS = ["طلب", "أوردر", "اوردر", "طلبي", "طلباتي", "الأوردر", "order", "orders", "شحنة", "توصيل طلبي", "وصل"];
const PRESCRIPTION_WORDS = ["روشتة", "روشته", "روشتات", "وصفة", "وصفه", "وصفات", "prescription", "rx", "تقرير طبي", "مستند طبي"];
const BRANCH_WORDS = ["فرع", "فروع", "عنوان", "مواعيد", "معاد", "ميعاد", "توقيت", "ساعات العمل", "branch", "branches", "address", "hours", "location", "مكان"];
const METRIC_WORDS = ["مبيعات", "إيرادات", "ايرادات", "تقرير", "تقارير", "إحصائ", "احصائ", "أرقام", "طلبات اليوم", "تحليلات", "performance", "sales", "revenue", "report", "analytics", "kpi", "metrics"];
const PRODUCT_HINT_WORDS = ["سعر", "أسعار", "اسعار", "بكم", "متوفر", "متوفرة", "موجود", "فيتامين", "كريم", "شراب", "حبوب", "دواء", "منتج", "منتجات", "براند", "price", "buy", "stock", "available", "product", "medicine", "شامبو", "غسول", "مكمل"];

export function isGreetingOnly(message: string): boolean {
  const normalized = message.trim().toLowerCase().replace(/[!.؟?،,]/g, "");
  if (normalized.length === 0) return true;
  if (normalized.length > 40) return false;
  return GREETINGS.some((g) => normalized === g || normalized === `${g} يا فندم`);
}

function containsAny(message: string, words: string[]): boolean {
  const lower = message.toLowerCase();
  return words.some((w) => lower.includes(w));
}

/**
 * Reduce a free-form question to a catalog search phrase: strip stopwords,
 * punctuation and question scaffolding, keep the meaningful tokens (including
 * Latin brand names/dosages like "panadol 500mg").
 */
export function extractSearchTerms(message: string, maxTokens = 8): string {
  const tokens = message
    .replace(/[?!.,،؛;:"'()\[\]{}<>؟]/g, " ")
    .split(/\s+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
  const keep: string[] = [];
  for (const token of tokens) {
    const lower = token.toLowerCase();
    const isLatin = /^[a-z0-9-]+$/i.test(token);
    if (!isLatin && AR_STOPWORDS.has(token)) continue;
    if (isLatin && EN_STOPWORDS.has(lower)) continue;
    if (!isLatin && token.length < 3) continue;
    keep.push(isLatin ? token : token.replace(/^(ال)/, "") || token);
    if (keep.length >= maxTokens) break;
  }
  return keep.join(" ").trim();
}

/**
 * Decide the retrieval plan for a message. `maxTools` bounds fan-out so a
 * single message can never trigger an unbounded data crawl.
 */
export function planRetrieval(message: string, caller: CallerContext, opts?: { maxTools?: number }): RetrievalPlan {
  const maxTools = opts?.maxTools ?? 2;
  const tools: PlannedTool[] = [];
  const mentionOrder = containsAny(message, ORDER_WORDS);
  const mentionRx = containsAny(message, PRESCRIPTION_WORDS);
  const mentionBranch = containsAny(message, BRANCH_WORDS);
  const mentionMetrics = containsAny(message, METRIC_WORDS);
  const mentionProduct = containsAny(message, PRODUCT_HINT_WORDS);
  const staffSurface = caller.surface === "admin" || caller.role === "admin" || caller.role === "manager";

  let task: AiTask = "assistant_chat";

  if (mentionOrder && caller.kind === "user") {
    tools.push({ tool: "get_order_status", args: {}, reason: "message references an order" });
    task = "order_support";
  }
  if (mentionRx && caller.kind === "user" && tools.length < maxTools) {
    tools.push({ tool: "get_prescription_status", args: {}, reason: "message references a prescription" });
    task = "prescription_support";
  }
  if (mentionMetrics && staffSurface && tools.length < maxTools) {
    tools.push({ tool: "admin_metrics_summary", args: { periodDays: 7 }, reason: "staff message references business metrics" });
    task = "admin_summary";
  }
  if (mentionBranch && tools.length < maxTools) {
    tools.push({ tool: "list_branches", args: {}, reason: "message references branches/address/hours" });
  }

  const greetingsOnly = isGreetingOnly(message);
  if (!greetingsOnly && tools.length < maxTools && (mentionProduct || tools.length === 0)) {
    const query = extractSearchTerms(message);
    if (query.length >= 2) {
      tools.push({ tool: "search_catalog", args: { query, limit: 5 }, reason: "product-style question" });
      if (task === "assistant_chat") task = "product_discovery";
    }
  }

  return { task, tools: tools.slice(0, maxTools) };
}
