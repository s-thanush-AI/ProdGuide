import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Sparkles, AlertTriangle, ShieldCheck, RefreshCw, Info, Quote, Package, Star, RotateCcw, GitBranch, Loader2 } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, PieChart, Pie, Cell, BarChart, Bar, Legend } from 'recharts';
import { useApi } from '@/hooks/useApi';
import { apiPost } from '@/lib/api';
import type { ProductDetail } from '@/types';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Badge, Skeleton, EmptyState, Metric } from '@/components/ui/primitives';
import { DecisionBadge, EvidenceBadge, TrendBadge, CategoryIcon, ChartTooltip, StockCoverage, RatingDisplay } from '@/components/shared';
import { formatINR, formatNumber, formatPct, formatDate, DECISION_META, cn } from '@/lib/utils';

const SENTIMENT_COLORS: Record<string, string> = { positive: '#059669', neutral: '#94a3b8', negative: '#e11d48' };

interface Insight { explanation: string; whatToWatch: string; confidenceNote: string; generatedByGroq: boolean; model: string | null; cached: boolean }

export function ProductDetails() {
  const { id } = useParams<{ id: string }>();
  const { data, loading, error, reload } = useApi<ProductDetail>(id ? `/products/${encodeURIComponent(id)}` : null, [id]);
  const [insight, setInsight] = useState<Insight | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  async function generateInsight() {
    if (!id) return;
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiPost<Insight>('/ai/product-insights', { product_id: id });
      setInsight(res);
    } catch (e: any) {
      setAiError(e.message || 'AI explanation unavailable.');
    } finally { setAiLoading(false); }
  }

  if (loading) return <div className="space-y-4"><Skeleton className="h-28 w-full" /><div className="grid gap-4 lg:grid-cols-3"><Skeleton className="h-80 lg:col-span-2" /><Skeleton className="h-80" /></div></div>;
  if (error || !data) return <EmptyState title="Product not found" description={error || 'This product does not exist in the imported dataset.'} action={<Link to="/decisions"><Button variant="outline"><ArrowLeft className="h-4 w-4" /> Back to Decision Center</Button></Link>} />;

  const d = data;
  const meta = DECISION_META[d.recommendation.primary];
  const sentimentData = [
    { name: 'Positive', value: d.positiveCount, color: SENTIMENT_COLORS.positive },
    { name: 'Neutral', value: d.neutralCount, color: SENTIMENT_COLORS.neutral },
    { name: 'Negative', value: d.negativeCount, color: SENTIMENT_COLORS.negative },
  ].filter(s => s.value > 0);
  const chartData = d.salesSeries.slice(-60);

  return (
    <div className="space-y-5">
      <Link to="/decisions" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"><ArrowLeft className="h-3.5 w-3.5" /> Back to Decision Center</Link>

      {/* Header / recommendation */}
      <Card className={cn('border-l-4', d.recommendation.primary === 'IMPROVE' ? 'border-l-rose-500' : d.recommendation.primary === 'REVIEW_FOR_DISCONTINUATION' ? 'border-l-amber-500' : d.recommendation.primary === 'RESTOCK' ? 'border-l-sky-500' : d.recommendation.primary === 'MONITOR' ? 'border-l-violet-500' : 'border-l-emerald-500')}>
        <CardContent className="flex flex-wrap items-start gap-4 p-5">
          <CategoryIcon category={d.category} className="h-12 w-12" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-bold tracking-tight text-foreground">{d.product_name}</h1>
              <DecisionBadge decision={d.recommendation.primary} />
              <EvidenceBadge strength={d.recommendation.confidence} />
            </div>
            <div className="mt-1 text-xs text-muted-foreground">{d.category} · ID {d.product_id} · Selling price {formatINR(d.selling_price)} · Unit cost {formatINR(d.unit_cost)}</div>
            <p className="mt-2.5 text-sm text-foreground">{d.recommendation.summary}</p>
            {d.recommendation.secondaryWarnings.length > 0 && (
              <div className="mt-3 space-y-1.5">
                {d.recommendation.secondaryWarnings.map((w, i) => (
                  <div key={i} className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"><AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" /> {w}</div>
                ))}
              </div>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Calculated facts */}
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" /> Calculated evidence</CardTitle><CardDescription>Deterministic figures computed from your imported data — not AI estimates</CardDescription></div>
          <TrendBadge trend={d.salesTrend} growthPct={d.salesGrowthPct} />
        </CardHeader>
        <CardContent className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
          <Metric label="Net revenue" value={formatINR(d.netRevenue)} sub={`Gross ${formatINR(d.grossRevenue, true)} · Refunds ${formatINR(d.refundTotal, true)}`} />
          <Metric label="Gross profit" value={formatINR(d.grossProfit)} sub={`COGS ${formatINR(d.cogs, true)}`} />
          <Metric label="Gross margin" value={formatPct(d.grossMargin * 100, 1)} sub={`${formatNumber(d.totalUnitsSold)} units sold`} />
          <Metric label="Current stock" value={formatNumber(d.current_stock)} sub={`Reorder level ${d.reorder_level} · ${d.lead_time_days}d lead`} />
          <Metric label="Avg daily sales" value={d.avgDailySales.toFixed(2)} sub="Recent window from latest sale" />
          <Metric label="Stock coverage" value={<StockCoverage days={d.stockCoverageDays} />} sub={d.stockCoverageDays === null ? 'Insufficient recent sales' : `Suggested reorder: ${d.suggestedReorderQty}`} />
          <Metric label="Average rating" value={d.avgRating === null ? '—' : `${d.avgRating.toFixed(1)} / 5`} sub={`${d.reviewCount} reviews`} />
          <Metric label="Negative reviews" value={d.hasReviewData ? formatPct(d.negativeShare * 100, 1) : '—'} sub={`${d.negativeCount} of ${d.reviewCount} reviews`} />
          <Metric label="Return rate" value={d.hasReturnData ? formatPct(d.returnRate * 100, 1) : '—'} sub={`${d.totalReturnedUnits} units · Refunds ${formatINR(d.refundTotal, true)}`} />
          <Metric label="Inventory value" value={formatINR(d.inventoryValue)} sub={d.monthly_holding_cost_per_unit ? `Holding ${formatINR(d.monthly_holding_cost_per_unit)}/unit/mo` : 'No holding cost provided'} />
          <Metric label="Recent vs previous" value={d.salesGrowthPct === null ? '—' : `${d.salesGrowthPct > 0 ? '+' : ''}${d.salesGrowthPct.toFixed(1)}%`} sub={`${d.recentUnits} vs ${d.previousUnits} units`} />
          <Metric label="Sales history" value={`${d.daysOfSalesHistory} days`} sub={d.lastSaleDate ? `Last sale ${formatDate(d.lastSaleDate)}` : 'No sales'} />
        </CardContent>
      </Card>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {/* Sales trend */}
          <Card>
            <CardHeader><CardTitle>Sales trend & net revenue</CardTitle><CardDescription>Daily net revenue after discounts and refunds, up to the latest sale date</CardDescription></CardHeader>
            <CardContent className="h-64">
              {chartData.length ? (
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartData} margin={{ top: 5, right: 12, left: 0, bottom: 0 }}>
                    <defs><linearGradient id="revGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#0ea5e9" stopOpacity={0.25} /><stop offset="95%" stopColor="#0ea5e9" stopOpacity={0} /></linearGradient></defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={v => v.slice(5)} minTickGap={24} />
                    <YAxis tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={v => `₹${(v / 1000).toFixed(0)}k`} width={48} />
                    <Tooltip content={<ChartTooltip formatter={(v: any) => formatINR(v)} />} />
                    <Area type="monotone" dataKey="revenue" name="Net revenue" stroke="#0284c7" fill="url(#revGrad)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              ) : <EmptyState title="No sales series" description="No sales records exist for this product." />}
            </CardContent>
          </Card>

          {/* Review sentiment + returns */}
          <div className="grid gap-5 md:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Review sentiment</CardTitle><CardDescription>Based on star ratings: 1–2 negative, 3 neutral, 4–5 positive</CardDescription></CardHeader>
              <CardContent className="h-60">
                {sentimentData.length ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={sentimentData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={52} outerRadius={78} paddingAngle={3}>
                        {sentimentData.map(s => <Cell key={s.name} fill={s.color} />)}
                      </Pie>
                      <Tooltip content={<ChartTooltip />} />
                      <Legend wrapperStyle={{ fontSize: 11 }} />
                    </PieChart>
                  </ResponsiveContainer>
                ) : <EmptyState title="No reviews imported" description="Rating-based sentiment will appear once Reviews.csv is imported." />}
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Rating distribution</CardTitle><CardDescription>{d.reviewCount} total reviews</CardDescription></CardHeader>
              <CardContent className="h-60">
                {d.reviewCount > 0 ? (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={d.ratingDistribution} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="star" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={v => `${v}★`} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                      <Tooltip content={<ChartTooltip />} />
                      <Bar dataKey="count" name="Reviews" fill="#0f766e" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                ) : <EmptyState title="No ratings yet" description="Import customer reviews to see the rating breakdown." />}
              </CardContent>
            </Card>
          </div>

          {/* Complaints & excerpts */}
          <Card>
            <CardHeader><CardTitle>Main customer complaints & review excerpts</CardTitle><CardDescription>Complaint theme counts are produced by Groq tagging once per review; without Groq they are shown as unavailable</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              {d.topComplaintThemes.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {d.topComplaintThemes.map(t => <Badge key={t.theme} className="border-rose-200 bg-rose-50 text-rose-700">{t.theme}: {t.count} reviews</Badge>)}
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-dashed border-border bg-secondary/30 px-3 py-2.5 text-xs text-muted-foreground">
                  <Info className="h-4 w-4 shrink-0" /> Complaint theme counts unavailable — no Groq-generated review tags stored yet. Run "Analyse review themes" in Settings or Data Management with GROQ_API_KEY configured.
                </div>
              )}
              {d.topReturnReasons.length > 0 && (
                <div>
                  <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Top return reasons</div>
                  <div className="flex flex-wrap gap-2">{d.topReturnReasons.map(r => <Badge key={r.reason} className="border-amber-200 bg-amber-50 text-amber-800">{r.reason}: {r.count}</Badge>)}</div>
                </div>
              )}
              <div>
                <div className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"><Quote className="h-3.5 w-3.5" /> Actual negative review excerpts</div>
                {d.negativeReviews.length ? (
                  <div className="space-y-2">
                    {d.negativeReviews.slice(0, 5).map(r => (
                      <div key={r.review_id} className="rounded-lg border border-border bg-background/60 p-3 text-xs">
                        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                          <span className="flex items-center gap-1 text-rose-600"><Star className="h-3 w-3 fill-current" /> {r.rating}/5 {r.theme && <Badge className="border-rose-200 bg-rose-50 text-rose-700">{r.theme}</Badge>}</span>
                          <span>{formatDate(r.date)}</span>
                        </div>
                        <p className="mt-1.5 text-foreground">“{r.text}”</p>
                      </div>
                    ))}
                  </div>
                ) : <div className="text-xs text-muted-foreground">No negative review excerpts in the imported data.</div>}
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right column: AI explanation, reasons, actions, cross-sell, returns */}
        <div className="space-y-5">
          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-primary" /> AI explanation</CardTitle><CardDescription>Interpretation of the calculated evidence above</CardDescription></CardHeader>
            <CardContent className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <Badge className="border-sky-200 bg-sky-50 text-sky-700">Groq interpretation</Badge>
                <Button size="sm" variant="outline" onClick={generateInsight} disabled={aiLoading}>
                  {aiLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {insight ? 'Refresh' : 'Generate'}
                </Button>
              </div>
              {aiError ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">{aiError}</div>
              ) : insight ? (
                <div className="space-y-3 text-xs leading-relaxed">
                  <p className="text-foreground">{insight.explanation}</p>
                  <div><div className="font-semibold text-foreground">What to watch</div><p className="text-muted-foreground">{insight.whatToWatch}</p></div>
                  <div><div className="font-semibold text-foreground">Evidence note</div><p className="text-muted-foreground">{insight.confidenceNote}</p></div>
                  <div className="text-[10px] text-muted-foreground">Model: {insight.model || '—'}{insight.cached ? ' · cached' : ''}</div>
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-border p-4 text-xs text-muted-foreground">
                  Generate an AI explanation grounded in the calculated metrics. The dashboard and decision logic work fully without Groq.
                </div>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Why {meta.short}?</CardTitle><CardDescription>Transparent rule-based reasons</CardDescription></CardHeader>
            <CardContent className="space-y-2 text-xs">
              <ul className="list-disc space-y-1.5 pl-4 text-foreground">{d.recommendation.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
              <div className="border-t border-border pt-3">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Evidence strength: {d.recommendation.confidence}</div>
                <p className="mt-1 text-[11px] text-muted-foreground">Reflects data completeness and volume, not certainty.</p>
                <ul className="mt-1.5 list-disc space-y-1 pl-4 text-[11px] text-muted-foreground">{d.recommendation.confidenceReasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Suggested next steps</CardTitle></CardHeader>
            <CardContent>
              <ol className="list-decimal space-y-2 pl-4 text-xs text-foreground">{d.recommendation.suggestedActions.map((a, i) => <li key={i}>{a}</li>)}</ol>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle className="flex items-center gap-2"><GitBranch className="h-4 w-4 text-primary" /> Frequently bought together</CardTitle><CardDescription>Purchase association from shared order IDs, not causal</CardDescription></CardHeader>
            <CardContent className="space-y-2">
              {d.frequentlyBoughtWith.length ? d.frequentlyBoughtWith.map(p => (
                <Link key={p.product_id} to={`/products/${encodeURIComponent(p.product_id)}`} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs hover:bg-secondary/50">
                  <span className="flex items-center gap-2 font-medium text-foreground"><Package className="h-3.5 w-3.5 text-muted-foreground" /> {p.product_name}</span>
                  <Badge className="border-slate-200 bg-secondary text-slate-700">{p.coPurchaseCount} orders</Badge>
                </Link>
              )) : <div className="text-xs text-muted-foreground">Insufficient order data to identify purchase associations.</div>}
            </CardContent>
          </Card>

          {d.returnRows.length > 0 && (
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2"><RotateCcw className="h-4 w-4 text-primary" /> Return records</CardTitle><CardDescription>Recent returns for this product</CardDescription></CardHeader>
              <CardContent className="space-y-2">
                {d.returnRows.slice(0, 5).map(r => (
                  <div key={r.return_id} className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-xs">
                    <div><div className="font-medium text-foreground">{r.return_reason || 'Unspecified'}</div><div className="text-[10px] text-muted-foreground">{formatDate(r.return_date)} · {r.quantity} unit(s)</div></div>
                    <span className="font-semibold tabular-nums">{formatINR(r.refund_amount)}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
