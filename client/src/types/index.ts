export type Recommendation = 'IMPROVE' | 'REVIEW_FOR_DISCONTINUATION' | 'RESTOCK' | 'MONITOR' | 'MAINTAIN';
export type EvidenceStrength = 'Low' | 'Medium' | 'High';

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
  totalUnitsSold: number;
  totalOrders: number;
  grossRevenue: number;
  discountTotal: number;
  refundTotal: number;
  netRevenue: number;
  cogs: number;
  grossProfit: number;
  grossMargin: number;
  avgDailySales: number;
  recentUnits: number;
  previousUnits: number;
  salesGrowthPct: number | null;
  salesTrend: 'growing' | 'stable' | 'declining' | 'no_recent_sales' | 'insufficient_data';
  lastSaleDate: string | null;
  daysOfSalesHistory: number;
  stockCoverageDays: number | null;
  inventoryValue: number;
  suggestedReorderQty: number;
  isBelowReorder: boolean;
  reviewCount: number;
  avgRating: number | null;
  positiveCount: number;
  neutralCount: number;
  negativeCount: number;
  negativeShare: number;
  positiveShare: number;
  topComplaintThemes: { theme: string; count: number }[];
  totalReturnedUnits: number;
  returnRate: number;
  topReturnReasons: { reason: string; count: number }[];
  frequentlyBoughtWith: { product_id: string; product_name: string; coPurchaseCount: number }[];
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
  reasons: string[];
  suggestedActions: string[];
  summary: string;
}

export interface ProductDecision extends ProductMetrics {
  recommendation: RecommendationResult;
}

export interface ProductDetail extends ProductDecision {
  salesSeries: { date: string; units: number; revenue: number }[];
  reviewRows: any[];
  returnRows: any[];
  ratingDistribution: { star: number; count: number }[];
  negativeReviews: { review_id: string; date: string; rating: number; text: string; theme: string | null }[];
  settings: AppSettings;
}

export interface AppSettings {
  target_stock_coverage_days: number;
  recent_period_days: number;
  comparison_period_days: number;
  default_lead_time_days: number;
  min_sales_for_analysis: number;
  restock_coverage_buffer_days: number;
  negative_review_threshold: number;
  return_rate_threshold: number;
  min_margin_for_restock: number;
  discontinuation_min_days: number;
  discontinued_max_avg_daily_sales: number;
  assume_returns_unsellable: boolean;
}

export interface DataStatus {
  hasProducts: boolean;
  hasSales: boolean;
  hasReviews: boolean;
  hasReturns: boolean;
  isDemo: boolean;
  latestSaleDate: string | null;
  counts?: { products: number; sales: number; reviews: number; returns: number };
}

export interface DashboardData {
  kpis: {
    totalRevenue: number; grossProfit: number; grossMargin: number;
    productsAnalyzed: number; productsRequiringAttention: number;
    avgProductRating: number | null; overallReturnRate: number;
    totalOrders: number; totalUnitsSold: number;
  };
  decisionCounts: Record<Recommendation, number>;
  revenueTrend: { date: string; revenue: number; profit: number }[];
  salesByCategory: { category: string; revenue: number; profit: number }[];
  topProducts: { product_id: string; product_name: string; revenue: number; profit: number }[];
  attentionProducts: Array<{
    product_id: string; product_name: string; recommendation: Recommendation;
    summary: string; confidence: EvidenceStrength; netRevenue: number; grossMargin: number;
  }>;
  dataStatus: DataStatus;
}
