import { useRef, useState } from 'react';
import Papa from 'papaparse';
import { Upload, FileSpreadsheet, Download, Trash2, Sparkles, CheckCircle2, AlertTriangle, History, Eye, Loader2, Database, ShieldAlert } from 'lucide-react';
import { useApi } from '@/hooks/useApi';
import { apiFetch, apiPost, apiUpload } from '@/lib/api';
import type { DataStatus } from '@/types';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Badge, Skeleton, EmptyState, Select } from '@/components/ui/primitives';
import { cn, formatDate, formatNumber } from '@/lib/utils';

const DATASETS = [
  { key: 'products', label: 'Products.csv', required: true, endpoint: '/import/products', requiredCols: ['product_id','product_name','category','unit_cost','selling_price','current_stock','reorder_level'], optionalCols: ['lead_time_days','monthly_holding_cost_per_unit'] },
  { key: 'sales', label: 'Sales.csv', required: true, endpoint: '/import/sales', requiredCols: ['date','order_id','product_id','quantity'], optionalCols: ['unit_price','discount_amount'] },
  { key: 'reviews', label: 'Reviews.csv', required: false, endpoint: '/import/reviews', requiredCols: ['review_id','product_id','review_date','rating','review_text'], optionalCols: ['verified_purchase'] },
  { key: 'returns', label: 'Returns.csv', required: false, endpoint: '/import/returns', requiredCols: ['return_id','product_id','return_date','quantity','refund_amount'], optionalCols: ['order_id','return_reason'] },
] as const;

interface ImportResponse { dataset: string; mode: string; filename: string | null; totalRows: number; importedRows: number; skippedRows: number; errors: { row: number; message: string }[]; warnings: string[] }

