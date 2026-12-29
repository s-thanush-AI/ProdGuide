import type { AppSettings, ProductMetrics, RecommendationResult, Recommendation, EvidenceStrength } from '../types/index.js';

function evidenceStrength(m: ProductMetrics, s: AppSettings): { level: EvidenceStrength; reasons: string[] } {
  const reasons: string[] = [];
  let score = 0;

  // sales history
  if (m.daysOfSalesHistory >= 60 && m.totalUnitsSold >= 30) { score += 2; reasons.push(`Sales history: ${m.daysOfSalesHistory} days, ${m.totalUnitsSold} units sold (strong).`); }
  else if (m.daysOfSalesHistory >= 21 && m.totalUnitsSold >= s.min_sales_for_analysis) { score += 1; reasons.push(`Sales history: ${m.daysOfSalesHistory} days, ${m.totalUnitsSold} units sold (moderate).`); }
  else { reasons.push(`Sales history: ${m.daysOfSalesHistory} days, ${m.totalUnitsSold} units sold (limited).`); }

  // reviews
  if (m.reviewCount >= 20) { score += 2; reasons.push(`Reviews: ${m.reviewCount} reviews (strong).`); }
  else if (m.reviewCount >= 5) { score += 1; reasons.push(`Reviews: ${m.reviewCount} reviews (moderate).`); }
  else { reasons.push(`Reviews: ${m.reviewCount} reviews (limited).`); }

  // returns
  if (m.hasReturnData && m.totalReturnedUnits >= 5) { score += 1; reasons.push(`Returns: ${m.totalReturnedUnits} returned units recorded.`); }
  else if (m.hasReturnData) { score += 0.5; reasons.push(`Returns: ${m.totalReturnedUnits} returned units (limited).`); }
  else { reasons.push('Returns: no return data imported.'); }

  // recency
  if (m.recentUnits > 0) { score += 1; reasons.push(`Recent activity: ${m.recentUnits} units sold in the recent period.`); }
  else { reasons.push('Recent activity: no recent sales in the selected period.'); }

  let level: EvidenceStrength = 'Low';
  if (score >= 4.5) level = 'High';
  else if (score >= 2.5) level = 'Medium';
  return { level, reasons };
}

