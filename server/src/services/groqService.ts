import Groq from 'groq-sdk';
import { z } from 'zod';
import type Database from 'better-sqlite3';
import { computeProductDecisions, getDataStatus, computeDashboard } from './analyticsService.js';
import type { ProductDecision } from '../types/index.js';
import crypto from 'crypto';

export const DEFAULT_GROQ_MODEL = 'openai/gpt-oss-120b';
const STRICT_SCHEMA_MODELS = new Set(['openai/gpt-oss-120b', 'openai/gpt-oss-20b', 'qwen/qwen3.8-27b']);

export function getGroqModel(): string {
  return (process.env.GROQ_MODEL || DEFAULT_GROQ_MODEL).trim();
}

export function isGroqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY && process.env.GROQ_API_KEY.trim());
}

function getClient(): Groq | null {
  if (!isGroqConfigured()) return null;
  return new Groq({ apiKey: process.env.GROQ_API_KEY!, timeout: 15000, maxRetries: 0 });
}

export class GroqUnavailableError extends Error {
  public code: 'NO_KEY' | 'AUTH' | 'RATE_LIMIT' | 'TIMEOUT' | 'API_ERROR';
  public userMessage: string;
  constructor(code: GroqUnavailableError['code'], userMessage: string) {
    super(userMessage);
    this.code = code;
    this.userMessage = userMessage;
  }
}

function friendlyError(err: unknown): GroqUnavailableError {
  const anyErr = err as any;
  const status = anyErr?.status ?? anyErr?.statusCode ?? anyErr?.error?.status;
  const message = String(anyErr?.message || '');
  if (status === 401 || /invalid api key|authentication/i.test(message)) {
    return new GroqUnavailableError('AUTH', 'Groq API key is invalid or expired. Add a valid GROQ_API_KEY to your server environment and restart.');
  }
  if (status === 404 || /model .* not found|model_decommissioned|does not exist/i.test(message)) {
    return new GroqUnavailableError('API_ERROR', 'The configured GROQ_MODEL is unavailable or was retired. Set GROQ_MODEL to a currently available Groq model (default: openai/gpt-oss-120b) and restart the server.');
  }
  if (status === 429 || /rate limit|too many requests/i.test(message)) {
    return new GroqUnavailableError('RATE_LIMIT', 'Groq rate limit reached. Please wait a moment and try again. Your analytics remain fully available.');
  }
  if (/timeout|aborted|etimedout/i.test(message)) {
    return new GroqUnavailableError('TIMEOUT', 'Groq did not respond in time. Please try again. Your analytics remain fully available.');
  }
  return new GroqUnavailableError('API_ERROR', `Groq is currently unavailable (${status || 'network error'}). Analytics and recommendations remain available without AI explanations.`);
}

function safeParseJson(content: string | null | undefined): unknown {
  if (!content) return null;
  let s = content.trim();
  // strip markdown fences if present
  const fence = s.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) s = fence[1].trim();
  try { return JSON.parse(s); } catch { /* fall back */ }
  const first = s.indexOf('{');
  const last = s.lastIndexOf('}');
  if (first >= 0 && last > first) {
    try { return JSON.parse(s.slice(first, last + 1)); } catch { /* ignore */ }
  }
  return null;
}

async function callGroqJson<T>(system: string, user: string, schema: z.ZodType<T>, schemaName: string, strictSupported = true, maxTokens = 4000): Promise<T> {
  const client = getClient();
  if (!client) throw new GroqUnavailableError('NO_KEY', 'Groq API is not configured. Set GROQ_API_KEY in your server environment to enable AI explanations. All analytics still work.');
  const model = getGroqModel();
  const extra: Record<string, unknown> = model.startsWith('openai/gpt-oss') ? { reasoning_effort: 'low' } : {};
  let lastError: unknown;

  try {
    const responseFormat: any = STRICT_SCHEMA_MODELS.has(model) && strictSupported
      ? { type: 'json_schema', json_schema: { name: schemaName, strict: true, schema: zodToJsonSchema(schema) } }
      : { type: 'json_object' };
    const completion = await client.chat.completions.create({
      model,
      temperature: 0.2,
      max_tokens: maxTokens,
      ...extra,
      response_format: responseFormat,
      messages: [
        { role: 'system', content: `${system}\n\nRespond with valid JSON only. Do not include markdown or commentary outside the JSON.` },
        { role: 'user', content: user },
      ],
    });
    const parsed = safeParseJson(completion.choices[0]?.message?.content);
    return schema.parse(parsed);
  } catch (err) {
    if (err instanceof z.ZodError) {
      lastError = err;
      // retry once with json_object if strict failed
      try {
        const retry = await client.chat.completions.create({
          model,
          temperature: 0.1,
          max_tokens: maxTokens,
          ...extra,
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: `${system}\n\nReturn ONLY a JSON object. No markdown.` },
            { role: 'user', content: user },
          ],
        });
        return schema.parse(safeParseJson(retry.choices[0]?.message?.content));
      } catch (retryErr) {
        if (retryErr instanceof z.ZodError) {
          throw new GroqUnavailableError('API_ERROR', 'Groq returned a response that could not be validated. Please try again.');
        }
        throw friendlyError(retryErr);
      }
    }
    throw friendlyError(err ?? lastError);
  }
}

