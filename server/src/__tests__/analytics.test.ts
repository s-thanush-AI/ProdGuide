import { describe, it, expect, beforeEach } from 'vitest';
import type Database from 'better-sqlite3';
import { createTestDb } from '../db/index.js';
import { DEFAULT_SETTINGS } from '../services/settingsService.js';
import { computeProductMetrics, computeDashboard } from '../services/analyticsService.js';
import { buildRecommendation } from '../services/recommendationService.js';
import { importProducts, importSales, importReviews, importReturns } from '../services/importService.js';
import { seedDemoData } from '../services/demoDataService.js';

let db: Database.Database;
beforeEach(() => { db = createTestDb(); });

function baseProduct(overrides: any = {}) {
  return {
    product_id: 'P1', product_name: 'Test Product', category: 'Test',
    unit_cost: 100, selling_price: 200, current_stock: 100, reorder_level: 20,
    lead_time_days: 7, monthly_holding_cost_per_unit: null,
    totalUnitsSold: 0, totalOrders: 0, grossRevenue: 0, discountTotal: 0, refundTotal: 0,
    netRevenue: 0, cogs: 0, grossProfit: 0, grossMargin: 0, avgDailySales: 0,
    recentUnits: 0, previousUnits: 0, salesGrowthPct: null, salesTrend: 'stable' as const,
    lastSaleDate: null, daysOfSalesHistory: 0, stockCoverageDays: null, inventoryValue: 0,
    suggestedReorderQty: 0, isBelowReorder: false, reviewCount: 0, avgRating: null,
    positiveCount: 0, neutralCount: 0, negativeCount: 0, negativeShare: 0, positiveShare: 0,
    topComplaintThemes: [], totalReturnedUnits: 0, returnRate: 0, topReturnReasons: [],
    frequentlyBoughtWith: [], hasSalesData: false, hasReviewData: false, hasReturnData: false,
    ...overrides,
  };
}

describe('Profit calculations via imported CSV', () => {
  it('computes gross profit, gross margin, net revenue with discounts and refunds', () => {
    importProducts(db, 'product_id,product_name,category,unit_cost,selling_price,current_stock,reorder_level\nP1,Widget,Test,100,200,50,10', 'append', null);
    importSales(db, 'date,order_id,product_id,quantity,unit_price,discount_amount\n2026-01-01,O1,P1,10,200,100\n2026-01-02,O2,P1,10,,0', 'append', null);
    importReturns(db, 'return_id,product_id,return_date,quantity,refund_amount,order_id,return_reason\nR1,P1,2026-01-03,2,400,O1,Defective', 'append', null);

    const [m] = computeProductMetrics(db, DEFAULT_SETTINGS);
    // gross revenue = 10*200 + 10*200 (default selling price) = 4000
    expect(m.grossRevenue).toBe(4000);
    expect(m.discountTotal).toBe(100);
    expect(m.refundTotal).toBe(400);
    expect(m.netRevenue).toBe(3500);
    expect(m.cogs).toBe(2000); // 20 units * 100
    expect(m.grossProfit).toBe(1500);
    expect(m.grossMargin).toBeCloseTo(1500 / 3500, 4);
    expect(m.totalReturnedUnits).toBe(2);
    expect(m.returnRate).toBeCloseTo(2 / 20, 4);
  });

  it('computes stock coverage and "No recent sales" handling', () => {
    importProducts(db, 'product_id,product_name,category,unit_cost,selling_price,current_stock,reorder_level,lead_time_days\nP1,Widget,Test,100,200,60,10,5', 'append', null);
    importSales(db, 'date,order_id,product_id,quantity\n2026-01-01,O1,P1,30\n2026-01-11,O2,P1,30', 'append', null);
    const [m] = computeProductMetrics(db, DEFAULT_SETTINGS);
    // latest sale 2026-01-11, recent 30 days includes both => 60 units / 30 days = 2/day
    expect(m.avgDailySales).toBe(2);
    expect(m.stockCoverageDays).toBe(30);
    // target = 30 + 5 lead = 35 days * 2 = 70 units - 60 stock = 10
    expect(m.suggestedReorderQty).toBe(10);
    expect(m.inventoryValue).toBe(6000);
  });

  it('excludes unsellable returned units from sellable stock when configured', () => {
    importProducts(db, 'product_id,product_name,category,unit_cost,selling_price,current_stock,reorder_level,lead_time_days\nP1,Widget,Test,100,200,60,10,5', 'append', null);
    importSales(db, 'date,order_id,product_id,quantity\n2026-01-01,O1,P1,30\n2026-01-11,O2,P1,30', 'append', null);
    importReturns(db, 'return_id,product_id,return_date,quantity,refund_amount,order_id,return_reason\nR1,P1,2026-01-12,10,2000,O2,Defective', 'append', null);

    const unsellable = computeProductMetrics(db, { ...DEFAULT_SETTINGS, assume_returns_unsellable: true })[0];
    const resellable = computeProductMetrics(db, { ...DEFAULT_SETTINGS, assume_returns_unsellable: false })[0];
    // 50 sellable units / 2 per day = 25 days; target = 35 days * 2 = 70 -> reorder 20
    expect(unsellable.stockCoverageDays).toBe(30);
    expect(unsellable.suggestedReorderQty).toBe(20);
    expect(resellable.stockCoverageDays).toBe(30);
    expect(resellable.suggestedReorderQty).toBe(10);
  });

  it('returns null stockCoverageDays when there are no recent sales', () => {
    importProducts(db, 'product_id,product_name,category,unit_cost,selling_price,current_stock,reorder_level\nP1,Widget,Test,100,200,60,10\nP2,Other,Test,50,100,10,2', 'append', null);
    // latest sale in dataset is 2026-01-01 (P2), so P1's 2025 sale is outside the recent window
    importSales(db, 'date,order_id,product_id,quantity\n2025-01-01,O1,P1,30\n2026-01-01,O2,P2,1', 'append', null);
    const m = computeProductMetrics(db, DEFAULT_SETTINGS).find(x => x.product_id === 'P1')!;
    expect(m.avgDailySales).toBe(0);
    expect(m.stockCoverageDays).toBeNull();
    expect(m.salesTrend).toBe('no_recent_sales');
  });

  it('computes sales trend relative to the latest sale date, not today', () => {
    importProducts(db, 'product_id,product_name,category,unit_cost,selling_price,current_stock,reorder_level\nP1,Widget,Test,100,200,60,10', 'append', null);
    // two 30-day periods relative to latest sale 2020-03-01:
    // previous 30 days (Jan2..Jan31) = 30 units, recent 30 days (Feb1..Mar1) = 60 units
    const rows = ['date,order_id,product_id,quantity'];
    for (let i = 0; i < 30; i++) {
      const d = new Date(Date.UTC(2020, 0, 2 + i)).toISOString().slice(0, 10);
      rows.push(`${d},O${i},P1,1`);
    }
    for (let i = 0; i < 30; i++) {
      const d = new Date(Date.UTC(2020, 1, 1 + i)).toISOString().slice(0, 10);
      rows.push(`${d},R${i},P1,2`);
    }
    importSales(db, rows.join('\n'), 'append', null);
    const [m] = computeProductMetrics(db, DEFAULT_SETTINGS);
    expect(m.recentUnits).toBe(60);
    expect(m.previousUnits).toBe(30);
    expect(m.salesGrowthPct).toBe(100);
    expect(m.salesTrend).toBe('growing');
  });
});

