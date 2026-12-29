export type Recommendation = 'IMPROVE' | 'REVIEW_FOR_DISCONTINUATION' | 'RESTOCK' | 'MONITOR' | 'MAINTAIN';
export type EvidenceStrength = 'Low' | 'Medium' | 'High';
export type Sentiment = 'positive' | 'neutral' | 'negative';

export interface ProductRow {
  product_id: string;
  product_name: string;
  category: string;
  unit_cost: number;
  selling_price: number;
  current_stock: number;
  reorder_level: number;
  lead_time_days: number | null;
  monthly_holding_cost_per_unit: number | null;
  created_at: string;
}

export interface SaleRow {
  id: number;
  date: string;
  order_id: string;
  product_id: string;
  quantity: number;
  unit_price: number | null;
  discount_amount: number;
}

export interface ReviewRow {
  review_id: string;
  product_id: string;
  review_date: string;
  rating: number;
  review_text: string;
  verified_purchase: number | null;
  sentiment: Sentiment | null;
  complaint_theme: string | null;
  ai_analyzed_at: string | null;
}

export interface ReturnRow {
  return_id: string;
  product_id: string;
  return_date: string;
  quantity: number;
  refund_amount: number;
  order_id: string | null;
  return_reason: string | null;
}

export interface AppSettings {
  target_stock_coverage_days: number;
  recent_period_days: number;
  comparison_period_days: number;
  default_lead_time_days: number;
  min_sales_for_analysis: number;
  restock_coverage_buffer_days: number;
  negative_review_threshold: number; // 0-1
  return_rate_threshold: number; // 0-1
  min_margin_for_restock: number; // 0-1
  discontinuation_min_days: number;
  discontinued_max_avg_daily_sales: number;
  assume_returns_unsellable: boolean;
}

export interface ProductMetrics {
  product_id: string;
  product_name: string;
  category: string;
  unit_cost: number;
  selling_price: number;
  current_stock: number;
  reorder_level: number;
  lead_time_days: number;
  monthly_holding_cost_per_unit: number | null;

  // sales
  totalUnitsSold: number;
  totalOrders: number;
  grossRevenue: number; // units * unit_price
  discountTotal: number;
  refundTotal: number;
  netRevenue: number; // grossRevenue - discounts - refunds
  cogs: number;
  grossProfit: number;
  grossMargin: number; // 0-1
  avgDailySales: number; // over recent period
  recentUnits: number;
  previousUnits: number;
  salesGrowthPct: number | null; // null when not enough data
  salesTrend: 'growing' | 'stable' | 'declining' | 'no_recent_sales' | 'insufficient_data';
  lastSaleDate: string | null;
  daysOfSalesHistory: number;

  // inventory
  stockCoverageDays: number | null; // null when no recent sales
  inventoryValue: number;
  suggestedReorderQty: number;
  isBelowReorder: boolean;

  // reviews
  reviewCount: number;
  avgRating: number | null;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  negativeShare: number; // 0-1
  positiveShare: number;
  topComplaintThemes: { theme: string; count: number }[];

  // returns
  totalReturnedUnits: number;
  returnRate: number; // returned units / units sold
  topReturnReasons: { reason: string; count: number }[];

  // cross-sell
  frequentlyBoughtWith: { product_id: string; product_name: string; coPurchaseCount: number }[];

  // data quality
  hasSalesData: boolean;
  hasReviewData: boolean;
  hasReturnData: boolean;
}

export interface RecommendationResult {
  product_id: string;
  primary: Recommendation;
  secondaryWarnings: string[];
  confidence: EvidenceStrength;
  confidenceReasons: string[];
  evidenceStrength: EvidenceStrength;
  evidenceStrengthReasons: string[];
  reasons: string[];
  suggestedActions: string[];
  summary: string;
}

export interface ProductDecision extends ProductMetrics {
  recommendation: RecommendationResult;
}

export interface DashboardData {
  kpis: {
    totalRevenue: number;
    grossProfit: number;
    grossMargin: number;
    productsAnalyzed: number;
    productsRequiringAttention: number;
    avgProductRating: number | null;
    overallReturnRate: number;
    totalOrders: number;
    totalUnitsSold: number;
  };
  decisionCounts: Record<Recommendation, number>;
  revenueTrend: { date: string; revenue: number; profit: number }[];
  salesByCategory: { category: string; revenue: number; profit: number }[];
  topProducts: { product_id: string; product_name: string; revenue: number; profit: number }[];
  attentionProducts: Array<{
    product_id: string;
    product_name: string;
    recommendation: Recommendation;
    summary: string;
    confidence: EvidenceStrength;
    netRevenue: number;
    grossMargin: number;
  }>;
  dataStatus: {
    hasProducts: boolean;
    hasSales: boolean;
    hasReviews: boolean;
    hasReturns: boolean;
    isDemo: boolean;
    latestSaleDate: string | null;
  };
}
