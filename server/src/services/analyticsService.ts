import type Database from 'better-sqlite3';
import { differenceInCalendarDays, parseISO, subDays, format } from 'date-fns';
import type { AppSettings, ProductMetrics, DashboardData, Recommendation, SaleRow, ReviewRow, ReturnRow, ProductRow } from '../types/index.js';
import { round2, round4, safeDivide } from '../utils/format.js';
import { getSettings } from './settingsService.js';
import { buildRecommendation } from './recommendationService.js';

export function getLatestSaleDate(db: Database.Database): string | null {
  const row = db.prepare('SELECT MAX(date) as maxDate FROM sales').get() as { maxDate: string | null } | undefined;
  return row?.maxDate ?? null;
}

export function getDataStatus(db: Database.Database) {
  const counts = {
    products: (db.prepare('SELECT COUNT(*) as c FROM products').get() as any).c as number,
    sales: (db.prepare('SELECT COUNT(*) as c FROM sales').get() as any).c as number,
    reviews: (db.prepare('SELECT COUNT(*) as c FROM reviews').get() as any).c as number,
    returns: (db.prepare('SELECT COUNT(*) as c FROM returns').get() as any).c as number,
  };
  const demo = db.prepare("SELECT value FROM app_settings WHERE key = 'is_demo_data'").get() as { value: string } | undefined;
  return {
    hasProducts: counts.products > 0,
    hasSales: counts.sales > 0,
    hasReviews: counts.reviews > 0,
    hasReturns: counts.returns > 0,
    isDemo: demo?.value === 'true' && counts.products > 0 && counts.sales > 0,
    latestSaleDate: getLatestSaleDate(db),
    counts,
  };
}

function toDate(d: string): Date {
  // treat as local date (YYYY-MM-DD)
  return parseISO(d);
}

function sum(nums: number[]): number { return nums.reduce((a, b) => a + b, 0); }

