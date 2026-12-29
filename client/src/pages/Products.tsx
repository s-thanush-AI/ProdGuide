import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search, Package, ArrowUpDown, ChevronLeft, ChevronRight } from 'lucide-react';
import { useApi } from '@/hooks/useApi';
import type { ProductDecision, DataStatus } from '@/types';
import { Card, Button, Input, Select, Skeleton, EmptyState } from '@/components/ui/primitives';
import { DecisionBadge, CategoryIcon, DataStatusBanner, StockCoverage, TrendBadge } from '@/components/shared';
import { formatINR, formatNumber, formatPct, cn } from '@/lib/utils';

const PAGE_SIZE = 12;

export function Products() {
  const { data, loading, error, reload } = useApi<{ products: ProductDecision[]; dataStatus: DataStatus }>('/products');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [sortBy, setSortBy] = useState('name');
  const [page, setPage] = useState(1);
  const navigate = useNavigate();

  const products = data?.products || [];
  const categories = useMemo(() => Array.from(new Set(products.map(p => p.category))).sort(), [products]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = products.filter(p =>
      (!q || p.product_name.toLowerCase().includes(q) || p.product_id.toLowerCase().includes(q) || p.category.toLowerCase().includes(q)) &&
      (category === 'all' || p.category === category));
    return [...list].sort((a, b) => {
      if (sortBy === 'revenue') return b.netRevenue - a.netRevenue;
      if (sortBy === 'margin') return b.grossMargin - a.grossMargin;
      if (sortBy === 'stock') return a.current_stock - b.current_stock;
      if (sortBy === 'price') return b.selling_price - a.selling_price;
      return a.product_name.localeCompare(b.product_name);
    });
  }, [products, search, category, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  if (loading) return <div className="space-y-4"><Skeleton className="h-10 w-56" /><Skeleton className="h-80" /></div>;
  if (error) return <EmptyState title="Could not load products" description={error} action={<Button onClick={reload}>Retry</Button>} />;

  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-bold tracking-tight">Products</h1><p className="mt-1 text-sm text-muted-foreground">All imported products with pricing, inventory, and profitability.</p></div>
      {data && <DataStatusBanner {...data.dataStatus} />}
      <Card className="p-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search products…" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
          </div>
          <Select value={category} onChange={e => { setCategory(e.target.value); setPage(1); }} aria-label="Category">
            <option value="all">All categories</option>
            {categories.map(c => <option key={c} value={c}>{c}</option>)}
          </Select>
          <div className="flex items-center gap-1.5"><ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
            <Select value={sortBy} onChange={e => setSortBy(e.target.value)} aria-label="Sort">
              <option value="name">Name (A → Z)</option>
              <option value="revenue">Net revenue (high → low)</option>
              <option value="margin">Gross margin (high → low)</option>
              <option value="stock">Current stock (low → high)</option>
              <option value="price">Selling price (high → low)</option>
            </Select>
          </div>
          <span className="text-xs text-muted-foreground">{filtered.length} products</span>
        </div>
      </Card>

      {paged.length === 0 ? (
        <EmptyState icon={<Package className="h-5 w-5" />} title="No products found" description={products.length === 0 ? 'Import Products.csv or load the demo dataset first.' : 'Try adjusting your filters.'} action={products.length === 0 ? <Link to="/data"><Button>Data Management</Button></Link> : undefined} />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] text-left text-xs">
              <thead className="border-b border-border bg-secondary/40 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-3 py-3 text-right">Unit cost</th>
                  <th className="px-3 py-3 text-right">Selling price</th>
                  <th className="px-3 py-3 text-right">Net revenue</th>
                  <th className="px-3 py-3 text-right">Gross profit</th>
                  <th className="px-3 py-3 text-right">Margin</th>
                  <th className="px-3 py-3 text-right">Stock</th>
                  <th className="px-3 py-3">Coverage</th>
                  <th className="px-3 py-3">Trend</th>
                  <th className="px-3 py-3">Decision</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {paged.map(p => (
                  <tr key={p.product_id} onClick={() => navigate(`/products/${encodeURIComponent(p.product_id)}`)} className="cursor-pointer hover:bg-secondary/40">
                    <td className="px-4 py-3"><div className="flex items-center gap-2.5"><CategoryIcon category={p.category} /><div><div className="font-semibold text-foreground">{p.product_name}</div><div className="text-[11px] text-muted-foreground">{p.category} · {p.product_id}</div></div></div></td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatINR(p.unit_cost)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatINR(p.selling_price)}</td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatINR(p.netRevenue)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatINR(p.grossProfit)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatPct(p.grossMargin * 100, 1)}</td>
                    <td className="px-3 py-3 text-right"><div className="tabular-nums font-medium">{formatNumber(p.current_stock)}</div><div className="text-[10px] text-muted-foreground">Reorder {p.reorder_level}</div></td>
                    <td className="px-3 py-3"><StockCoverage days={p.stockCoverageDays} /><div className="text-[10px] text-muted-foreground">Lead {p.lead_time_days}d</div></td>
                    <td className="px-3 py-3"><TrendBadge trend={p.salesTrend} growthPct={p.salesGrowthPct} /></td>
                    <td className="px-3 py-3"><DecisionBadge decision={p.recommendation.primary} compact /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
            <span>Page {safePage} of {totalPages} · {filtered.length} products</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={safePage <= 1} onClick={() => setPage(safePage - 1)}><ChevronLeft className="h-3.5 w-3.5" /> Prev</Button>
              <Button variant="outline" size="sm" disabled={safePage >= totalPages} onClick={() => setPage(safePage + 1)}>Next <ChevronRight className="h-3.5 w-3.5" /></Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
