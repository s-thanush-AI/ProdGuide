import { Link } from 'react-router-dom';
import { ArrowRight, DollarSign, TrendingUp, Package, AlertCircle, Star, RotateCcw, Sparkles, Database } from 'lucide-react';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, BarChart, Bar, Cell, Legend } from 'recharts';
import { useApi } from '@/hooks/useApi';
import type { DashboardData, Recommendation } from '@/types';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Skeleton, EmptyState } from '@/components/ui/primitives';
import { DecisionBadge, EvidenceBadge, DataStatusBanner, ChartTooltip } from '@/components/shared';
import { DECISION_META, formatINR, formatNumber, formatPct, cn } from '@/lib/utils';

const ORDER: Recommendation[] = ['IMPROVE', 'REVIEW_FOR_DISCONTINUATION', 'RESTOCK', 'MONITOR', 'MAINTAIN'];

export function Overview() {
  const { data, loading, error, reload } = useApi<DashboardData>('/dashboard');

  if (loading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"><Skeleton className="h-28" /><Skeleton className="h-28" /><Skeleton className="h-28" /></div><Skeleton className="h-80" /></div>;
  if (error || !data) return <EmptyState title="Could not load dashboard" description={error || 'Unknown error'} action={<Button onClick={reload}>Retry</Button>} />;

  if (!data.dataStatus.hasProducts || !data.dataStatus.hasSales) {
    return (
      <div className="space-y-5">
        <div><h1 className="text-2xl font-bold tracking-tight">Overview</h1><p className="mt-1 text-sm text-muted-foreground">From product data to smarter business decisions.</p></div>
        <DataStatusBanner {...data.dataStatus} />
        <Card><CardContent className="flex flex-col items-center py-14 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary"><Database className="h-6 w-6" /></div>
          <h2 className="mt-4 text-lg font-semibold">Start with your product data</h2>
          <p className="mt-1 max-w-md text-sm text-muted-foreground">Import Products.csv and Sales.csv, optionally add Reviews.csv and Returns.csv — or load a synthetic demo dataset to explore ProdGuide immediately.</p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Link to="/data"><Button>Import CSV / Load Demo</Button></Link>
          </div>
        </CardContent></Card>
      </div>
    );
  }

  const kpis = [
    { label: 'Total Revenue (Net)', value: formatINR(data.kpis.totalRevenue), sub: `${formatNumber(data.kpis.totalOrders)} orders · ${formatNumber(data.kpis.totalUnitsSold)} units`, icon: DollarSign },
    { label: 'Gross Profit', value: formatINR(data.kpis.grossProfit), sub: `${formatPct(data.kpis.grossMargin * 100, 1)} gross margin`, icon: TrendingUp },
    { label: 'Products Analysed', value: formatNumber(data.kpis.productsAnalyzed), sub: 'Eligible products with decisions', icon: Package },
    { label: 'Products Requiring Attention', value: formatNumber(data.kpis.productsRequiringAttention), sub: 'Improve, review, restock or monitor', icon: AlertCircle },
    { label: 'Average Product Rating', value: data.kpis.avgProductRating === null ? '—' : `${data.kpis.avgProductRating.toFixed(2)} / 5`, sub: data.dataStatus.hasReviews ? 'Mean of product average ratings' : 'Reviews not imported', icon: Star },
    { label: 'Overall Return Rate', value: data.dataStatus.hasReturns ? formatPct(data.kpis.overallReturnRate * 100, 2) : '—', sub: data.dataStatus.hasReturns ? 'Returned units ÷ units sold' : 'Returns not imported', icon: RotateCcw },
  ];

  const decisionData = ORDER.map(d => ({ name: DECISION_META[d].short, value: data.decisionCounts[d], color: DECISION_META[d].chart, key: d }));
  const catData = data.salesByCategory;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Overview</h1>
          <p className="mt-1 text-sm text-muted-foreground">Executive summary of product performance and decisions.</p>
        </div>
        <Link to="/decisions"><Button size="sm" className="gap-1.5">Open Decision Center <ArrowRight className="h-3.5 w-3.5" /></Button></Link>
      </div>
      <DataStatusBanner {...data.dataStatus} />

      {/* KPI cards */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {kpis.map(k => (
          <Card key={k.label} className="p-4">
            <div className="flex items-center justify-between text-muted-foreground">
              <span className="text-[10px] font-semibold uppercase tracking-wide">{k.label}</span>
              <k.icon className="h-4 w-4 text-primary/70" />
            </div>
            <div className="mt-2 text-xl font-bold tabular-nums text-foreground">{k.value}</div>
            <div className="mt-1 text-[11px] text-muted-foreground">{k.sub}</div>
          </Card>
        ))}
      </div>

      {/* Business Decisions at a Glance */}
      <Card>
        <CardHeader className="flex-row items-center justify-between">
          <div><CardTitle className="text-base">Business Decisions at a Glance</CardTitle><CardDescription>One primary recommendation per product, using documented priority rules</CardDescription></div>
          <Link to="/decisions" className="text-xs font-semibold text-primary hover:underline">View all decisions →</Link>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            {decisionData.map(d => (
              <Link key={d.key} to={`/decisions?decision=${d.key}`} className="rounded-xl border border-border p-4 transition-colors hover:bg-secondary/40">
                <div className="flex items-center gap-2"><span className={cn('h-2.5 w-2.5 rounded-full')} style={{ background: d.color }} /><span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">{d.name}</span></div>
                <div className="mt-2 text-3xl font-bold tabular-nums text-foreground">{d.value}</div>
                <div className="mt-1 text-[11px] text-muted-foreground">{DECISION_META[d.key as Recommendation].description}</div>
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Revenue and gross profit trend */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Revenue & gross profit trend</CardTitle><CardDescription>Daily net revenue and gross profit over the last 30 days of sales data</CardDescription></CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={data.revenueTrend} margin={{ top: 5, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="ovRev" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#0284c7" stopOpacity={0.22} /><stop offset="95%" stopColor="#0284c7" stopOpacity={0} /></linearGradient>
                  <linearGradient id="ovProf" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#0d9488" stopOpacity={0.2} /><stop offset="95%" stopColor="#0d9488" stopOpacity={0} /></linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={v => v.slice(5)} minTickGap={24} />
                <YAxis tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={v => `₹${(v / 1000).toFixed(0)}k`} width={52} />
                <Tooltip content={<ChartTooltip formatter={(v: any) => formatINR(v)} />} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Area type="monotone" dataKey="revenue" name="Net revenue" stroke="#0284c7" fill="url(#ovRev)" strokeWidth={2} />
                <Area type="monotone" dataKey="profit" name="Gross profit" stroke="#0d9488" fill="url(#ovProf)" strokeWidth={2} />
              </AreaChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Sales by category</CardTitle><CardDescription>Net revenue contribution</CardDescription></CardHeader>
          <CardContent className="h-72">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={catData} layout="vertical" margin={{ top: 5, right: 14, left: 6, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={v => `₹${(v / 1000).toFixed(0)}k`} />
                <YAxis type="category" dataKey="category" tick={{ fontSize: 10, fill: '#64748b' }} width={92} />
                <Tooltip content={<ChartTooltip formatter={(v: any) => formatINR(v)} />} />
                <Bar dataKey="revenue" name="Net revenue" fill="#0f766e" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Needs Your Attention + product performance */}
      <div className="grid gap-5 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader className="flex-row items-center justify-between">
            <div><CardTitle className="flex items-center gap-2"><Sparkles className="h-4 w-4 text-primary" /> Needs Your Attention</CardTitle><CardDescription>Highest-priority recommendations with brief evidence summaries</CardDescription></div>
            <Link to="/decisions" className="text-xs font-semibold text-primary hover:underline">Decision Center →</Link>
          </CardHeader>
          <CardContent className="space-y-2.5">
            {data.attentionProducts.length ? data.attentionProducts.map(p => (
              <Link key={p.product_id} to={`/products/${encodeURIComponent(p.product_id)}`} className="flex items-start gap-3 rounded-lg border border-border p-3 transition-colors hover:bg-secondary/40">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2"><span className="text-sm font-semibold text-foreground">{p.product_name}</span><DecisionBadge decision={p.recommendation} compact /><EvidenceBadge strength={p.confidence} /></div>
                  <p className="mt-1 text-xs text-muted-foreground">{p.summary}</p>
                </div>
                <div className="text-right text-xs"><div className="font-semibold tabular-nums">{formatINR(p.netRevenue, true)}</div><div className="text-[10px] text-muted-foreground">{formatPct(p.grossMargin * 100, 1)} margin</div></div>
              </Link>
            )) : <EmptyState title="No products need attention" description="All products are currently classified as MAINTAIN." />}
          </CardContent>
        </Card>
        <Card>
          <CardHeader><CardTitle>Product performance</CardTitle><CardDescription>Top products by net revenue</CardDescription></CardHeader>
          <CardContent className="h-80">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.topProducts} layout="vertical" margin={{ top: 5, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#e2e8f0" />
                <XAxis type="number" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={v => `₹${(v / 1000).toFixed(0)}k`} />
                <YAxis type="category" dataKey="product_name" tick={{ fontSize: 10, fill: '#64748b' }} width={110} tickFormatter={v => v.length > 17 ? v.slice(0, 16) + '…' : v} />
                <Tooltip content={<ChartTooltip formatter={(v: any) => formatINR(v)} />} />
                <Bar dataKey="revenue" name="Net revenue" radius={[0, 4, 4, 0]}>
                  {data.topProducts.map((p, i) => <Cell key={i} fill={i === 0 ? '#0284c7' : '#38bdf8'} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