function zodToJsonSchema(schema: z.ZodType<any>): any {
  // minimal converter for our fixed simple schemas (strict mode compatible)
  const def = (schema as any)._def;
  const typeName = def?.typeName;
  if (typeName === 'ZodObject') {
    const shape = def.shape();
    const properties: Record<string, any> = {};
    const required: string[] = [];
    for (const [k, v] of Object.entries(shape)) {
      properties[k] = zodToJsonSchema(v as z.ZodTypeAny);
      required.push(k);
    }
    return { type: 'object', properties, required, additionalProperties: false };
  }
  if (typeName === 'ZodString') return { type: 'string' };
  if (typeName === 'ZodNumber') return { type: 'number' };
  if (typeName === 'ZodBoolean') return { type: 'boolean' };
  if (typeName === 'ZodEnum') return { type: 'string', enum: def.values };
  if (typeName === 'ZodNullable') {
    const inner = zodToJsonSchema(def.innerType);
    return { anyOf: [inner, { type: 'null' }] };
  }
  if (typeName === 'ZodArray') return { type: 'array', items: zodToJsonSchema(def.type) };
  return { type: 'string' };
}

export function getGroqStatus(db: Database.Database) {
  return {
    configured: isGroqConfigured(),
    model: getGroqModel(),
    defaultModel: DEFAULT_GROQ_MODEL,
    strictStructuredOutputs: STRICT_SCHEMA_MODELS.has(getGroqModel()),
    reviewTagsGenerated: (db.prepare('SELECT COUNT(*) as c FROM reviews WHERE ai_analyzed_at IS NOT NULL').get() as any).c || 0,
    reviewsPendingTags: (db.prepare('SELECT COUNT(*) as c FROM reviews WHERE ai_analyzed_at IS NULL').get() as any).c || 0,
  };
}

// ---------- Review theme tagging (once per review, stored in DB) ----------
const ReviewTagSchema = z.object({
  tags: z.array(z.object({
    review_id: z.string(),
    sentiment: z.enum(['positive', 'neutral', 'negative']),
    complaint_theme: z.string().nullable(),
    positive_theme: z.string().nullable(),
  })),
});
type ReviewTagResult = z.infer<typeof ReviewTagSchema>;

export async function tagReviews(db: Database.Database, batchSize = 40): Promise<{ tagged: number; remaining: number }> {
  const pending = db.prepare(`SELECT review_id, review_text, rating FROM reviews WHERE ai_analyzed_at IS NULL ORDER BY review_date ASC LIMIT ?`).all(batchSize) as { review_id: string; review_text: string; rating: number }[];
  if (pending.length === 0) return { tagged: 0, remaining: 0 };

  const system = `You classify e-commerce customer reviews. For each review, return:
- sentiment: positive|neutral|negative (interpret the text; use the star rating as context)
- complaint_theme: short normalized theme label (2-4 words, e.g. "Battery life", "Build quality", "Connectivity", "Delivery delay", "Sizing issue", "Sync issues") if the review contains a complaint or negative issue; otherwise null
- positive_theme: short normalized theme label (2-4 words, e.g. "Sound quality", "Fast charging", "Comfort", "Build quality", "Value for money") if the review praises something specific; otherwise null
Normalize similar themes to the same label so counts can be aggregated accurately. Do not invent details not in the review text. Return JSON: {"tags":[{"review_id":"...","sentiment":"...","complaint_theme":null or string,"positive_theme":null or string}]}`;
  const user = JSON.stringify(pending);
  const result = await callGroqJson<ReviewTagResult>(system, user, ReviewTagSchema, 'review_tags');

  const byId = new Map(result.tags.map(t => [t.review_id, t]));
  const update = db.prepare(`UPDATE reviews SET sentiment = @sentiment, complaint_theme = @complaint_theme, ai_analyzed_at = datetime('now') WHERE review_id = @review_id`);
  let tagged = 0;
  const tx = db.transaction(() => {
    for (const r of pending) {
      const tag = byId.get(r.review_id);
      if (!tag) continue;
      // store complaint_theme as comma-joined if we later want multiple; currently one primary theme
      const sentiment = ['positive', 'neutral', 'negative'].includes(tag.sentiment) ? tag.sentiment : (r.rating <= 2 ? 'negative' : r.rating === 3 ? 'neutral' : 'positive');
      update.run({ review_id: r.review_id, sentiment, complaint_theme: tag.complaint_theme || null });
      tagged++;
    }
  });
  tx();
  const remaining = (db.prepare('SELECT COUNT(*) as c FROM reviews WHERE ai_analyzed_at IS NULL').get() as any).c || 0;
  return { tagged, remaining };
}

