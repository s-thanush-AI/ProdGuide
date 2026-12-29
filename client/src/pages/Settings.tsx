import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Settings as SettingsIcon, Sparkles, RefreshCw, CheckCircle2, AlertCircle, Loader2, RotateCcw, ShieldCheck, Info, KeyRound, Database } from 'lucide-react';
import { apiFetch, apiPost } from '@/lib/api';
import type { AppSettings as SettingsType, DataStatus } from '@/types';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Badge, Input, Skeleton, EmptyState } from '@/components/ui/primitives';
import { DECISION_META } from '@/lib/utils';
import type { Recommendation } from '@/types';

interface SettingsResponse {
  settings: SettingsType;
  defaults: SettingsType;
  groq: { configured: boolean; model: string; defaultModel: string; strictStructuredOutputs: boolean; reviewTagsGenerated: number; reviewsPendingTags: number };
  dataset: DataStatus;
  model: string;
}

const FIELDS: { key: keyof SettingsType; label: string; help: string; step?: string; min?: number; max?: number }[] = [
  { key: 'default_lead_time_days', label: 'Default lead time (days)', help: 'Used when Products.csv omits lead_time_days; included in reorder target and quantity.', min: 0, max: 180 },
  { key: 'target_stock_coverage_days', label: 'Target stock coverage (days)', help: 'Desired days of inventory on hand plus lead time.', min: 1, max: 365 },
  { key: 'restock_coverage_buffer_days', label: 'Restock buffer (days)', help: 'Additional days of cover used to compute suggested reorder quantity.', min: 0, max: 90 },
  { key: 'recent_period_days', label: 'Recent period (days)', help: 'All recent sales windows are measured back from the latest sale date, not today.', min: 7, max: 365 },
  { key: 'comparison_period_days', label: 'Comparison period (days)', help: 'Immediately preceding window used for sales trend.', min: 7, max: 365 },
  { key: 'min_sales_for_analysis', label: 'Minimum units sold for confident analysis', help: 'Below this, insufficient-data safeguards favor MONITOR.', min: 1, max: 1000 },
  { key: 'negative_review_threshold', label: 'Negative review share threshold', help: 'Fraction of 1–2★ reviews that triggers quality investigation (0–1).', step: '0.01', min: 0, max: 1 },
  { key: 'return_rate_threshold', label: 'Return rate threshold', help: 'Fraction of returned units that triggers investigation (0–1).', step: '0.01', min: 0, max: 1 },
  { key: 'min_margin_for_restock', label: 'Minimum gross margin for restock', help: 'Gross margin fraction required before recommending restock (0–1).', step: '0.01', min: -1, max: 1 },
  { key: 'discontinuation_min_days', label: 'Discontinuation review min history (days)', help: 'Minimum sales history before considering a discontinuation review.', min: 7, max: 730 },
  { key: 'discontinued_max_avg_daily_sales', label: 'Discontinuation max avg daily sales', help: 'Low-velocity threshold combined with margin/holding-cost evidence.', step: '0.1', min: 0, max: 100 },
];