export function buildRecommendation(m: ProductMetrics, s: AppSettings): RecommendationResult {
  const ev = evidenceStrength(m, s);
  const reasons: string[] = [];
  const secondaryWarnings: string[] = [];
  const suggestedActions: string[] = [];

  const hasSufficientSales = m.daysOfSalesHistory >= 21 && m.totalUnitsSold >= s.min_sales_for_analysis;
  const hasRecentSales = m.avgDailySales > 0;
  const marginOk = m.grossMargin >= s.min_margin_for_restock;
  const marginWeak = m.grossMargin < s.min_margin_for_restock;
  const negativeHigh = m.reviewCount >= 3 && m.negativeShare >= s.negative_review_threshold;
  const returnsHigh = m.totalUnitsSold >= 5 && m.returnRate >= s.return_rate_threshold;
  const ratingPoor = m.avgRating !== null && m.avgRating <= 3.3 && m.reviewCount >= 3;
  const declining = m.salesTrend === 'declining';
  const stockCoverageLow = hasRecentSales && m.stockCoverageDays !== null && m.stockCoverageDays <= (s.target_stock_coverage_days / 2);
  const needsRestock = hasRecentSales && (
    m.isBelowReorder ||
    (m.stockCoverageDays !== null && m.stockCoverageDays <= (m.lead_time_days + s.restock_coverage_buffer_days))
  );
  const lowSales = hasSufficientSales && (
      m.avgDailySales <= Math.max(s.discontinued_max_avg_daily_sales, 1.0) ||
      (declining && m.avgDailySales <= 1.5)
    ) && m.daysOfSalesHistory >= s.discontinuation_min_days;
  const weakProfit = m.grossProfit < 0 || marginWeak;
  const excessiveInventory = hasRecentSales && m.stockCoverageDays !== null &&
    m.stockCoverageDays >= Math.max(180, s.target_stock_coverage_days * 3);
  const monthsOfHistory = Math.max(1, m.daysOfSalesHistory / 30);
  const avgMonthlyGrossProfit = m.grossProfit / monthsOfHistory;
  const monthlyHoldingCost = (m.monthly_holding_cost_per_unit ?? 0) * m.current_stock;
  const highHoldingCost = monthlyHoldingCost > 0 &&
    (avgMonthlyGrossProfit <= 0 || monthlyHoldingCost >= avgMonthlyGrossProfit * 0.4);
  const crossSellWarning = m.frequentlyBoughtWith.some(p => p.coPurchaseCount >= 3);
  const insufficientOverall = !m.hasSalesData || (m.totalUnitsSold < s.min_sales_for_analysis && m.reviewCount < 3);
  const coverageBelowLeadTime = hasRecentSales && m.stockCoverageDays !== null && m.stockCoverageDays < m.lead_time_days;

  // Primary decision by priority: IMPROVE > REVIEW_FOR_DISCONTINUATION > RESTOCK > MONITOR > MAINTAIN
  let primary: Recommendation = 'MAINTAIN';

  // Rule: IMPROVE
  const improveSignals: string[] = [];
  if (negativeHigh) improveSignals.push(`Negative reviews are elevated (${m.negativeCount} of ${m.reviewCount} reviews are negative, ${Math.round(m.negativeShare * 100)}%).`);
  if (m.avgRating !== null && ratingPoor) improveSignals.push(`Average rating is low (${m.avgRating.toFixed(1)} / 5 across ${m.reviewCount} reviews).`);
  if (returnsHigh) improveSignals.push(`Return rate is ${Math.round(m.returnRate * 100)}% (${m.totalReturnedUnits} returned units across ${m.totalUnitsSold} units sold).`);
  if (m.topComplaintThemes.length > 0) improveSignals.push(`Most frequent stored complaint theme: ${m.topComplaintThemes[0].theme} (${m.topComplaintThemes[0].count} review${m.topComplaintThemes[0].count === 1 ? '' : 's'}).`);

  const improve = (negativeHigh || returnsHigh || ratingPoor) && (m.hasReviewData || m.hasReturnData);

  // Rule: REVIEW_FOR_DISCONTINUATION (careful)
  const discontinueSignals: string[] = [];
  if (lowSales) discontinueSignals.push(`Sales are consistently weak (${m.avgDailySales.toFixed(2)} units/day over recent period, ${m.daysOfSalesHistory} days history).`);
  if (weakProfit) discontinueSignals.push(`Profitability is weak (gross margin ${(m.grossMargin * 100).toFixed(1)}%, gross profit ₹${m.grossProfit.toFixed(0)}).`);
  if (highHoldingCost) discontinueSignals.push(`Inventory holding cost is high relative to profit.`);
  if (declining) discontinueSignals.push(`Sales trend is declining (${m.salesGrowthPct !== null ? m.salesGrowthPct.toFixed(1) + '% vs previous period' : 'recent drop'}).`);
  if (returnsHigh) discontinueSignals.push(`Returns are elevated (${Math.round(m.returnRate * 100)}%).`);
  if (m.reviewCount >= 3 && m.avgRating !== null && m.avgRating < 3) discontinueSignals.push(`Customer rating is poor (${m.avgRating.toFixed(1)}/5).`);
  if (excessiveInventory) discontinueSignals.push(`Stock coverage is excessive (${m.stockCoverageDays?.toFixed(1)} days) relative to recent demand.`);

  const financialViabilityPoor = weakProfit || (marginWeak && excessiveInventory);
  const discontinueCandidate = hasSufficientSales && (
    (lowSales && financialViabilityPoor) ||
    (excessiveInventory && lowSales && (declining || weakProfit || highHoldingCost))
  );
  // never recommend discontinuation on declining sales alone - enforced by requiring lowSales + weak/profit/cost/quality signal

  // Rule: RESTOCK
  const restockSignals: string[] = [];
  if (needsRestock) restockSignals.push(`Stock coverage is low (${m.stockCoverageDays === null ? 'no recent sales' : m.stockCoverageDays.toFixed(1) + ' days'} remaining, reorder level ${m.reorder_level}, lead time ${m.lead_time_days} days).`);
  if (hasRecentSales) restockSignals.push(`Recent demand: ${m.avgDailySales.toFixed(2)} units/day (${m.recentUnits} units in last ${s.recent_period_days} days).`);
  if (marginOk) restockSignals.push(`Gross margin is positive (${(m.grossMargin * 100).toFixed(1)}%).`);
  if (m.salesTrend === 'growing') restockSignals.push(`Sales are growing${m.salesGrowthPct !== null ? ` (${m.salesGrowthPct.toFixed(1)}% vs previous period)` : ''}.`);

  const restock = needsRestock && hasRecentSales && marginOk && !weakProfit;

  // Rule: MONITOR
  const monitorSignals: string[] = [];
  if (declining) monitorSignals.push(`Sales are declining${m.salesGrowthPct !== null ? ` (${m.salesGrowthPct.toFixed(1)}% vs previous period)` : ''}.`);
  if (m.salesTrend === 'no_recent_sales' && m.hasSalesData) monitorSignals.push('No recent sales in the selected recent period; historical sales exist.');
  if (insufficientOverall) monitorSignals.push('There is not enough data to make a confident recommendation.');
  if (!m.hasReviewData) monitorSignals.push('Review data not imported; customer sentiment is unknown.');
  if (!m.hasReturnData) monitorSignals.push('Return data not imported; return risk is unknown.');
  if (m.salesTrend === 'stable' && !needsRestock && !improve && !discontinueCandidate) monitorSignals.push('Performance is mixed/flat; watch for a clearer trend.');

  const monitor = insufficientOverall || (declining && !discontinueCandidate && !improve) || (m.salesTrend === 'no_recent_sales' && m.hasSalesData && !improve) || (!m.hasReviewData && !m.hasReturnData && hasSufficientSales && !needsRestock && !improve);

  // Apply priority based on evidence, not a fixed hardcoded product.
  if (discontinueCandidate) {
    primary = 'REVIEW_FOR_DISCONTINUATION';
    reasons.push(...discontinueSignals);
    if (crossSellWarning) {
      secondaryWarnings.push(`Cross-sell warning: this product is frequently bought with ${m.frequentlyBoughtWith.filter(p => p.coPurchaseCount >= 3).slice(0, 2).map(p => p.product_name).join(', ')}. Review bundle impact before discontinuing.`);
    }
    suggestedActions.push('Review profitability, holding cost, and customer feedback before making a discontinuation decision.');
    suggestedActions.push('Confirm there is no strategic/bundle role for this product.');
    suggestedActions.push('If discontinuing, plan a sell-down or supplier stop rather than an abrupt removal.');
  } else if (improve) {
    primary = 'IMPROVE';
    reasons.push(...improveSignals);
    suggestedActions.push('Review the top customer complaint themes and recent negative reviews.');
    if (returnsHigh) suggestedActions.push('Inspect return reasons and check product quality, packaging, or listing accuracy.');
    suggestedActions.push('Fix the root cause before increasing promotion or restock volume.');
    if (needsRestock && marginOk) secondaryWarnings.push('Low stock detected, but resolve quality issues before restocking aggressively.');
  } else if (restock) {
    primary = 'RESTOCK';
    reasons.push(...restockSignals);
    suggestedActions.push(`Consider reordering about ${m.suggestedReorderQty} units (target coverage ${s.target_stock_coverage_days} days + ${m.lead_time_days} days lead time).`);
    suggestedActions.push('Confirm supplier lead time and current demand before placing the order.');
    if (m.salesTrend === 'declining') secondaryWarnings.push(`Demand is declining (${m.salesGrowthPct?.toFixed(1)}% vs the previous period); restock cautiously.`);
  } else if (monitor) {
    primary = 'MONITOR';
    reasons.push(...monitorSignals);
    if (monitorSignals.length === 0) reasons.push('Signals are mixed; keep watching before taking action.');
    suggestedActions.push('Monitor sales trend, stock coverage, and customer feedback over the next period.');
    if (!m.hasReviewData) suggestedActions.push('Import reviews to understand customer satisfaction.');
    if (!m.hasReturnData) suggestedActions.push('Import returns to understand post-purchase issues.');
  } else {
    primary = 'MAINTAIN';
    reasons.push('Sales, profitability, and customer signals do not indicate an urgent action.');
    if (hasRecentSales) reasons.push(`Recent demand is ${m.avgDailySales.toFixed(2)} units/day with ${m.stockCoverageDays?.toFixed(1) ?? 'N/A'} days of cover.`);
    if (m.avgRating !== null) reasons.push(`Average rating is ${m.avgRating.toFixed(1)} / 5 across ${m.reviewCount} reviews.`);
    if (marginOk) reasons.push(`Gross margin is healthy (${(m.grossMargin * 100).toFixed(1)}%).`);
    suggestedActions.push('No immediate action needed. Keep monitoring performance on the next review cycle.');
  }

  // Add cross-sell warning also for non-discontinue cases where relevant
  if (primary !== 'REVIEW_FOR_DISCONTINUATION' && crossSellWarning && (primary === 'MONITOR' || primary === 'IMPROVE')) {
    // not a warning to block, just context for improve/monitor isn't necessary; skip
  }

  // If data insufficient but we picked something else, force MONITOR per addendum
  // (IMPROVE can still stand when real review/return complaints exist even with low sales volume)
  if (insufficientOverall && primary !== 'IMPROVE') {
    primary = 'MONITOR';
    if (!reasons.some(r => r.toLowerCase().includes('not enough data'))) {
      reasons.unshift('There is not enough data to make a confident recommendation.');
    }
    if (!suggestedActions.some(a => a.toLowerCase().includes('monitor') || a.toLowerCase().includes('collect more'))) {
      suggestedActions.unshift('Collect more sales/review/return data before taking major action.');
    }
  }

  // Secondary warnings that apply regardless
  if (primary === 'RESTOCK' && (negativeHigh || returnsHigh)) {
    if (!secondaryWarnings.some(w => w.includes('quality'))) secondaryWarnings.push('Quality/return signals exist. Confirm there is no active product issue before a large reorder.');
  }
  if (primary === 'REVIEW_FOR_DISCONTINUATION' && crossSellWarning && !secondaryWarnings.some(w => w.includes('Cross-sell'))) {
    secondaryWarnings.push(`Cross-sell warning: frequently bought with ${m.frequentlyBoughtWith.filter(p=>p.coPurchaseCount>=3).slice(0,2).map(p=>p.product_name).join(', ')}.`);
  }
  if (primary !== 'RESTOCK' && needsRestock && marginOk && primary !== 'REVIEW_FOR_DISCONTINUATION') {
    // for MONITOR/MAINTAIN, mention low stock as secondary
    if (!secondaryWarnings.some(w => w.toLowerCase().includes('stock'))) secondaryWarnings.push('Stock is getting low relative to recent demand.');
  }
  if (coverageBelowLeadTime && primary === 'RESTOCK') {
    secondaryWarnings.push(`Stock coverage (${m.stockCoverageDays?.toFixed(1)} days) is below supplier lead time (${m.lead_time_days} days).`);
  }

  const summary = buildSummary(primary, m);

  return {
    product_id: m.product_id,
    primary,
    secondaryWarnings,
    confidence: ev.level,
    confidenceReasons: ev.reasons,
    evidenceStrength: ev.level,
    evidenceStrengthReasons: ev.reasons,
    reasons: reasons.slice(0, 6),
    suggestedActions: suggestedActions.slice(0, 5),
    summary,
  };
}