// ---------- Product AI insight ----------
const InsightSchema = z.object({
  explanation: z.string(),
  whatToWatch: z.string(),
  confidenceNote: z.string(),
});
export type ProductInsight = z.infer<typeof InsightSchema>;

function evidenceFingerprint(decision: ProductDecision): string {
  const compact = {
    p: decision.product_id,
    rev: decision.netRevenue,
    gp: decision.grossProfit,
    gm: decision.grossMargin,
    rc: decision.reviewCount,
    neg: decision.negativeShare,
    rr: decision.returnRate,
    st: decision.recommendation.primary,
    themes: decision.topComplaintThemes,
    stock: decision.current_stock,
    cov: decision.stockCoverageDays,
  };
  return crypto.createHash('md5').update(JSON.stringify(compact)).digest('hex');
}

export async function getProductInsights(db: Database.Database, productId: string): Promise<z.infer<typeof InsightSchema> & { generatedByGroq: boolean; model: string | null; cached: boolean }> {
  const decisions = computeProductDecisions(db);
  const d = decisions.find(x => x.product_id === productId);
  if (!d) throw new Error('Product not found');
  const fp = evidenceFingerprint(d);
  const key = `insight:${productId}:${fp}`;

  const cached = db.prepare('SELECT payload_json, model FROM ai_insight_cache WHERE cache_key = ?').get(key) as { payload_json: string; model: string } | undefined;
  if (cached) {
    try {
      const parsed = InsightSchema.parse(JSON.parse(cached.payload_json));
      return { ...parsed, generatedByGroq: true, model: cached.model, cached: true };
    } catch { /* regenerate */ }
  }

  if (!isGroqConfigured()) {
    throw new GroqUnavailableError('NO_KEY', 'Groq API is not configured. Set GROQ_API_KEY in your server environment to enable AI explanations. All analytics and deterministic recommendations remain available without Groq.');
  }

  const evidence = {
    product: { name: d.product_name, category: d.category },
    primaryRecommendation: d.recommendation.primary,
    recommendationReasons: d.recommendation.reasons,
    secondaryWarnings: d.recommendation.secondaryWarnings,
    evidenceStrength: d.recommendation.confidence,
    calculatedFacts: {
      netRevenueINR: d.netRevenue,
      grossProfitINR: d.grossProfit,
      grossMarginPct: d.grossMargin * 100,
      totalUnitsSold: d.totalUnitsSold,
      avgDailySalesRecent: d.avgDailySales,
      salesTrend: d.salesTrend,
      salesGrowthPct: d.salesGrowthPct,
      currentStock: d.current_stock,
      reorderLevel: d.reorder_level,
      leadTimeDays: d.lead_time_days,
      stockCoverageDays: d.stockCoverageDays,
      suggestedReorderQty: d.suggestedReorderQty,
      reviewCount: d.reviewCount,
      avgRating: d.avgRating,
      negativeReviewSharePct: d.negativeShare * 100,
      topComplaintThemes: d.topComplaintThemes,
      totalReturnedUnits: d.totalReturnedUnits,
      returnRatePct: d.returnRate * 100,
      topReturnReasons: d.topReturnReasons,
      frequentlyBoughtWith: d.frequentlyBoughtWith,
      hasReviewData: d.hasReviewData,
      hasReturnData: d.hasReturnData,
    },
  };

  const system = `You are a business analyst for an e-commerce product decision support system named ProdGuide.
You are given CALCULATED FACTS produced by a deterministic backend engine. You MUST NOT invent, recompute, or alter any numbers, counts, percentages, themes, or product names. Only reference facts present in the provided JSON.
Your job is to explain the recommendation in plain, practical business language, note what the owner should watch, and be explicit when evidence is insufficient (e.g. missing reviews/returns or low sales history).
For REVIEW_FOR_DISCONTINUATION, always mention profitability and cross-selling considerations and frame it as a human review, never an automatic decision.
Do not claim statistical certainty. Keep each field to 2-4 concise sentences.
Return JSON: {"explanation":"...","whatToWatch":"...","confidenceNote":"..."}`;

  const result = await callGroqJson<z.infer<typeof InsightSchema>>(system, JSON.stringify(evidence), InsightSchema, 'product_insight');
  const model = getGroqModel();
  db.prepare(`INSERT OR REPLACE INTO ai_insight_cache (cache_key, product_id, kind, payload_json, model) VALUES (?, ?, 'product_insight', ?, ?)`)
    .run(key, productId, JSON.stringify(result), model);
  return { ...result, generatedByGroq: true, model, cached: false };
}