export function SettingsPage() {
  const [data, setData] = useState<SettingsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [form, setForm] = useState<SettingsType | null>(null);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [checking, setChecking] = useState(false);
  const [connection, setConnection] = useState<{ ok: boolean; message: string } | null>(null);
  const [tagging, setTagging] = useState(false);

  async function load() {
    setLoading(true); setLoadError(null);
    try {
      const res = await apiFetch<SettingsResponse>('/settings');
      setData(res);
      setForm({ ...res.settings });
    } catch (e: any) { setLoadError(e.message || 'Could not load settings'); }
    finally { setLoading(false); }
  }
  useEffect(() => { load(); }, []);

  async function save() {
    if (!form) return;
    setSaving(true); setMsg(null);
    try {
      const res = await apiPost<SettingsResponse>('/settings', form);
      setData(res);
      setForm({ ...res.settings });
      setMsg({ type: 'ok', text: 'Settings saved. All decisions and analytics are recalculated immediately.' });
    } catch (e: any) { setMsg({ type: 'err', text: e.message || 'Could not save settings' }); }
    finally { setSaving(false); }
  }

  async function checkConnection() {
    setChecking(true); setConnection(null);
    try {
      const res = await apiFetch<{ connectionOk: boolean; connectionMessage: string }>('/ai/status');
      setConnection({ ok: res.connectionOk, message: res.connectionMessage });
    } catch (e: any) { setConnection({ ok: false, message: e.message || 'Connection check failed' }); }
    finally { setChecking(false); }
  }

  async function tagReviews() {
    setTagging(true); setMsg(null);
    let totalTagged = 0;
    try {
      for (let batch = 0; batch < 50; batch++) {
        const res = await apiPost<{ tagged: number; remaining: number }>('/ai/tag-reviews', {});
        totalTagged += res.tagged;
        setMsg({ type: 'ok', text: `Tagged ${totalTagged} review(s) with Groq. ${res.remaining} pending.` });
        if (res.remaining === 0 || res.tagged === 0) break;
      }
      await load();
    } catch (e: any) { setMsg({ type: 'err', text: e.message || 'Review tagging failed' }); }
    finally { setTagging(false); }
  }

  if (loading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-72" /></div>;
  if (loadError || !data || !form) return <EmptyState title="Could not load settings" description={loadError || ''} action={<Button onClick={load}>Retry</Button>} />;

  return (
    <div className="space-y-5">
      <div><h1 className="text-2xl font-bold tracking-tight">Settings & Methodology</h1><p className="mt-1 text-sm text-muted-foreground">Tune decision thresholds, understand the deterministic rules, and check Groq status.</p></div>

      {msg && (
        <div className={`flex items-center gap-2 rounded-lg border px-4 py-2.5 text-xs ${msg.type === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-rose-200 bg-rose-50 text-rose-900'}`}>
          {msg.type === 'ok' ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <AlertCircle className="h-4 w-4 shrink-0" />} {msg.text}
        </div>
      )}

      {/* Groq section */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2"><KeyRound className="h-4 w-4 text-primary" /> Groq AI integration</CardTitle>
            <CardDescription>Groq interprets calculated evidence; it never computes financial or inventory metrics.</CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={data.groq.configured ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-amber-200 bg-amber-50 text-amber-800'}>
              {data.groq.configured ? 'Configured' : 'Not configured'}
            </Badge>
            <Button variant="outline" size="sm" onClick={checkConnection} disabled={checking || !data.groq.configured} className="gap-1.5">
              {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Verify connection
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-xs">
          <div className="grid gap-2.5 sm:grid-cols-3">
            <div className="rounded-lg border border-border bg-background/60 p-3"><div className="text-[10px] uppercase tracking-wide text-muted-foreground">Active model</div><div className="mt-1 font-semibold">{data.model}</div><div className="text-[10px] text-muted-foreground">Default: {data.groq.defaultModel}</div></div>
            <div className="rounded-lg border border-border bg-background/60 p-3"><div className="text-[10px] uppercase tracking-wide text-muted-foreground">Review tags stored</div><div className="mt-1 font-semibold tabular-nums">{data.groq.reviewTagsGenerated}</div><div className="text-[10px] text-muted-foreground">{data.groq.reviewsPendingTags} pending tagging</div></div>
            <div className="rounded-lg border border-border bg-background/60 p-3"><div className="text-[10px] uppercase tracking-wide text-muted-foreground">Structured outputs</div><div className="mt-1 font-semibold">{data.groq.strictStructuredOutputs ? 'Strict JSON schema' : 'JSON object + validation'}</div></div>
          </div>
          {connection && (
            <div className={`flex items-start gap-2 rounded-lg border px-3 py-2 ${connection.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
              {connection.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" /> : <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />}
              <span>{connection.message}</span>
            </div>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-border bg-secondary/30 px-3 py-2.5">
            <span className="max-w-xl text-muted-foreground">Set <code className="rounded bg-card px-1 py-0.5 font-mono text-foreground">GROQ_API_KEY</code> in the <strong>server</strong> environment (see <code className="rounded bg-card px-1 py-0.5 font-mono text-foreground">.env.example</code>) and restart the server. The key is never sent to the browser. Without Groq, all dashboards and recommendations continue to work; complaint theme counts show as unavailable.</span>
            <Button variant="outline" size="sm" onClick={tagReviews} disabled={tagging || !data.groq.configured || data.groq.reviewsPendingTags === 0} className="gap-1.5 shrink-0">
              {tagging ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />} Analyse review themes
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Decision settings */}
      <Card>
        <CardHeader className="flex-row flex-wrap items-start justify-between gap-3">
          <div><CardTitle className="flex items-center gap-2"><SettingsIcon className="h-4 w-4 text-primary" /> Decision & inventory parameters</CardTitle><CardDescription>Changes recompute analytics and recommendations on the backend.</CardDescription></div>
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" onClick={() => setForm({ ...data.defaults })} className="gap-1.5"><RotateCcw className="h-3.5 w-3.5" /> Reset to defaults</Button>
            <Button size="sm" onClick={save} disabled={saving}>{saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} Save settings</Button>
          </div>
        </CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          {FIELDS.map(f => (
            <div key={f.key} className="rounded-lg border border-border bg-background/50 p-3">
              <label className="block text-xs font-semibold text-foreground">{f.label}</label>
              <Input type="number" step={f.step || '1'} min={f.min} max={f.max} value={Number(form[f.key])}
                onChange={e => setForm(prev => prev ? { ...prev, [f.key]: Number(e.target.value) } : prev)} className="mt-1.5 h-8 w-36" />
              <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">{f.help}</p>
            </div>
          ))}
          <div className="rounded-lg border border-border bg-background/50 p-3">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input type="checkbox" checked={Boolean(form.assume_returns_unsellable)} onChange={e => setForm(prev => prev ? { ...prev, assume_returns_unsellable: e.target.checked } : prev)} className="mt-0.5 h-4 w-4 rounded border-input text-primary" />
              <div>
                <span className="block text-xs font-semibold text-foreground">Returned units cannot be resold</span>
                <span className="mt-1 block text-[11px] leading-relaxed text-muted-foreground">When enabled, returned units are subtracted from sellable stock when calculating stock coverage, reorder level checks, and suggested reorder quantity.</span>
              </div>
            </label>
          </div>
        </CardContent>
      </Card>

      {/* Methodology */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-primary" /> Decision methodology</CardTitle><CardDescription>Transparent, deterministic rules with documented priority order</CardDescription></CardHeader>
        <CardContent className="space-y-4 text-xs">
          <div>
            <div className="mb-2 font-semibold text-foreground">Priority when multiple rules match</div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['IMPROVE', 'REVIEW_FOR_DISCONTINUATION', 'RESTOCK', 'MONITOR', 'MAINTAIN'] as Recommendation[]).map((d, i) => (
                <span key={d} className="flex items-center gap-1.5">
                  <Badge className={DECISION_META[d].color}>{DECISION_META[d].label}</Badge>
                  {i < 4 && <span className="text-muted-foreground">›</span>}
                </span>
              ))}
            </div>
            <p className="mt-2 text-muted-foreground">Lower-priority triggers are preserved as secondary warnings on the product detail page.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {[
              ['Net revenue', 'Gross sales − discounts − refunds. Gross profit = net revenue − COGS; gross margin = gross profit ÷ net revenue × 100.'],
              ['Time windows', 'Recent and comparison periods are always measured backwards from the latest sale date in the dataset, never from today.'],
              ['Stock coverage', 'Current stock ÷ average daily sales in the recent window. With no recent sales, the UI shows "No recent sales" instead of dividing by zero.'],
              ['Insufficient data', 'Products below the minimum evidence threshold receive MONITOR with an explanation and evidence-strength badge.'],
              ['Complaint themes', 'Groq tags each review once and tags are stored in the database; the backend counts themes. Without Groq, theme counts are marked unavailable.'],
              ['Discontinuation', 'Never an automatic decision: REVIEW_FOR_DISCONTINUATION flags a human review and warns about profitability and cross-sell / bundle effects.'],
            ].map(([title, body]) => (
              <div key={title} className="rounded-lg border border-border bg-background/60 p-3">
                <div className="font-semibold text-foreground">{title}</div>
                <p className="mt-1 leading-relaxed text-muted-foreground">{body}</p>
              </div>
            ))}
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-sky-900">
            <Database className="h-4 w-4 shrink-0" /> Current dataset: {data.dataset.counts?.products ?? 0} products, {data.dataset.counts?.sales ?? 0} sales rows, {data.dataset.counts?.reviews ?? 0} reviews, {data.dataset.counts?.returns ?? 0} returns. <Link to="/data" className="font-semibold underline">Manage data →</Link>
          </div>
          <div className="flex items-start gap-2 text-muted-foreground"><Info className="mt-0.5 h-4 w-4 shrink-0" /> Evidence strength (High / Medium / Low) reflects data completeness and volume, not statistical certainty.</div>
        </CardContent>
      </Card>
    </div>
  );
}
