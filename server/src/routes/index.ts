import { Router, type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type Database from 'better-sqlite3';
import { computeDashboard, computeProductDecisions, getProductDetail, getDataStatus } from '../services/analyticsService.js';
import { getSettings, updateSettings, DEFAULT_SETTINGS } from '../services/settingsService.js';
import { importProducts, importSales, importReviews, importReturns, getImportHistory, clearAllData } from '../services/importService.js';
import { seedDemoData } from '../services/demoDataService.js';
import { getGroqStatus, tagReviews, getProductInsights, askProdGuide, verifyGroqConnection, GroqUnavailableError, getGroqModel } from '../services/groqService.js';

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 15 * 1024 * 1024 } });

function csvFromRequest(req: Request): { text: string; filename: string | null } | null {
  if (req.file) {
    const name = (req.file.originalname || '').toLowerCase();
    if (!name.endsWith('.csv') && req.file.mimetype !== 'text/csv' && req.file.mimetype !== 'application/vnd.ms-excel') {
      throw new Error('Please upload a .csv file.');
    }
    return { text: req.file.buffer.toString('utf8'), filename: req.file.originalname || null };
  }
  if (typeof req.body?.csvText === 'string' && req.body.csvText.trim()) {
    return { text: req.body.csvText, filename: req.body.filename || 'pasted.csv' };
  }
  return null;
}

function modeFromRequest(req: Request): 'replace' | 'append' {
  return req.body?.mode === 'append' ? 'append' : (req.body?.mode === 'replace' ? 'replace' : 'append');
}