export function computeProductMetrics(db: Database.Database, settings?: AppSettings): ProductMetrics[] {
  const s = settings ?? getSettings(db);
  const products = db.prepare('SELECT * FROM products ORDER BY product_name').all() as ProductRow[];
  if (products.length === 0) return [];

  const latestSaleDate = getLatestSaleDate(db);
  const anchor = latestSaleDate ? toDate(latestSaleDate) : null;
  const recentStart = anchor ? format(subDays(anchor, s.recent_period_days - 1), 'yyyy-MM-dd') : null;
  const prevEnd = anchor ? format(subDays(anchor, s.recent_period_days), 'yyyy-MM-dd') : null;
  const prevStart = anchor ? format(subDays(anchor, s.recent_period_days + s.comparison_period_days - 1), 'yyyy-MM-dd') : null;

  const allSales = db.prepare('SELECT * FROM sales').all() as SaleRow[];
  const allReviews = db.prepare('SELECT * FROM reviews').all() as ReviewRow[];
  const allReturns = db.prepare('SELECT * FROM returns').all() as ReturnRow[];

  const salesByProduct = new Map<string, SaleRow[]>();
  for (const row of allSales) {
    const arr = salesByProduct.get(row.product_id) || [];
    arr.push(row);
    salesByProduct.set(row.product_id, arr);
  }
  const reviewsByProduct = new Map<string, ReviewRow[]>();
  for (const row of allReviews) {
    const arr = reviewsByProduct.get(row.product_id) || [];
    arr.push(row);
    reviewsByProduct.set(row.product_id, arr);
  }
  const returnsByProduct = new Map<string, ReturnRow[]>();
  for (const row of allReturns) {
    const arr = returnsByProduct.get(row.product_id) || [];
    arr.push(row);
    returnsByProduct.set(row.product_id, arr);
  }

  // cross-sell: products bought together by order
  const orderProducts = new Map<string, Set<string>>();
  for (const row of allSales) {
    const set = orderProducts.get(row.order_id) || new Set<string>();
    set.add(row.product_id);
    orderProducts.set(row.order_id, set);
  }
  const pairCounts = new Map<string, number>(); // key "a||b" sorted
  for (const set of orderProducts.values()) {
    const ids = Array.from(set).sort();
    for (let i = 0; i < ids.length; i++) {
      for (let j = i + 1; j < ids.length; j++) {
        const key = `${ids[i]}||${ids[j]}`;
        pairCounts.set(key, (pairCounts.get(key) || 0) + 1);
      }
    }
  }
  const productNameById = new Map(products.map(p => [p.product_id, p.product_name]));

  return products.map(p => {
    const sales = salesByProduct.get(p.product_id) || [];
    const reviews = reviewsByProduct.get(p.product_id) || [];
    const returns = returnsByProduct.get(p.product_id) || [];

    const unitsSold = sum(sales.map(r => r.quantity));
    const orderIds = new Set(sales.map(r => r.order_id));
    const grossRevenue = sum(sales.map(r => r.quantity * (r.unit_price ?? p.selling_price)));
    const discountTotal = sum(sales.map(r => r.discount_amount || 0));
    const refundTotal = sum(returns.map(r => r.refund_amount || 0));
    const netRevenue = grossRevenue - discountTotal - refundTotal;
    const cogs = unitsSold * p.unit_cost;
    const grossProfit = netRevenue - cogs;
    const grossMargin = netRevenue > 0 ? round4(grossProfit / netRevenue) : 0;

    // sales history window
    const saleDates = sales.map(r => r.date).sort();
    const firstSale = saleDates[0] || null;
    const lastSale = saleDates[saleDates.length - 1] || null;
    const daysOfSalesHistory = firstSale && lastSale ? differenceInCalendarDays(toDate(lastSale), toDate(firstSale)) + 1 : 0;

    // recent/previous period based on anchor (latest sale date in dataset)
    let recentUnits = 0;
    let previousUnits = 0;
    if (anchor && recentStart && prevStart && prevEnd) {
      for (const r of sales) {
        if (r.date >= recentStart && r.date <= latestSaleDate!) recentUnits += r.quantity;
        else if (r.date >= prevStart && r.date <= prevEnd) previousUnits += r.quantity;
      }
    }
    const avgDailySales = (anchor && recentStart) ? recentUnits / s.recent_period_days : 0;

    let salesGrowthPct: number | null = null;
    let salesTrend: ProductMetrics['salesTrend'] = 'insufficient_data';
    if (!anchor || sales.length === 0) {
      salesTrend = 'insufficient_data';
      salesGrowthPct = null;
    } else if (recentUnits === 0 && previousUnits === 0) {
      // has sales but not in recent windows
      salesTrend = 'no_recent_sales';
      salesGrowthPct = null;
    } else if (previousUnits === 0 && recentUnits > 0) {
      salesTrend = 'growing';
      salesGrowthPct = null; // no baseline; show as new/growing without % 
    } else {
      salesGrowthPct = ((recentUnits - previousUnits) / previousUnits) * 100;
      if (salesGrowthPct > 10) salesTrend = 'growing';
      else if (salesGrowthPct < -10) salesTrend = 'declining';
      else salesTrend = 'stable';
    }

    // returns (computed before inventory so unsellable returns affect coverage/reorder)
    const totalReturnedUnits = sum(returns.map(r => r.quantity));
    const returnRate = unitsSold > 0 ? totalReturnedUnits / unitsSold : 0;

    // inventory: when returns cannot be resold, they are excluded from sellable stock
    // Inventory coverage always uses the recorded physical stock divided by actual recent unit demand.
    // Returned units are excluded only from sellable stock for reorder calculations when configured.
    const sellableStock = s.assume_returns_unsellable ? Math.max(0, p.current_stock - totalReturnedUnits) : p.current_stock;
    const stockCoverageDays = avgDailySales > 0 ? p.current_stock / avgDailySales : null;
    const inventoryValue = p.current_stock * p.unit_cost;
    const leadTime = p.lead_time_days ?? s.default_lead_time_days;
    const targetDays = s.target_stock_coverage_days + leadTime;
    const targetUnits = avgDailySales * targetDays;
    const suggestedReorderQty = avgDailySales > 0 ? Math.max(0, Math.ceil(targetUnits - sellableStock)) : 0;
    const isBelowReorder = sellableStock <= p.reorder_level;

    // reviews
    const reviewCount = reviews.length;
    const avgRating = reviewCount > 0 ? sum(reviews.map(r => r.rating)) / reviewCount : null;
    const positiveCount = reviews.filter(r => r.rating >= 4).length;
    const neutralCount = reviews.filter(r => r.rating === 3).length;
    const negativeCount = reviews.filter(r => r.rating <= 2).length;
    const negativeShare = reviewCount > 0 ? negativeCount / reviewCount : 0;
    const positiveShare = reviewCount > 0 ? positiveCount / reviewCount : 0;

    // complaint themes: prefer AI-tagged themes; if none tagged, fall back to null/unavailable marker handled by UI
    const themeCounts = new Map<string, number>();
    for (const r of reviews) {
      const theme = (r.complaint_theme || '').trim();
      if (theme) themeCounts.set(theme, (themeCounts.get(theme) || 0) + 1);
    }
    const topComplaintThemes = Array.from(themeCounts.entries())
      .map(([theme, count]) => ({ theme, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // return reasons
    const reasonCounts = new Map<string, number>();
    for (const r of returns) {
      const reason = (r.return_reason || '').trim() || 'Unspecified';
      reasonCounts.set(reason, (reasonCounts.get(reason) || 0) + 1);
    }
    const topReturnReasons = Array.from(reasonCounts.entries())
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    // frequently bought with
    const boughtWith: { product_id: string; product_name: string; coPurchaseCount: number }[] = [];
    for (const [key, count] of pairCounts.entries()) {
      const [a, b] = key.split('||');
      if (a === p.product_id) boughtWith.push({ product_id: b, product_name: productNameById.get(b) || b, coPurchaseCount: count });
      else if (b === p.product_id) boughtWith.push({ product_id: a, product_name: productNameById.get(a) || a, coPurchaseCount: count });
    }
    boughtWith.sort((x, y) => y.coPurchaseCount - x.coPurchaseCount);

    return {
      product_id: p.product_id,
      product_name: p.product_name,
      category: p.category,
      unit_cost: p.unit_cost,
      selling_price: p.selling_price,
      current_stock: p.current_stock,
      reorder_level: p.reorder_level,
      lead_time_days: leadTime,
      monthly_holding_cost_per_unit: p.monthly_holding_cost_per_unit,

      totalUnitsSold: unitsSold,
      totalOrders: orderIds.size,
      grossRevenue: round2(grossRevenue),
      discountTotal: round2(discountTotal),
      refundTotal: round2(refundTotal),
      netRevenue: round2(netRevenue),
      cogs: round2(cogs),
      grossProfit: round2(grossProfit),
      grossMargin,
      avgDailySales: round2(avgDailySales),
      recentUnits,
      previousUnits,
      salesGrowthPct: salesGrowthPct === null ? null : round2(salesGrowthPct),
      salesTrend,
      lastSaleDate: lastSale,
      daysOfSalesHistory,

      stockCoverageDays: stockCoverageDays === null ? null : round2(stockCoverageDays),
      inventoryValue: round2(inventoryValue),
      suggestedReorderQty,
      isBelowReorder,

      reviewCount,
      avgRating: avgRating === null ? null : round2(avgRating),
      positiveCount,
      neutralCount,
      negativeCount,
      negativeShare: round4(negativeShare),
      positiveShare: round4(positiveShare),
      topComplaintThemes,

      totalReturnedUnits,
      returnRate: round4(returnRate),
      topReturnReasons,

      frequentlyBoughtWith: boughtWith.slice(0, 5),

      hasSalesData: sales.length > 0,
      hasReviewData: reviews.length > 0,
      hasReturnData: returns.length > 0,
    };
  });
}

export function computeProductDecisions(db: Database.Database, settings?: AppSettings) {
  const s = settings ?? getSettings(db);
  const metrics = computeProductMetrics(db, s);
  return metrics.map(m => ({
    ...m,
    recommendation: buildRecommendation(m, s),
  }));
}

export function computeDashboard(db: Database.Database): DashboardData {
  const settings = getSettings(db);
  const decisions = computeProductDecisions(db, settings);
  const status = getDataStatus(db);

  const totalRevenue = round2(sum(decisions.map(d => d.netRevenue)));
  const grossProfit = round2(sum(decisions.map(d => d.grossProfit)));
  const totalCogs = round2(sum(decisions.map(d => d.cogs)));
  // gross margin overall based on net revenue
  const grossMargin = totalRevenue > 0 ? round4(grossProfit / totalRevenue) : 0;
  const totalUnitsSold = sum(decisions.map(d => d.totalUnitsSold));
  const totalReturnedUnits = sum(decisions.map(d => d.totalReturnedUnits));
  const overallReturnRate = totalUnitsSold > 0 ? round2(totalReturnedUnits / totalUnitsSold) : 0;

  const ratings = decisions.filter(d => d.avgRating !== null);
  const avgProductRating = ratings.length ? round2(sum(ratings.map(d => d.avgRating as number)) / ratings.length) : null;

  const decisionCounts: Record<Recommendation, number> = {
    IMPROVE: 0,
    REVIEW_FOR_DISCONTINUATION: 0,
    RESTOCK: 0,
    MONITOR: 0,
    MAINTAIN: 0,
  };
  for (const d of decisions) decisionCounts[d.recommendation.primary]++;

  const productsRequiringAttention = decisions.filter(d => d.recommendation.primary !== 'MAINTAIN').length;

  // Revenue trend by day (last 30 days in data based on anchor)
  const latest = status.latestSaleDate;
  const trend: { date: string; revenue: number; profit: number }[] = [];
  if (latest) {
    const anchor = toDate(latest);
    const start = subDays(anchor, 29);
    // Build map by date
    const salesRows = db.prepare('SELECT s.date, s.product_id, s.quantity, s.unit_price, s.discount_amount, p.selling_price, p.unit_cost FROM sales s JOIN products p ON p.product_id = s.product_id WHERE s.date >= ? AND s.date <= ?').all(format(start, 'yyyy-MM-dd'), latest) as any[];
    const returnsRows = db.prepare('SELECT return_date as date, product_id, refund_amount FROM returns WHERE return_date >= ? AND return_date <= ?').all(format(start, 'yyyy-MM-dd'), latest) as any[];
    const byDate = new Map<string, { revenue: number; profit: number }>();
    for (let i = 0; i < 30; i++) {
      const d = format(subDays(anchor, 29 - i), 'yyyy-MM-dd');
      byDate.set(d, { revenue: 0, profit: 0 });
    }
    for (const r of salesRows) {
      const entry = byDate.get(r.date);
      if (!entry) continue;
      const rev = r.quantity * (r.unit_price ?? r.selling_price) - (r.discount_amount || 0);
      const cogs = r.quantity * r.unit_cost;
      entry.revenue += rev;
      entry.profit += (rev - cogs);
    }
    // subtract refunds from profit/revenue on return date
    for (const r of returnsRows) {
      const entry = byDate.get(r.date);
      if (!entry) continue;
      entry.revenue -= (r.refund_amount || 0);
      entry.profit -= (r.refund_amount || 0);
    }
    for (const [date, v] of byDate.entries()) {
      trend.push({ date, revenue: round2(v.revenue), profit: round2(v.profit) });
    }
  }

  // Sales by category
  const catMap = new Map<string, { category: string; revenue: number; profit: number }>();
  for (const d of decisions) {
    const entry = catMap.get(d.category) || { category: d.category, revenue: 0, profit: 0 };
    entry.revenue += d.netRevenue;
    entry.profit += d.grossProfit;
    catMap.set(d.category, entry);
  }
  const salesByCategory = Array.from(catMap.values()).map(c => ({ ...c, revenue: round2(c.revenue), profit: round2(c.profit) })).sort((a, b) => b.revenue - a.revenue);

  const topProducts = [...decisions]
    .sort((a, b) => b.netRevenue - a.netRevenue)
    .slice(0, 8)
    .map(d => ({ product_id: d.product_id, product_name: d.product_name, revenue: d.netRevenue, profit: d.grossProfit }));

  const priorityOrder: Recommendation[] = ['IMPROVE', 'REVIEW_FOR_DISCONTINUATION', 'RESTOCK', 'MONITOR', 'MAINTAIN'];
  const attentionProducts = decisions
    .filter(d => d.recommendation.primary !== 'MAINTAIN')
    .sort((a, b) => {
      const pa = priorityOrder.indexOf(a.recommendation.primary);
      const pb = priorityOrder.indexOf(b.recommendation.primary);
      if (pa !== pb) return pa - pb;
      // within same, higher urgency: lower stock coverage / higher negative share / lower margin
      return b.netRevenue - a.netRevenue;
    })
    .slice(0, 6)
    .map(d => ({
      product_id: d.product_id,
      product_name: d.product_name,
      recommendation: d.recommendation.primary,
      summary: d.recommendation.summary,
      confidence: d.recommendation.confidence,
      netRevenue: d.netRevenue,
      grossMargin: d.grossMargin,
    }));

  return {
    kpis: {
      totalRevenue,
      grossProfit,
      grossMargin,
      productsAnalyzed: decisions.length,
      productsRequiringAttention,
      avgProductRating,
      overallReturnRate,
      totalOrders: (db.prepare('SELECT COUNT(DISTINCT order_id) as c FROM sales').get() as any).c || 0,
      totalUnitsSold,
    },
    decisionCounts,
    revenueTrend: trend,
    salesByCategory,
    topProducts,
    attentionProducts,
    dataStatus: {
      hasProducts: status.hasProducts,
      hasSales: status.hasSales,
      hasReviews: status.hasReviews,
      hasReturns: status.hasReturns,
      isDemo: status.isDemo,
      latestSaleDate: status.latestSaleDate,
    },
  };
}

export function getProductDetail(db: Database.Database, productId: string) {
  const settings = getSettings(db);
  const decisions = computeProductDecisions(db, settings);
  const found = decisions.find(d => d.product_id === productId);
  if (!found) return null;

  // sales trend series per day (all time, aggregated)
  const salesRows = db.prepare(`SELECT date, SUM(quantity) as units, SUM(quantity * COALESCE(unit_price, (SELECT selling_price FROM products WHERE product_id = ?))) - SUM(discount_amount) as revenue
    FROM sales WHERE product_id = ? GROUP BY date ORDER BY date`).all(productId, productId) as any[];
  // subtract refunds per day
  const refundRows = db.prepare(`SELECT return_date as date, SUM(refund_amount) as refunds FROM returns WHERE product_id = ? GROUP BY return_date`).all(productId) as any[];
  const refundMap = new Map(refundRows.map(r => [r.date, r.refunds as number]));
  const salesSeries = salesRows.map(r => ({
    date: r.date,
    units: r.units as number,
    revenue: round2((r.revenue as number) - (refundMap.get(r.date) || 0)),
  }));

  const reviewRows = db.prepare(`SELECT review_id, review_date, rating, review_text, sentiment, complaint_theme, verified_purchase
    FROM reviews WHERE product_id = ? ORDER BY review_date DESC`).all(productId) as any[];

  const returnRows = db.prepare(`SELECT return_id, return_date, quantity, refund_amount, return_reason
    FROM returns WHERE product_id = ? ORDER BY return_date DESC`).all(productId) as any[];

  // rating distribution
  const ratingDistribution = [1,2,3,4,5].map(star => ({ star, count: reviewRows.filter(r => r.rating === star).length }));

  const negativeReviews = reviewRows.filter(r => r.rating <= 2).slice(0, 8).map(r => ({
    review_id: r.review_id,
    date: r.review_date,
    rating: r.rating,
    text: r.review_text,
    theme: r.complaint_theme || null,
  }));

  return {
    ...found,
    salesSeries,
    reviewRows: reviewRows.slice(0, 20),
    returnRows: returnRows.slice(0, 20),
    ratingDistribution,
    negativeReviews,
    settings,
  };
}
