import { Headphones, Cable, Keyboard, Watch, Plug, Mouse, TabletSmartphone, Package, ShieldAlert, TrendingUp, Activity, Sparkles, LampDesk } from 'lucide-react';
import { Badge } from '@/components/ui/primitives';
import { DECISION_META, EVIDENCE_META, cn, formatPct } from '@/lib/utils';
import type { Recommendation, EvidenceStrength } from '@/types';

export function DecisionBadge({ decision, compact = false }: { decision: Recommendation; compact?: boolean }) {
  const meta = DECISION_META[decision];
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10px] font-bold tracking-wide', meta.color)} title={meta.description}>
      <span className={cn('h-1.5 w-1.5 rounded-full', meta.dot)} />
      {compact ? meta.short : meta.label}
    </span>
  );
}

export function EvidenceBadge({ strength }: { strength: EvidenceStrength }) {
  return <Badge className={EVIDENCE_META[strength]}>{strength} evidence</Badge>;
}

export function TrendBadge({ trend, growthPct }: { trend: string; growthPct: number | null }) {
  const label = trend === 'growing' ? 'Growing' : trend === 'declining' ? 'Declining' : trend === 'stable' ? 'Stable' : trend === 'no_recent_sales' ? 'No recent sales' : 'Insufficient data';
  const cls = trend === 'growing' ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : trend === 'declining' ? 'bg-rose-50 text-rose-700 border-rose-200'
    : 'bg-slate-50 text-slate-600 border-slate-200';
  return (
    <span className={cn('inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[10px] font-semibold', cls)}>
      {trend === 'growing' && <TrendingUp className="h-3 w-3" />}
      {trend === 'declining' && <Activity className="h-3 w-3" />}
      {label}{growthPct !== null && trend !== 'stable' ? ` (${growthPct > 0 ? '+' : ''}${growthPct.toFixed(0)}%)` : ''}
    </span>
  );
}

const CATEGORY_ICONS: [RegExp, React.ComponentType<{ className?: string }>][] = [
  [/audio|headphone|speaker|earbud/i, Headphones],
  [/accessor|cable|charger/i, Cable],
  [/keyboard|peripheral/i, Keyboard],
  [/wearable|band|watch/i, Watch],
  [/workspace|stand|lamp/i, LampDesk],
  [/smart home|plug/i, Plug],
  [/mouse/i, Mouse],
  [/tablet|sleeve/i, TabletSmartphone],
];

export function CategoryIcon({ category, className }: { category: string; className?: string }) {
  let Icon: React.ComponentType<{ className?: string }> = Package;
  for (const [re, C] of CATEGORY_ICONS) { if (re.test(category)) { Icon = C; break; } }
  return (
    <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border bg-secondary/70 text-primary', className)}>
      <Icon className="h-4 w-4" />
    </div>
  );
}

export function DataStatusBanner({ hasProducts, hasSales, hasReviews, hasReturns, isDemo, latestSaleDate }: {
  hasProducts: boolean; hasSales: boolean; hasReviews: boolean; hasReturns: boolean; isDemo: boolean; latestSaleDate: string | null;
}) {
  const missing = [
    !hasProducts && 'Products.csv',
    !hasSales && 'Sales.csv',
    !hasReviews && 'Reviews.csv',
    !hasReturns && 'Returns.csv',
  ].filter(Boolean) as string[];
  if (!hasProducts || !hasSales) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-900">
        <ShieldAlert className="h-4 w-4 shrink-0" />
        <div className="flex-1">
          <span className="font-semibold">Core datasets missing: {missing.join(', ')}.</span>{' '}
          Products and sales are required for analytics; reviews and returns are optional but improve insight quality. Missing data is never silently treated as zero.
        </div>
        <a href="/data" className="font-semibold underline underline-offset-2">Import data →</a>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      {isDemo && (
        <span className="inline-flex items-center gap-1 rounded-md border border-sky-200 bg-sky-50 px-2 py-0.5 font-medium text-sky-700">
          <Sparkles className="h-3 w-3" /> Synthetic demo dataset
        </span>
      )}
      {!hasReviews && <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-800">Reviews not imported</span>}
      {!hasReturns && <span className="rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-amber-800">Returns not imported</span>}
    </div>
  );
}

export function ChartTooltip({ active, payload, label, formatter }: any) {
  if (!active || !payload || !payload.length) return null;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold text-foreground">{label}</div>
      {payload.map((entry: any, i: number) => (
        <div key={i} className="flex items-center gap-2 text-muted-foreground">
          <span className="h-2 w-2 rounded-full" style={{ background: entry.color || entry.fill }} />
          <span className="flex-1">{entry.name}</span>
          <span className="font-semibold tabular-nums text-foreground">{formatter ? formatter(entry.value, entry.name) : entry.value}</span>
        </div>
      ))}
    </div>
  );
}

export function StockCoverage({ days }: { days: number | null }) {
  if (days === null) return <span className="text-muted-foreground">No recent sales</span>;
  return <span className="tabular-nums">{days.toFixed(1)} days</span>;
}

export function RatingDisplay({ rating, count }: { rating: number | null; count: number }) {
  if (rating === null || count === 0) return <span className="text-muted-foreground">No reviews</span>;
  return <span className="tabular-nums">{rating.toFixed(1)} / 5 <span className="text-muted-foreground">({count})</span></span>;
}

export function ReturnRateDisplay({ rate, hasData }: { rate: number; hasData: boolean }) {
  if (!hasData) return <span className="text-muted-foreground">No returns data</span>;
  return <span className="tabular-nums">{formatPct(rate * 100, 1)}</span>;
}