function Uploader({ ds, onImported }: { ds: typeof DATASETS[number]; onImported: () => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{ headers: string[]; rows: string[][]; missing: string[]; duplicates: number; missingValues: number } | null>(null);
  const [mode, setMode] = useState<'replace' | 'append'>('append');
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [result, setResult] = useState<ImportResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  function inspect(f: File) {
    setResult(null); setError(null);
    if (!f.name.toLowerCase().endsWith('.csv')) { setError('Please select a .csv file.'); return; }
    setFile(f);
    Papa.parse<string[]>(f, {
      skipEmptyLines: true,
      preview: 12,
      complete: res => {
        const data = res.data || [];
        if (!data.length) { setError('CSV file is empty.'); return; }
        const headers = (data[0] || []).map(h => h.trim().toLowerCase().replace(/\s+/g, '_'));
        const rows = data.slice(1);
        const missing = ds.requiredCols.filter(c => !headers.includes(c));
        const idIdx = headers.indexOf(ds.requiredCols[0]);
        const seen = new Set<string>();
        let duplicates = 0;
        let missingValues = 0;
        for (const r of rows) {
          const id = idIdx >= 0 ? String(r[idIdx] ?? '').trim() : '';
          if (id && seen.has(id)) duplicates++;
          if (id) seen.add(id);
          for (let i = 0; i < headers.length; i++) {
            if ((ds.requiredCols as readonly string[]).includes(headers[i]) && String(r[i] ?? '').trim() === '') missingValues++;
          }
        }
        setPreview({ headers, rows, missing, duplicates, missingValues });
      },
      error: (err) => setError(`Could not parse CSV: ${err.message}`),
    });
  }

  async function upload() {
    if (!file) return;
    setBusy(true); setError(null);
    try {
      const res = await apiUpload<ImportResponse>(ds.endpoint, file, mode);
      setResult(res);
      if (res.importedRows > 0) onImported();
    } catch (e: any) { setError(e.message || 'Import failed'); }
    finally { setBusy(false); }
  }

  return (
    <Card className="flex flex-col">
      <CardHeader className="flex-row items-start justify-between gap-2">
        <div><CardTitle className="flex items-center gap-2"><FileSpreadsheet className="h-4 w-4 text-primary" /> {ds.label} {ds.required && <Badge className="border-sky-200 bg-sky-50 text-sky-700">Required</Badge>}</CardTitle>
          <CardDescription>Required: {ds.requiredCols.join(', ')}{ds.optionalCols.length ? ` · Optional: ${ds.optionalCols.join(', ')}` : ''}</CardDescription></div>
        <a href={`/api/import/templates/${ds.key}`} download className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline shrink-0"><Download className="h-3.5 w-3.5" /> Template</a>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-3">
        <div onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={e => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files[0]; if (f) inspect(f); }}
          onClick={() => inputRef.current?.click()}
          className={cn('flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors',
            drag ? 'border-primary bg-primary/5' : 'border-border bg-background/50 hover:border-primary/50')}>
          <Upload className="h-5 w-5 text-muted-foreground" />
          <div className="mt-2 text-xs font-medium text-foreground">{file ? file.name : 'Drop CSV here or browse files'}</div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">{file ? `${(file.size / 1024).toFixed(1)} KB · click to choose another` : 'Max 15 MB'}</div>
          <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={e => { const f = e.target.files?.[0]; if (f) inspect(f); e.target.value = ''; }} />
        </div>

        {preview && (
          <div className="space-y-2 rounded-lg border border-border bg-background/60 p-3 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="border-slate-200 bg-secondary text-slate-700">Preview: {preview.rows.length} rows</Badge>
              {preview.missing.length > 0 ? <Badge className="border-rose-200 bg-rose-50 text-rose-700"><AlertTriangle className="h-3 w-3" /> Missing columns: {preview.missing.join(', ')}</Badge> : <Badge className="border-emerald-200 bg-emerald-50 text-emerald-700"><CheckCircle2 className="h-3 w-3" /> Columns OK</Badge>}
              {preview.duplicates > 0 && <Badge className="border-amber-200 bg-amber-50 text-amber-800">{preview.duplicates} duplicate IDs in preview</Badge>}
              {preview.missingValues > 0 && <Badge className="border-amber-200 bg-amber-50 text-amber-800">{preview.missingValues} missing required values</Badge>}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-[10px]">
                <thead className="border-b border-border text-muted-foreground"><tr>{preview.headers.map((h, i) => <th key={i} className="px-1.5 py-1 font-semibold whitespace-nowrap">{h}</th>)}</tr></thead>
                <tbody className="divide-y divide-border/60">{preview.rows.slice(0, 4).map((r, i) => <tr key={i}>{preview.headers.map((_, j) => <td key={j} className="px-1.5 py-1 whitespace-nowrap text-foreground">{r[j] || '—'}</td>)}</tr>)}</tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 mt-auto">
          <Select className="h-8 text-xs" value={mode} onChange={e => setMode(e.target.value as any)} aria-label="Import mode">
            <option value="append">Append (skip duplicates)</option>
            <option value="replace">Replace existing dataset</option>
          </Select>
          <Button size="sm" onClick={upload} disabled={!file || busy || Boolean(preview?.missing.length)} className="ml-auto gap-1.5">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />} Import
          </Button>
        </div>
        {mode === 'replace' && ds.key === 'products' && <p className="text-[10px] text-amber-700">Replacing Products also clears sales, reviews, and returns to protect referential integrity.</p>}

        {error && <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">{error}</div>}
        {result && (
          <div className={cn('rounded-lg border px-3 py-2 text-xs', result.errors.length ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-emerald-200 bg-emerald-50 text-emerald-900')}>
            <div className="flex items-center gap-1.5 font-semibold"><CheckCircle2 className="h-3.5 w-3.5" /> Imported {result.importedRows} of {result.totalRows} rows · {result.skippedRows} skipped</div>
            {result.warnings.map((w, i) => <div key={i} className="mt-1 text-[11px]">{w}</div>)}
            {result.errors.length > 0 && <details className="mt-1.5 text-[11px]"><summary className="cursor-pointer font-semibold">{result.errors.length} validation issue(s)</summary><ul className="mt-1 max-h-28 list-disc overflow-y-auto pl-4">{result.errors.slice(0, 30).map((e, i) => <li key={i}>Row {e.row}: {e.message}</li>)}</ul></details>}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function DataManagement() {
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [inspectTable, setInspectTable] = useState<'products' | 'sales' | 'reviews' | 'returns' | null>(null);
  const [records, setRecords] = useState<any[]>([]);

  const statusApi = useApi<DataStatus>('/import/status');
  const historyApi = useApi<{ history: any[] }>('/import/history');

  async function loadDemo() {
    setBusy('demo'); setMsg(null);
    try { const r = await apiPost<any>('/import/demo', {}); setMsg(`Synthetic demo dataset loaded: ${r.products} products, ${r.orders} orders, ${r.salesRows} sales rows, ${r.reviews} reviews, ${r.returns} returns.`); statusApi.reload(); historyApi.reload(); }
    catch (e: any) { setMsg(e.message); } finally { setBusy(null); }
  }
  async function clearData() {
    if (!window.confirm('Remove all imported and demo data? This cannot be undone.')) return;
    setBusy('clear'); setMsg(null);
    try { await apiFetch('/data', { method: 'DELETE' }); setMsg('All data removed. You can now import your own CSV datasets.'); statusApi.reload(); historyApi.reload(); }
    catch (e: any) { setMsg(e.message); } finally { setBusy(null); }
  }
  async function inspect(table: typeof inspectTable) {
    if (!table) { setInspectTable(null); return; }
    setInspectTable(table);
    try { const r = await apiFetch<any[]>(`/data/records/${table}`); setRecords(r); }
    catch { setRecords([]); }
  }

  const status = statusApi.data;
  const history = historyApi.data?.history || [];

  if (statusApi.loading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-96" /></div>;
  if (statusApi.error) return <EmptyState title="Could not load data status" description={statusApi.error} action={<Button onClick={statusApi.reload}>Retry</Button>} />;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">Data Management</h1><p className="mt-1 text-sm text-muted-foreground">Import your own CSV datasets, inspect records, and review import history.</p></div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={loadDemo} disabled={busy !== null} className="gap-1.5">{busy === 'demo' ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} Load Demo Dataset</Button>
          <Button variant="outline" onClick={clearData} disabled={busy !== null} className="gap-1.5 text-destructive"><Trash2 className="h-4 w-4" /> Remove All Data</Button>
        </div>
      </div>

      {status && (
        <Card>
          <CardHeader><CardTitle className="flex items-center gap-2"><Database className="h-4 w-4 text-primary" /> Current dataset</CardTitle><CardDescription>{status.isDemo ? 'Synthetic demo dataset — clearly labelled and removable' : 'Imported user dataset'}</CardDescription></CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[
              ['Products', status.counts?.products ?? 0, status.hasProducts, 'products'],
              ['Sales', status.counts?.sales ?? 0, status.hasSales, 'sales'],
              ['Reviews', status.counts?.reviews ?? 0, status.hasReviews, 'reviews'],
              ['Returns', status.counts?.returns ?? 0, status.hasReturns, 'returns'],
            ].map(([label, count, present, key]) => (
              <button key={String(key)} onClick={() => inspect(key as any)} className="rounded-lg border border-border bg-background/60 p-3 text-left hover:border-primary/40">
                <div className="flex items-center justify-between text-[11px] text-muted-foreground"><span>{label}</span>{present ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> : <ShieldAlert className="h-3.5 w-3.5 text-amber-600" />}</div>
                <div className="mt-1 text-xl font-bold tabular-nums">{formatNumber(Number(count))}</div>
                <div className="mt-0.5 flex items-center gap-1 text-[10px] text-primary"><Eye className="h-3 w-3" /> Inspect records</div>
              </button>
            ))}
            <div className="rounded-lg border border-border bg-background/60 p-3">
              <div className="text-[11px] text-muted-foreground">Latest sale date</div>
              <div className="mt-1 text-sm font-semibold">{status.latestSaleDate || '—'}</div>
              <div className="mt-1 text-[10px] text-muted-foreground">Anchor for all recent periods</div>
            </div>
          </CardContent>
        </Card>
      )}

      {msg && <div className="rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs text-sky-900">{msg}</div>}
      {status && (!status.hasProducts || !status.hasSales) && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"><ShieldAlert className="h-4 w-4 shrink-0" /> Products and Sales are required for main analytics. Reviews and Returns are optional; missing datasets are flagged rather than treated as zero.</div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        {DATASETS.map(ds => <Uploader key={ds.key} ds={ds} onImported={() => { statusApi.reload(); historyApi.reload(); }} />)}
      </div>

      {inspectTable && (
        <Card>
          <CardHeader className="flex-row items-center justify-between"><CardTitle>Inspecting {inspectTable} records</CardTitle><Button variant="ghost" size="sm" onClick={() => setInspectTable(null)}>Close</Button></CardHeader>
          <CardContent className="overflow-x-auto">
            {records.length ? (
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-secondary/40 text-[10px] font-semibold uppercase text-muted-foreground"><tr>{Object.keys(records[0]).filter(k => k !== 'created_at').map(k => <th key={k} className="px-2 py-2 whitespace-nowrap">{k}</th>)}</tr></thead>
                <tbody className="divide-y divide-border">{records.slice(0, 50).map((r, i) => <tr key={i}>{Object.keys(records[0]).filter(k => k !== 'created_at').map(k => <td key={k} className="px-2 py-1.5 whitespace-nowrap">{String(r[k] ?? '—')}</td>)}</tr>)}</tbody>
              </table>
            ) : <EmptyState title="No records" description="This dataset has no rows yet." />}
            {records.length > 50 && <div className="mt-2 text-[11px] text-muted-foreground">Showing first 50 of {records.length} records.</div>}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><History className="h-4 w-4 text-primary" /> Import history</CardTitle><CardDescription>Transaction-safe import summaries</CardDescription></CardHeader>
        <CardContent className="overflow-x-auto">
          {history.length ? (
            <table className="w-full min-w-[700px] text-left text-xs">
              <thead className="border-b border-border bg-secondary/40 text-[10px] font-semibold uppercase text-muted-foreground"><tr><th className="px-3 py-2">When</th><th className="px-3 py-2">Dataset</th><th className="px-3 py-2">Mode</th><th className="px-3 py-2">File</th><th className="px-3 py-2 text-right">Imported</th><th className="px-3 py-2 text-right">Skipped</th><th className="px-3 py-2 text-right">Errors</th><th className="px-3 py-2">Status</th></tr></thead>
              <tbody className="divide-y divide-border">{history.map(h => (
                <tr key={h.id}><td className="px-3 py-2 text-muted-foreground">{h.created_at}</td><td className="px-3 py-2 font-medium capitalize">{h.dataset}</td><td className="px-3 py-2">{h.mode}</td><td className="px-3 py-2 max-w-[180px] truncate">{h.filename || '—'}</td><td className="px-3 py-2 text-right tabular-nums">{h.imported_rows}</td><td className="px-3 py-2 text-right tabular-nums">{h.skipped_rows}</td><td className="px-3 py-2 text-right tabular-nums">{h.error_count}</td><td className="px-3 py-2"><Badge className={h.status === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : h.status === 'partial' ? 'border-amber-200 bg-amber-50 text-amber-800' : 'border-rose-200 bg-rose-50 text-rose-700'}>{h.status}</Badge></td></tr>
              ))}</tbody>
            </table>
          ) : <div className="text-xs text-muted-foreground">No imports recorded yet.</div>}
        </CardContent>
      </Card>
    </div>
  );
}
