import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Search, LayoutGrid, Table2, AlertTriangle, ChevronLeft, ChevronRight, ArrowUpDown, ClipboardList, Filter } from 'lucide-react';
import { useApi } from '@/hooks/useApi';
import type { ProductDecision, DataStatus, Recommendation } from '@/types';
import { Card, Button, Input, Select, Badge, Skeleton, EmptyState } from '@/components/ui/primitives';
import { DecisionBadge, EvidenceBadge, TrendBadge, CategoryIcon, DataStatusBanner, StockCoverage, RatingDisplay, ReturnRateDisplay } from '@/components/shared';
import { DECISION_META, formatINR, formatNumber, cn } from '@/lib/utils';

const DECISIONS: Recommendation[] = ['IMPROVE', 'REVIEW_FOR_DISCONTINUATION', 'RESTOCK', 'MONITOR', 'MAINTAIN'];
const PAGE_SIZE = 10;

export function DecisionCenter() {
  const { data, loading, error, reload } = useApi<{ decisions: ProductDecision[]; dataStatus: DataStatus }>('/decisions');
  const [view, setView] = useState<'table' | 'cards'>('table');
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [decision, setDecision] = useState('all');
  const [sortBy, setSortBy] = useState('priority');
  const [page, setPage] = useState(1);
  const navigate = useNavigate();

  const decisions = data?.decisions || [];
  const categories = useMemo(() => Array.from(new Set(decisions.map(d => d.category))).sort(), [decisions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let list = decisions.filter(d =>
      (!q || d.product_name.toLowerCase().includes(q) || d.product_id.toLowerCase().includes(q) || d.category.toLowerCase().includes(q)) &&
      (category === 'all' || d.category === category) &&
      (decision === 'all' || d.recommendation.primary === decision)
    );
    const priority = (r: Recommendation) => DECISIONS.indexOf(r);
    list = [...list].sort((a, b) => {
      switch (sortBy) {
        case 'revenue': return b.netRevenue - a.netRevenue;
        case 'profit': return b.grossProfit - a.grossProfit;
        case 'margin': return b.grossMargin - a.grossMargin;
        case 'stock': return (a.stockCoverageDays ?? 9999) - (b.stockCoverageDays ?? 9999);
        case 'rating': return (a.avgRating ?? 99) - (b.avgRating ?? 99);
        case 'name': return a.product_name.localeCompare(b.product_name);
        default: return priority(a.recommendation.primary) - priority(b.recommendation.primary) || b.netRevenue - a.netRevenue;
      }
    });
    return list;
  }, [decisions, search, category, decision, sortBy]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paged = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  if (loading) return <div className="space-y-4"><Skeleton className="h-12 w-full" /><Skeleton className="h-96 w-full" /></div>;
  if (error) return <EmptyState title="Could not load decisions" description={error} action={<Button onClick={reload}>Retry</Button>} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Decision Center</h1>
          <p className="mt-1 text-sm text-muted-foreground">Every product's primary recommendation with the calculated evidence behind it.</p>
        </div>
        {data && <DataStatusBanner {...data.dataStatus} />}
      </div>

      {data?.dataStatus.isDemo && data.dataStatus.hasProducts && data.dataStatus.hasSales && (
        <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-4 py-2 text-xs text-sky-900">
          Showing <strong>synthetic demo data</strong>. Recommendations are derived deterministically from the generated dataset. <Link to="/data" className="font-semibold underline">Remove demo data or import your own CSVs →</Link>
        </div>
      )}

      {/* Decision summary strip */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {DECISIONS.map(d => {
          const count = decisions.filter(x => x.recommendation.primary === d).length;
          const meta = DECISION_META[d];
          return (
            <button key={d} onClick={() => { setDecision(decision === d ? 'all' : d); setPage(1); }}
              className={cn('rounded-xl border bg-card p-3.5 text-left shadow-card transition-all hover:border-primary/40',
                decision === d ? 'ring-2 ring-primary/30 border-primary/50' : 'border-border')}>
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-bold uppercase tracking-wide text-muted-foreground">{meta.short}</span>
                <span className={cn('h-2 w-2 rounded-full', meta.dot)} />
              </div>
              <div className="mt-1 text-2xl font-bold tabular-nums text-foreground">{count}</div>
              <div className="mt-0.5 text-[11px] text-muted-foreground truncate">{meta.description}</div>
            </button>
          );
        })}
      </div>

      {/* Filters */}
      <Card className="p-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[220px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="pl-9" placeholder="Search product name, ID, or category…" value={search} onChange={e => { setSearch(e.target.value); setPage(1); }} />
          </div>
          <div className="flex items-center gap-1.5"><Filter className="h-3.5 w-3.5 text-muted-foreground" />
            <Select value={category} onChange={e => { setCategory(e.target.value); setPage(1); }} aria-label="Filter by category">
              <option value="all">All categories</option>
              {categories.map(c => <option key={c} value={c}>{c}</option>)}
            </Select>
          </div>
          <Select value={decision} onChange={e => { setDecision(e.target.value); setPage(1); }} aria-label="Filter by recommendation">
            <option value="all">All decisions</option>
            {DECISIONS.map(d => <option key={d} value={d}>{DECISION_META[d].short}</option>)}
          </Select>
          <div className="flex items-center gap-1.5"><ArrowUpDown className="h-3.5 w-3.5 text-muted-foreground" />
            <Select value={sortBy} onChange={e => setSortBy(e.target.value)} aria-label="Sort products">
              <option value="priority">Priority order</option>
              <option value="revenue">Net revenue (high → low)</option>
              <option value="profit">Gross profit (high → low)</option>
              <option value="margin">Gross margin (high → low)</option>
              <option value="stock">Lowest stock cover</option>
              <option value="rating">Lowest rating</option>
              <option value="name">Product name</option>
            </Select>
          </div>
          <div className="ml-auto flex items-center rounded-lg border border-border p-0.5">
            <button onClick={() => setView('table')} className={cn('rounded-md p-1.5', view === 'table' ? 'bg-secondary text-primary' : 'text-muted-foreground hover:text-foreground')} aria-label="Table view"><Table2 className="h-4 w-4" /></button>
            <button onClick={() => setView('cards')} className={cn('rounded-md p-1.5', view === 'cards' ? 'bg-secondary text-primary' : 'text-muted-foreground hover:text-foreground')} aria-label="Card view"><LayoutGrid className="h-4 w-4" /></button>
          </div>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState icon={<ClipboardList className="h-5 w-5" />} title="No matching products" description={decisions.length === 0 ? 'Import Products.csv and Sales.csv or load the demo dataset to see recommendations.' : 'Try changing your search or filters.'}
          action={decisions.length === 0 ? <Link to="/data"><Button>Go to Data Management</Button></Link> : <Button variant="outline" onClick={() => { setSearch(''); setCategory('all'); setDecision('all'); }}>Clear filters</Button>} />
      ) : view === 'table' ? (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[1100px] text-left text-xs">
              <thead className="border-b border-border bg-secondary/40 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-3 py-3">Primary decision</th>
                  <th className="px-3 py-3 text-right">Net revenue</th>
                  <th className="px-3 py-3 text-right">Gross profit</th>
                  <th className="px-3 py-3">Sales trend</th>
                  <th className="px-3 py-3 text-right">Stock / cover</th>
                  <th className="px-3 py-3">Rating</th>
                  <th className="px-3 py-3 text-right">Return rate</th>
                  <th className="px-3 py-3">Evidence</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {paged.map(d => (
                  <tr key={d.product_id} onClick={() => navigate(`/products/${encodeURIComponent(d.product_id)}`)}
                    className="cursor-pointer hover:bg-secondary/40 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2.5">
                        <CategoryIcon category={d.category} />
                        <div>
                          <div className="font-semibold text-foreground">{d.product_name}</div>
                          <div className="text-[11px] text-muted-foreground">{d.category} · {d.product_id}</div>
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <div className="space-y-1">
                        <DecisionBadge decision={d.recommendation.primary} />
                        {d.recommendation.secondaryWarnings.length > 0 && (
                          <div className="flex items-center gap-1 text-[10px] text-amber-700" title={d.recommendation.secondaryWarnings.join(' ')}>
                            <AlertTriangle className="h-3 w-3 shrink-0" /> <span className="max-w-[180px] truncate">{d.recommendation.secondaryWarnings[0]}</span>
                          </div>
                        )}
                      </div>
                    </td>
                    <td className="px-3 py-3 text-right font-semibold tabular-nums">{formatINR(d.netRevenue, true)}<div className="text-[10px] font-normal text-muted-foreground">{formatPctRaw(d.grossMargin)} margin</div></td>
                    <td className="px-3 py-3 text-right tabular-nums">{formatINR(d.grossProfit, true)}</td>
                    <td className="px-3 py-3"><TrendBadge trend={d.salesTrend} growthPct={d.salesGrowthPct} /></td>
                    <td className="px-3 py-3 text-right"><div className="font-medium tabular-nums">{formatNumber(d.current_stock)}</div><div className="text-[10px] text-muted-foreground"><StockCoverage days={d.stockCoverageDays} /></div></td>
                    <td className="px-3 py-3"><RatingDisplay rating={d.avgRating} count={d.reviewCount} /></td>
                    <td className="px-3 py-3 text-right"><ReturnRateDisplay rate={d.returnRate} hasData={d.hasReturnData} /></td>
                    <td className="px-3 py-3"><EvidenceBadge strength={d.recommendation.confidence} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={safePage} totalPages={totalPages} total={filtered.length} onPage={setPage} />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {paged.map(d => (
            <Link key={d.product_id} to={`/products/${encodeURIComponent(d.product_id)}`} className="block">
              <Card className="h-full p-4 transition-all hover:border-primary/40 hover:shadow-md">
                <div className="flex items-start gap-3">
                  <CategoryIcon category={d.category} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-semibold text-foreground">{d.product_name}</div>
                    <div className="text-[11px] text-muted-foreground">{d.category} · {d.product_id}</div>
                  </div>
                  <DecisionBadge decision={d.recommendation.primary} compact />
                </div>
                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">{d.recommendation.summary}</p>
                {d.recommendation.secondaryWarnings.length > 0 && (
                  <div className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[11px] text-amber-800"><AlertTriangle className="mt-0.5 h-3 w-3 shrink-0" />{d.recommendation.secondaryWarnings[0]}</div>
                )}
                <div className="mt-3 grid grid-cols-3 gap-2 border-t border-border pt-3 text-xs">
                  <div><div className="text-[10px] text-muted-foreground">Net revenue</div><div className="font-semibold tabular-nums">{formatINR(d.netRevenue, true)}</div></div>
                  <div><div className="text-[10px] text-muted-foreground">Gross profit</div><div className="font-semibold tabular-nums">{formatINR(d.grossProfit, true)}</div></div>
                  <div><div className="text-[10px] text-muted-foreground">Stock cover</div><div className="font-semibold"><StockCoverage days={d.stockCoverageDays} /></div></div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  <TrendBadge trend={d.salesTrend} growthPct={d.salesGrowthPct} />
                  <EvidenceBadge strength={d.recommendation.confidence} />
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}

function formatPctRaw(fraction: number) { return `${(fraction * 100).toFixed(1)}%`; }

function Pagination({ page, totalPages, total, onPage }: { page: number; totalPages: number; total: number; onPage: (p: number) => void }) {
  return (
    <div className="flex items-center justify-between border-t border-border px-4 py-3 text-xs text-muted-foreground">
      <span>Showing page {page} of {totalPages} · {total} products</span>
      <div className="flex items-center gap-2">
        <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => onPage(page - 1)}><ChevronLeft className="h-3.5 w-3.5" /> Prev</Button>
        <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next <ChevronRight className="h-3.5 w-3.5" /></Button>
      </div>
    </div>
  );
}