// ---------- Ask ProdGuide assistant ----------
const AssistantSchema = z.object({
  answer: z.string(),
  factsUsed: z.array(z.string()),
  interpretation: z.string(),
  insufficientEvidenceNote: z.string().nullable(),
});
export type AssistantAnswer = z.infer<typeof AssistantSchema>;

export async function askProdGuide(db: Database.Database, question: string): Promise<z.infer<typeof AssistantSchema> & { generatedByGroq: boolean; model: string }> {
  if (question.length > 600) throw new Error('Question is too long. Please keep it under 600 characters.');
  const status = getDataStatus(db);
  if (!status.hasProducts || !status.hasSales) {
    return {
      answer: 'No product and sales data are currently imported. Import Products.csv and Sales.csv or load the demo dataset before asking questions.',
      factsUsed: [],
      interpretation: '',
      insufficientEvidenceNote: 'Dataset is empty.',
      generatedByGroq: false,
      model: getGroqModel(),
    };
  }

  const decisions = computeProductDecisions(db);
  const dashboard = computeDashboard(db);
  const q = question.toLowerCase();

  // Retrieve only relevant evidence (small, targeted slices)
  const attention = decisions.filter(d => d.recommendation.primary !== 'MAINTAIN');
  const byImprove = decisions.filter(d => d.recommendation.primary === 'IMPROVE');
  const byRestock = decisions.filter(d => d.recommendation.primary === 'RESTOCK');
  const byDiscontinue = decisions.filter(d => d.recommendation.primary === 'REVIEW_FOR_DISCONTINUATION');
  const byMonitor = decisions.filter(d => d.recommendation.primary === 'MONITOR');
  const byMargin = [...decisions].sort((a, b) => b.grossMargin - a.grossMargin).slice(0, 8);
  const byReturns = [...decisions].sort((a, b) => b.returnRate - a.returnRate).slice(0, 8);
  const themeCounts = new Map<string, number>();
  for (const d of decisions) for (const t of d.topComplaintThemes) themeCounts.set(t.theme, (themeCounts.get(t.theme) || 0) + t.count);

  const mentioned = decisions.find(d => q.includes(d.product_name.toLowerCase()) || q.includes(d.product_id.toLowerCase()));

  const compact = (d: ProductDecision) => ({
    id: d.product_id,
    name: d.product_name,
    category: d.category,
    primary: d.recommendation.primary,
    confidence: d.recommendation.confidence,
    reasons: d.recommendation.reasons,
    secondaryWarnings: d.recommendation.secondaryWarnings,
    netRevenue: d.netRevenue,
    grossProfit: d.grossProfit,
    grossMarginPct: d.grossMargin * 100,
    avgDailySales: d.avgDailySales,
    salesTrend: d.salesTrend,
    salesGrowthPct: d.salesGrowthPct,
    currentStock: d.current_stock,
    stockCoverageDays: d.stockCoverageDays,
    suggestedReorderQty: d.suggestedReorderQty,
    avgRating: d.avgRating,
    reviewCount: d.reviewCount,
    negativeSharePct: d.negativeShare * 100,
    returnRatePct: d.returnRate * 100,
    complaintThemes: d.topComplaintThemes,
    topReturnReasons: d.topReturnReasons,
    boughtWith: d.frequentlyBoughtWith.slice(0, 3),
  });

  let evidence: any;
  if (mentioned) {
    evidence = { matchedProduct: compact(mentioned), dashboardSummary: dashboard.kpis };
  } else if (/margin|profit/.test(q)) {
    evidence = { topByMargin: byMargin.map(compact), dashboardSummary: dashboard.kpis };
  } else if (/complaint|review|rating|feedback/.test(q)) {
    evidence = {
      complaintThemeCounts: Array.from(themeCounts.entries()).map(([theme, count]) => ({ theme, count })),
      productsWithNegativeFeedback: byImprove.map(compact).slice(0, 6),
      dashboardSummary: dashboard.kpis,
      reviewsImported: status.hasReviews,
    };
  } else if (/return/.test(q)) {
    evidence = { topByReturnRate: byReturns.map(compact), dashboardSummary: dashboard.kpis, returnsImported: status.hasReturns };
  } else if (/reorder|restock/.test(q)) {
    evidence = { restockCandidates: byRestock.map(compact), attentionWithLowStock: attention.filter(d => d.recommendation.secondaryWarnings.some(w => w.toLowerCase().includes('stock'))).map(compact), dashboardSummary: dashboard.kpis };
  } else if (/discontinu/.test(q)) {
    evidence = { discontinuationReviewCandidates: byDiscontinue.map(compact), dashboardSummary: dashboard.kpis };
  } else if (/monitor/.test(q)) {
    evidence = { monitorCandidates: byMonitor.map(compact), dashboardSummary: dashboard.kpis };
  } else {
    evidence = {
      dashboardSummary: dashboard.kpis,
      decisionCounts: dashboard.decisionCounts,
      latestSaleDate: status.latestSaleDate,
      attentionProducts: attention.slice(0, 10).map(compact),
      categorySummary: dashboard.salesByCategory,
    };
  }

  const system = `You are "Ask ProdGuide", a concise decision-support assistant inside ProdGuide.
Use ONLY the provided calculated evidence JSON. Never mention products, numbers, themes, or facts that are not in the JSON. Never calculate new financial metrics or change the recommendation categories.
Distinguish clearly between FACTS (from the JSON) and INTERPRETATION (your business framing).
If the evidence is insufficient to answer, say so explicitly in insufficientEvidenceNote and answer.
Return JSON: {"answer":"2-5 concise sentences for a business owner","factsUsed":["short fact strings referencing only provided numbers"],"interpretation":"1-2 sentences of practical framing, not new numbers","insufficientEvidenceNote":null or "explain missing data"}`;

  const evidenceFingerprint = crypto.createHash('sha256').update(JSON.stringify(evidence)).digest('hex').slice(0, 16);
  const cacheKey = `assistant:${crypto.createHash('sha256').update(`${question.trim().toLowerCase()}|${evidenceFingerprint}|${getGroqModel()}`).digest('hex')}`;
  const cached = db.prepare("SELECT payload_json FROM ai_insight_cache WHERE cache_key = ? AND (expires_at IS NULL OR expires_at > datetime('now'))").get(cacheKey) as { payload_json: string } | undefined;
  if (cached) {
    try {
      const result = AssistantSchema.parse(JSON.parse(cached.payload_json));
      return { ...result, generatedByGroq: true, model: getGroqModel(), cached: true } as z.infer<typeof AssistantSchema> & { generatedByGroq: boolean; model: string; cached: boolean };
    } catch { /* ignore invalid cache */ }
  }

  const res = await callGroqJson<z.infer<typeof AssistantSchema>>(system, `Question: ${question}\n\nCalculated evidence:\n${JSON.stringify(evidence)}`, AssistantSchema, 'assistant_answer', false, 1200);
  db.prepare(`INSERT INTO ai_insight_cache (cache_key, product_id, kind, payload_json, model, expires_at) VALUES (?, NULL, 'assistant_answer', ?, ?, datetime('now', '+1 hour')) ON CONFLICT(cache_key) DO UPDATE SET payload_json = excluded.payload_json, model = excluded.model, expires_at = excluded.expires_at`)
    .run(cacheKey, JSON.stringify(res), getGroqModel());
  return { ...res, generatedByGroq: true, model: getGroqModel() };
}

export async function verifyGroqConnection(): Promise<{ ok: boolean; message: string; model: string }> {
  const client = getClient();
  const model = getGroqModel();
  if (!client) return { ok: false, message: 'GROQ_API_KEY is not configured.', model };
  try {
    await client.chat.completions.create({
      model,
      max_tokens: 8,
      messages: [{ role: 'user', content: 'Reply with OK' }],
    });
    return { ok: true, message: `Connected to Groq using ${model}.`, model };
  } catch (err) {
    return { ok: false, message: friendlyError(err).userMessage, model };
  }
}
