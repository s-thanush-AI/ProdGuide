import { ArrowUpDown, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ResponsiveContainer, AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, BarChart, Bar, Cell, Legend } from 'recharts';
import { useApi } from '@/hooks/useApi';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Input, Select, Skeleton, EmptyState, Metric } from '@/components/ui/primitives';
import { TrendBadge, ChartTooltip } from '@/components/shared';
import { formatINR, formatNumber, formatPct, cn } from '@/lib/utils';

interface SalesAnalytics {
  kpis: { totalRevenue: number; grossProfit: number; grossMargin: number; totalOrders: number; totalUnitsSold: number; totalDiscounts: number; totalRefunds: number };
  revenueTrend: { date: string; revenue: number; profit: number }[];
  salesByCategory: { category: string; revenue: number; profit: number }[];
  products: any[];
  latestSaleDate: string | null;
}

export function SalesProfitability() {
  const { data, loading, error, reload } = useApi<SalesAnalytics>('/sales/analytics');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState('revenue');

  const products = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = (data?.products || []).filter(p => !q || p.product_name.toLowerCase().includes(q) || p.category.toLowerCase().includes(q));
    return [...list].sort((a, b) => sort === 'margin' ? b.grossMargin - a.grossMargin : sort === 'profit' ? b.grossProfit - a.grossProfit : b.netRevenue - a.netRevenue);
  }, [data?.products, search, sort]);

  if (loading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-80" /></div>;
  if (error || !data) return <EmptyState title="Could not load sales analytics" description={error || ''} action={<Button onClick={reload}>Retry</Button>} />;
  if (data.products.length === 0) return <EmptyState title="No sales data" description="Import Sales.csv (with Products.csv) or load the demo dataset." action={<Link to="/data"><Button>Data Management</Button></Link>} />;

  const cats = data.salesByCategory;

  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-bold tracking-tight">Sales & Profitability</h1><p className="mt-1 text-sm text-muted-foreground">Revenue, discounts, refunds, and product-level gross margins.</p></div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 xl:grid-cols-7">
        <Metric label="Net revenue" value={formatINR(data.kpis.totalRevenue)} sub="Sales − discounts − refunds" />
        <Metric label="Gross profit" value={formatINR(data.kpis.grossProfit)} sub="Net revenue − COGS" />
        <Metric label="Gross margin" value={formatPct(data.kpis.grossMargin * 100, 1)} />
        <Metric label="Total orders" value={formatNumber(data.kpis.totalOrders)} />
        <Metric label="Units sold" value={formatNumber(data.kpis.totalUnitsSold)} />
        <Metric label="Discounts" value={formatINR(data.kpis.totalDiscounts)} />
        <Metric label="Refunds" value={formatINR(data.kpis.totalRefunds)} />
      </div>

      <Card>
        <CardHeader><CardTitle>Revenue & gross profit trends</CardTitle><CardDescription>Daily figures for the last 30 days of sales data</CardDescription></CardHeader>
        <CardContent className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={data.revenueTrend} margin={{ top: 5, right: 12, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="spRev" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#0284c7" stopOpacity={0.22} /><stop offset="95%" stopColor="#0284c7" stopOpacity={0} /></linearGradient>
                <linearGradient id="spProf" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#0d9488" stopOpacity={0.2} /><stop offset="95%" stopColor="#0d9488" stopOpacity={0} /></linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={v => v.slice(5)} minTickGap={24} />
              <YAxis tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={v => `₹${(v / 1000).toFixed(0)}k`} width={52} />
              <Tooltip content={<ChartTooltip formatter={(v: any) => formatINR(v)} />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Area type="monotone" dataKey="revenue" name="Net revenue" stroke="#0284c7" fill="url(#spRev)" strokeWidth={2} />
              <Area type="monotone" dataKey="profit" name="Gross profit" stroke="#0d9488" fill="url(#spProf)" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle>Category comparison</CardTitle><CardDescription>Net revenue and gross profit by category</CardDescription></CardHeader>
        <CardContent className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={cats} margin={{ top: 5, right: 12, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
              <XAxis dataKey="category" tick={{ fontSize: 10, fill: '#64748b' }} />
              <YAxis tick={{ fontSize: 10, fill: '#64748b' }} tickFormatter={v => `₹${(v / 1000).toFixed(0)}k`} width={52} />
              <Tooltip content={<ChartTooltip formatter={(v: any) => formatINR(v)} />} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="revenue" name="Net revenue" fill="#0284c7" radius={[4, 4, 0, 0]} />
              <Bar dataKey="profit" name="Gross profit" fill="#0d9488" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex-row flex-wrap items-center justify-between gap-2">
          <div><CardTitle>Product-level margin & period-over-period change</CardTitle><CardDescription>Recent window vs previous comparison window, measured from latest sale date</CardDescription></div>
          <div className="flex items-center gap-2">
            <div className="relative"><Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" /><Input className="pl-8 h-8 w-48" placeholder="Search product…" value={search} onChange={e => setSearch(e.target.value)} /></div>
            <div className="flex items-center gap-1"><ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" /><Select className="h-8" value={sort} onChange={e => setSort(e.target.value)}>
              <option value="revenue">By net revenue</option><option value="profit">By gross profit</option><option value="margin">By gross margin</option>
            </Select></div>
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[900px] text-left text-xs">
            <thead className="border-y border-border bg-secondary/40 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
              <tr><th className="px-4 py-2.5">Product</th><th className="px-3 py-2.5 text-right">Net revenue</th><th className="px-3 py-2.5 text-right">Discounts</th><th className="px-3 py-2.5 text-right">Refunds</th><th className="px-3 py-2.5 text-right">COGS</th><th className="px-3 py-2.5 text-right">Gross profit</th><th className="px-3 py-2.5 text-right">Margin</th><th className="px-3 py-2.5">Trend</th></tr>
            </thead>
            <tbody className="divide-y divide-border">
              {products.map(p => (
                <tr key={p.product_id} className="hover:bg-secondary/40">
                  <td className="px-4 py-2.5"><Link to={`/products/${encodeURIComponent(p.product_id)}`} className="font-semibold hover:text-primary">{p.product_name}</Link><div className="text-[10px] text-muted-foreground">{p.category}</div></td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{formatINR(p.netRevenue)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatINR(p.discountTotal)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatINR(p.refundTotal)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatINR(p.cogs)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{formatINR(p.grossProfit)}</td>
                  <td className={cn('px-3 py-2.5 text-right font-semibold tabular-nums', p.grossMargin < 0 ? 'text-rose-600' : p.grossMargin < 0.15 ? 'text-amber-700' : 'text-emerald-700')}>{formatPct(p.grossMargin * 100, 1)}</td>
                  <td className="px-3 py-2.5"><TrendBadge trend={p.salesTrend} growthPct={p.salesGrowthPct} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>
    </div>
  );
}