describe('Recommendation engine', () => {
  it('applies priority IMPROVE > DISCONTINUE > RESTOCK > MONITOR > MAINTAIN and keeps secondary warnings', () => {
    const m = baseProduct({
      hasSalesData: true, hasReviewData: true, reviewCount: 20, negativeShare: 0.4,
      avgRating: 2.5, negativeCount: 8, daysOfSalesHistory: 90, totalUnitsSold: 200,
      avgDailySales: 2, recentUnits: 60, previousUnits: 60, grossMargin: 0.5,
      grossProfit: 1000, netRevenue: 2000, stockCoverageDays: 5, isBelowReorder: true,
      topComplaintThemes: [{ theme: 'Battery life', count: 6 }],
    });
    const rec = buildRecommendation(m, DEFAULT_SETTINGS);
    expect(rec.primary).toBe('IMPROVE');
    expect(rec.secondaryWarnings.some(w => w.toLowerCase().includes('stock'))).toBe(true);
    expect(rec.confidence).toBe('High');
  });

  it('assigns MONITOR when evidence is insufficient', () => {
    const rec = buildRecommendation(baseProduct({ hasSalesData: false, daysOfSalesHistory: 0 }), DEFAULT_SETTINGS);
    expect(rec.primary).toBe('MONITOR');
    expect(rec.reasons.some(r => r.toLowerCase().includes('not enough data'))).toBe(true);
  });

  it('does not recommend discontinuation on declining sales alone', () => {
    const m = baseProduct({
      hasSalesData: true, daysOfSalesHistory: 90, totalUnitsSold: 300, avgDailySales: 3,
      salesTrend: 'declining', salesGrowthPct: -30, grossMargin: 0.45, grossProfit: 3000,
      recentUnits: 60, previousUnits: 100, stockCoverageDays: 30,
    });
    const rec = buildRecommendation(m, DEFAULT_SETTINGS);
    expect(rec.primary).not.toBe('REVIEW_FOR_DISCONTINUATION');
  });

  it('assigns REVIEW_FOR_DISCONTINUATION with cross-sell warning when appropriate', () => {
    const m = baseProduct({
      hasSalesData: true, hasReviewData: true, reviewCount: 10, daysOfSalesHistory: 90,
      totalUnitsSold: 15, avgDailySales: 0.2, salesTrend: 'declining', grossMargin: 0.02,
      grossProfit: 10, netRevenue: 500, monthly_holding_cost_per_unit: 50, current_stock: 100,
      frequentlyBoughtWith: [{ product_id: 'P2', product_name: 'Companion', coPurchaseCount: 8 }],
    });
    const rec = buildRecommendation(m, DEFAULT_SETTINGS);
    expect(rec.primary).toBe('REVIEW_FOR_DISCONTINUATION');
    expect(rec.secondaryWarnings.some(w => w.toLowerCase().includes('cross-sell'))).toBe(true);
  });

  it('assigns MAINTAIN for healthy stable products', () => {
    const m = baseProduct({
      hasSalesData: true, hasReviewData: true, hasReturnData: true,
      daysOfSalesHistory: 90, totalUnitsSold: 200, reviewCount: 20, avgRating: 4.6,
      totalReturnedUnits: 1, returnRate: 0.005, grossMargin: 0.45, grossProfit: 4000,
      netRevenue: 9000, avgDailySales: 2, recentUnits: 60, previousUnits: 58,
      salesTrend: 'stable', stockCoverageDays: 40,
    });
    const rec = buildRecommendation(m, DEFAULT_SETTINGS);
    expect(rec.primary).toBe('MAINTAIN');
  });

  it('prioritizes discontinuation review for weak demand, poor margin, and excess inventory', () => {
    const m = baseProduct({
      hasSalesData: true, hasReviewData: true, hasReturnData: true,
      daysOfSalesHistory: 120, totalUnitsSold: 80, avgDailySales: 0.6,
      recentUnits: 18, previousUnits: 22, salesTrend: 'declining', salesGrowthPct: -18.18,
      grossMargin: 0.092, grossProfit: 100, netRevenue: 1087,
      current_stock: 220, reorder_level: 40, lead_time_days: 7,
      stockCoverageDays: 220 / 0.6, reviewCount: 20, negativeCount: 9,
      negativeShare: 0.45, avgRating: 2.8, returnRate: 0.04,
    });
    const rec = buildRecommendation(m, DEFAULT_SETTINGS);
    expect(rec.primary).toBe('REVIEW_FOR_DISCONTINUATION');
    expect(rec.summary).toContain('220 units');
  });
});