export function createApiRouter(db: Database.Database): Router {
  const router = Router();
  const wrap = (fn: (req: Request, res: Response) => any) =>
    (req: Request, res: Response, next: NextFunction) => {
      Promise.resolve(fn(req, res)).catch(next);
    };

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', app: 'ProdGuide', version: '1.0.0', groqConfigured: Boolean(process.env.GROQ_API_KEY) });
  });

  router.get('/dashboard', (_req, res) => {
    res.json(computeDashboard(db));
  });

  router.get('/products', (_req, res) => {
    res.json({ products: computeProductDecisions(db), dataStatus: getDataStatus(db) });
  });

  router.get('/products/:id', (req, res) => {
    const detail = getProductDetail(db, req.params.id);
    if (!detail) return res.status(404).json({ error: 'Product not found' });
    res.json(detail);
  });

  router.get('/products/:id/analytics', (req, res) => {
    const detail = getProductDetail(db, req.params.id);
    if (!detail) return res.status(404).json({ error: 'Product not found' });
    res.json({
      product_id: detail.product_id,
      product_name: detail.product_name,
      metrics: detail,
      salesSeries: detail.salesSeries,
      ratingDistribution: detail.ratingDistribution,
      topComplaintThemes: detail.topComplaintThemes,
      topReturnReasons: detail.topReturnReasons,
      frequentlyBoughtWith: detail.frequentlyBoughtWith,
    });
  });

  router.get('/products/:id/recommendation', (req, res) => {
    const d = computeProductDecisions(db).find(x => x.product_id === req.params.id);
    if (!d) return res.status(404).json({ error: 'Product not found' });
    res.json(d.recommendation);
  });

  router.get('/decisions', (_req, res) => {
    res.json({ decisions: computeProductDecisions(db), dataStatus: getDataStatus(db) });
  });

  router.get('/sales/analytics', (_req, res) => {
    const dashboard = computeDashboard(db);
    const decisions = computeProductDecisions(db);
    res.json({
      kpis: {
        totalRevenue: dashboard.kpis.totalRevenue,
        grossProfit: dashboard.kpis.grossProfit,
        grossMargin: dashboard.kpis.grossMargin,
        totalOrders: dashboard.kpis.totalOrders,
        totalUnitsSold: dashboard.kpis.totalUnitsSold,
        totalDiscounts: Math.round(decisions.reduce((a, d) => a + d.discountTotal, 0) * 100) / 100,
        totalRefunds: Math.round(decisions.reduce((a, d) => a + d.refundTotal, 0) * 100) / 100,
      },
      revenueTrend: dashboard.revenueTrend,
      salesByCategory: dashboard.salesByCategory,
      products: decisions.map(d => ({
        product_id: d.product_id, product_name: d.product_name, category: d.category,
        netRevenue: d.netRevenue, grossProfit: d.grossProfit, grossMargin: d.grossMargin,
        cogs: d.cogs, discountTotal: d.discountTotal, refundTotal: d.refundTotal,
        totalUnitsSold: d.totalUnitsSold, salesTrend: d.salesTrend, salesGrowthPct: d.salesGrowthPct,
        recentUnits: d.recentUnits, previousUnits: d.previousUnits,
      })),
      latestSaleDate: dashboard.dataStatus.latestSaleDate,
    });
  });

  router.get('/reviews/analytics', (req, res) => {
    const decisions = computeProductDecisions(db);
    const rows = db.prepare(`SELECT r.review_id, r.product_id, p.product_name, r.review_date, r.rating, r.review_text, r.sentiment, r.complaint_theme, r.ai_analyzed_at, r.verified_purchase
      FROM reviews r JOIN products p ON p.product_id = r.product_id ORDER BY r.review_date DESC`).all() as any[];
    const productFilter = typeof req.query.product_id === 'string' ? req.query.product_id : null;
    const from = typeof req.query.from === 'string' ? req.query.from : null;
    const to = typeof req.query.to === 'string' ? req.query.to : null;
    const filtered = rows.filter(r =>
      (!productFilter || r.product_id === productFilter) &&
      (!from || r.review_date >= from) &&
      (!to || r.review_date <= to)
    );
    const reviewCount = filtered.length;
    const sentimentFromRating = (rating: number) => rating <= 2 ? 'negative' : rating === 3 ? 'neutral' : 'positive';
    const sentimentCounts = { positive: 0, neutral: 0, negative: 0 };
    const ratingDistribution = [1,2,3,4,5].map(star => ({ star, count: filtered.filter(r => r.rating === star).length }));
    for (const r of filtered) sentimentCounts[(r.sentiment as 'positive'|'neutral'|'negative') || sentimentFromRating(r.rating)]++;

    const complaintCounts = new Map<string, number>();
    const positiveCounts = new Map<string, number>();
    for (const r of filtered) {
      if (r.complaint_theme) complaintCounts.set(r.complaint_theme, (complaintCounts.get(r.complaint_theme) || 0) + 1);
    }
    const themeTaggedCount = filtered.filter(r => Boolean(r.ai_analyzed_at)).length;

    res.json({
      totalReviews: reviewCount,
      avgRating: reviewCount ? Math.round((filtered.reduce((a, r) => a + r.rating, 0) / reviewCount) * 100) / 100 : null,
      sentimentCounts,
      sentimentPct: {
        positive: reviewCount ? Math.round((sentimentCounts.positive / reviewCount) * 10000) / 100 : 0,
        neutral: reviewCount ? Math.round((sentimentCounts.neutral / reviewCount) * 10000) / 100 : 0,
        negative: reviewCount ? Math.round((sentimentCounts.negative / reviewCount) * 10000) / 100 : 0,
      },
      ratingDistribution,
      complaintThemes: Array.from(complaintCounts.entries()).map(([theme, count]) => ({ theme, count })).sort((a,b) => b.count - a.count),
      themeTagsAvailable: themeTaggedCount > 0,
      themeTaggedCount,
      reviews: filtered.slice(0, 100),
      products: decisions.map(d => ({ product_id: d.product_id, product_name: d.product_name, reviewCount: d.reviewCount, avgRating: d.avgRating, negativeShare: d.negativeShare })),
      groqStatus: getGroqStatus(db),
    });
  });

  router.get('/returns/analytics', (_req, res) => {
    const decisions = computeProductDecisions(db);
    const rows = db.prepare(`SELECT t.*, p.product_name FROM returns t JOIN products p ON p.product_id = t.product_id ORDER BY t.return_date DESC`).all() as any[];
    const reasonCounts = new Map<string, number>();
    for (const r of rows) {
      const reason = r.return_reason || 'Unspecified';
      reasonCounts.set(reason, (reasonCounts.get(reason) || 0) + 1);
    }
    res.json({
      totalReturnedUnits: rows.reduce((a, r) => a + r.quantity, 0),
      totalRefundAmount: Math.round(rows.reduce((a, r) => a + r.refund_amount, 0) * 100) / 100,
      totalReturnRecords: rows.length,
      overallReturnRate: getDataStatus(db).counts.sales ?
        Math.round((decisions.reduce((a, d) => a + d.totalReturnedUnits, 0) / Math.max(1, decisions.reduce((a, d) => a + d.totalUnitsSold, 0))) * 10000) / 10000 : 0,
      returnReasons: Array.from(reasonCounts.entries()).map(([reason, count]) => ({ reason, count })).sort((a,b)=>b.count-a.count),
      byProduct: decisions.map(d => ({ product_id: d.product_id, product_name: d.product_name, totalReturnedUnits: d.totalReturnedUnits, returnRate: d.returnRate, refundTotal: d.refundTotal, topReturnReasons: d.topReturnReasons })),
      recentReturns: rows.slice(0, 50),
      hasReturnData: getDataStatus(db).hasReturns,
    });
  });

  // ---------- CSV import ----------
  router.post('/import/products', upload.single('file'), wrap((req, res) => {
    const csv = csvFromRequest(req);
    if (!csv) return res.status(400).json({ error: 'No CSV file or csvText provided.' });
    const result = importProducts(db, csv.text, modeFromRequest(req), csv.filename);
    if (result.importedRows > 0) db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('is_demo_data', 'false')").run();
    res.json(result);
  }));
  router.post('/import/sales', upload.single('file'), wrap((req, res) => {
    const csv = csvFromRequest(req);
    if (!csv) return res.status(400).json({ error: 'No CSV file or csvText provided.' });
    const result = importSales(db, csv.text, modeFromRequest(req), csv.filename);
    if (result.importedRows > 0) db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('is_demo_data', 'false')").run();
    res.json(result);
  }));
  router.post('/import/reviews', upload.single('file'), wrap((req, res) => {
    const csv = csvFromRequest(req);
    if (!csv) return res.status(400).json({ error: 'No CSV file or csvText provided.' });
    const result = importReviews(db, csv.text, modeFromRequest(req), csv.filename);
    if (result.importedRows > 0) db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('is_demo_data', 'false')").run();
    res.json(result);
  }));
  router.post('/import/returns', upload.single('file'), wrap((req, res) => {
    const csv = csvFromRequest(req);
    if (!csv) return res.status(400).json({ error: 'No CSV file or csvText provided.' });
    const result = importReturns(db, csv.text, modeFromRequest(req), csv.filename);
    if (result.importedRows > 0) db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('is_demo_data', 'false')").run();
    res.json(result);
  }));
  router.post('/import/demo', wrap((_req, res) => {
    const summary = seedDemoData(db);
    res.json({ success: true, synthetic: true, ...summary });
  }));
  router.get('/import/status', (_req, res) => {
    res.json(getDataStatus(db));
  });
  router.get('/import/history', (_req, res) => {
    res.json({ history: getImportHistory(db) });
  });
  router.get('/data/records/:table', (req, res) => {
    const allowed = ['products', 'sales', 'reviews', 'returns'] as const;
    const table = req.params.table;
    if (!allowed.includes(table as any)) return res.status(400).json({ error: 'Unknown dataset' });
    const rows = db.prepare(`SELECT * FROM ${table} ORDER BY rowid DESC LIMIT 200`).all();
    res.json(rows);
  });
  router.get('/import/templates/:dataset', (req, res) => {
    const templates: Record<string, string> = {
      products: 'product_id,product_name,category,unit_cost,selling_price,current_stock,reorder_level,lead_time_days,monthly_holding_cost_per_unit\nP001,Example Headphones,Audio,1200,2499,40,30,7,10\n',
      sales: 'date,order_id,product_id,quantity,unit_price,discount_amount\n2026-01-01,ORD-1001,P001,1,2499,0\n',
      reviews: 'review_id,product_id,review_date,rating,review_text,verified_purchase\nREV-1,P001,2026-01-03,5,Excellent sound quality,true\n',
      returns: 'return_id,product_id,return_date,quantity,refund_amount,order_id,return_reason\nRET-1,P001,2026-01-06,1,2499,ORD-1001,Defective on arrival\n',
    };
    const t = templates[req.params.dataset];
    if (!t) return res.status(404).json({ error: 'Unknown template' });
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.dataset}_template.csv"`);
    res.send(t);
  });

  router.delete('/data', wrap((_req, res) => {
    clearAllData(db);
    res.json({ success: true, message: 'All imported and demo data removed.' });
  }));
  router.post('/data/demo/remove', wrap((_req, res) => {
    clearAllData(db);
    res.json({ success: true, message: 'Demo dataset removed.' });
  }));

  // ---------- AI ----------
  router.get('/ai/status', async (_req, res, next) => {
    try {
      const status = getGroqStatus(db);
      if (status.configured) {
        const check = await verifyGroqConnection();
        res.json({ ...status, connectionOk: check.ok, connectionMessage: check.message });
      } else {
        res.json({ ...status, connectionOk: false, connectionMessage: 'GROQ_API_KEY is not configured.' });
      }
    } catch (e) { next(e); }
  });

  router.post('/ai/tag-reviews', wrap(async (_req, res) => {
    try {
      const result = await tagReviews(db, 40);
      res.json({ success: true, tagged: result.tagged, remaining: result.remaining });
    } catch (err) {
      if (err instanceof GroqUnavailableError) {
        return res.status(503).json({ error: err.userMessage, code: err.code });
      }
      throw err;
    }
  }));

  router.post('/ai/product-insights', wrap(async (req, res) => {
    const parsed = z.object({ product_id: z.string().min(1) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'product_id is required.' });
    try {
      const insight = await getProductInsights(db, parsed.data.product_id);
      res.json(insight);
    } catch (err: any) {
      if (err instanceof GroqUnavailableError) return res.status(503).json({ error: err.userMessage, code: err.code });
      if (err?.message === 'Product not found') return res.status(404).json({ error: 'Product not found' });
      throw err;
    }
  }));

  router.post('/ai/assistant', wrap(async (req, res) => {
    const parsed = z.object({ question: z.string().trim().min(1).max(600) }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Please provide a question (max 600 characters).' });
    try {
      const answer = await askProdGuide(db, parsed.data.question);
      res.json(answer);
    } catch (err) {
      if (err instanceof GroqUnavailableError) return res.status(503).json({ error: err.userMessage, code: err.code });
      throw err;
    }
  }));

  // ---------- Settings ----------
  router.get('/settings', (_req, res) => {
    res.json({
      settings: getSettings(db),
      defaults: DEFAULT_SETTINGS,
      groq: getGroqStatus(db),
      dataset: getDataStatus(db),
      model: getGroqModel(),
    });
  });

  router.post('/settings', wrap((req, res) => {
    const schema = z.object({
      target_stock_coverage_days: z.number().min(1).max(365).optional(),
      recent_period_days: z.number().min(7).max(365).optional(),
      comparison_period_days: z.number().min(7).max(365).optional(),
      default_lead_time_days: z.number().min(0).max(180).optional(),
      min_sales_for_analysis: z.number().min(1).max(1000).optional(),
      restock_coverage_buffer_days: z.number().min(0).max(90).optional(),
      negative_review_threshold: z.number().min(0).max(1).optional(),
      return_rate_threshold: z.number().min(0).max(1).optional(),
      min_margin_for_restock: z.number().min(-1).max(1).optional(),
      discontinuation_min_days: z.number().min(7).max(730).optional(),
      discontinued_max_avg_daily_sales: z.number().min(0).max(100).optional(),
      assume_returns_unsellable: z.boolean().optional(),
    });
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: 'Invalid settings', details: parsed.error.flatten() });
    const settings = updateSettings(db, parsed.data);
    res.json({ settings, groq: getGroqStatus(db), dataset: getDataStatus(db), model: getGroqModel() });
  }));

  return router;
}