function buildSummary(primary: Recommendation, m: ProductMetrics): string {
  switch (primary) {
    case 'RESTOCK':
      return `${m.recentUnits} units sold recently (${m.avgDailySales.toFixed(2)} units/day), with ${m.stockCoverageDays?.toFixed(1) ?? 'unknown'} days of stock and a ${m.lead_time_days}-day supplier lead time. Reorder ${m.suggestedReorderQty} units for target coverage.`;
    case 'IMPROVE': {
      const parts: string[] = [];
      if (m.reviewCount > 0) parts.push(`${m.negativeCount} of ${m.reviewCount} reviews are negative (${Math.round(m.negativeShare * 100)}%)`);
      if (m.topComplaintThemes.length > 0) parts.push(`the leading stored complaint is ${m.topComplaintThemes[0].theme} (${m.topComplaintThemes[0].count} reviews)`);
      if (m.hasReturnData) parts.push(`the return rate is ${Math.round(m.returnRate * 100)}%`);
      return `Improve is recommended because ${parts.join(', ') || 'customer or return signals need investigation'}.`;
    }
    case 'MONITOR':
      return m.hasSalesData
        ? `Monitor ${m.product_name}: ${m.recentUnits} units sold recently, ${m.avgDailySales.toFixed(2)} units/day, and ${m.stockCoverageDays?.toFixed(1) ?? 'no'} days of stock. The evidence is mixed or incomplete.`
        : `Monitor ${m.product_name}: not enough sales evidence is available for a strong action.`;
    case 'REVIEW_FOR_DISCONTINUATION':
      return `Review ${m.product_name} for discontinuation: ${m.avgDailySales.toFixed(2)} units/day, ${(m.grossMargin * 100).toFixed(1)}% gross margin, ${m.current_stock} units in stock, and ${m.stockCoverageDays?.toFixed(1) ?? 'no'} days of coverage. Confirm cross-sell and strategic impact first.`;
    case 'MAINTAIN':
      return `${m.product_name} is stable with ${m.avgDailySales.toFixed(2)} units/day and ${(m.grossMargin * 100).toFixed(1)}% gross margin; no urgent action is indicated.`;
  }
}