describe('CSV validation', () => {
  it('reports missing required columns', () => {
    const res = importProducts(db, 'product_id,product_name\nP1,Widget', 'append', null);
    expect(res.importedRows).toBe(0);
    expect(res.errors.some(e => e.message.includes('unit_cost'))).toBe(true);
  });
  it('rejects unknown product references and duplicates', () => {
    importProducts(db, 'product_id,product_name,category,unit_cost,selling_price,current_stock,reorder_level\nP1,A,X,10,20,5,2', 'append', null);
    const r1 = importSales(db, 'date,order_id,product_id,quantity\n2026-01-01,O1,UNKNOWN,1', 'append', null);
    expect(r1.importedRows).toBe(0);
    expect(r1.errors[0].message).toContain('Unknown product_id');
    const csv = 'date,order_id,product_id,quantity\n2026-01-01,O1,P1,1\n2026-01-01,O1,P1,1';
    const r2 = importSales(db, csv, 'append', null);
    expect(r2.importedRows).toBe(1);
    expect(r2.skippedRows).toBe(1);
  });
  it('replace mode clears dependent data and does not corrupt on transaction', () => {
    importProducts(db, 'product_id,product_name,category,unit_cost,selling_price,current_stock,reorder_level\nP1,A,X,10,20,5,2', 'append', null);
    importSales(db, 'date,order_id,product_id,quantity\n2026-01-01,O1,P1,1', 'append', null);
    const bad = importSales(db, 'date,order_id,product_id,quantity\nnot-a-date,O2,P1,1', 'replace', null);
    expect(bad.errors.length).toBeGreaterThan(0);
    expect((db.prepare('SELECT COUNT(*) as c FROM sales').get() as any).c).toBe(0);
  });
});

describe('Demo dataset', () => {
  it('generates meaningful decisions across all five categories', () => {
    seedDemoData(db);
    const dashboard = computeDashboard(db);
    expect(dashboard.kpis.productsAnalyzed).toBe(12);
    expect(dashboard.revenueTrend.length).toBe(30);
    const counts = dashboard.decisionCounts;
    // All 5 categories should appear
    for (const k of ['IMPROVE','REVIEW_FOR_DISCONTINUATION','RESTOCK','MONITOR','MAINTAIN'] as const) {
      expect(counts[k], `expected at least one ${k}`).toBeGreaterThan(0);
    }
  });
});
