import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { MessageSquareQuote, Sparkles, Loader2, Info, AlertCircle, Star } from 'lucide-react';
import { ResponsiveContainer, PieChart, Pie, Cell, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import { useApi } from '@/hooks/useApi';
import { apiPost } from '@/lib/api';
import { Card, CardHeader, CardTitle, CardDescription, CardContent, Button, Select, Input, Badge, Skeleton, EmptyState } from '@/components/ui/primitives';
import { ChartTooltip } from '@/components/shared';
import { formatDate, cn } from '@/lib/utils';

interface ReviewsAnalytics {
  totalReviews: number;
  avgRating: number | null;
  sentimentCounts: { positive: number; neutral: number; negative: number };
  sentimentPct: { positive: number; neutral: number; negative: number };
  ratingDistribution: { star: number; count: number }[];
  complaintThemes: { theme: string; count: number }[];
  themeTagsAvailable: boolean;
  themeTaggedCount: number;
  reviews: any[];
  products: { product_id: string; product_name: string; reviewCount: number; avgRating: number | null; negativeShare: number }[];
  groqStatus: { configured: boolean; model: string; reviewTagsGenerated: number; reviewsPendingTags: number };
}

export function CustomerInsights() {
  const [product, setProduct] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [tagging, setTagging] = useState(false);
  const [tagMsg, setTagMsg] = useState<string | null>(null);

  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (product !== 'all') p.set('product_id', product);
    if (from) p.set('from', from);
    if (to) p.set('to', to);
    return p.toString() ? `?${p.toString()}` : '';
  }, [product, from, to]);

  const { data, loading, error, reload } = useApi<ReviewsAnalytics>(`/reviews/analytics${query}`);

  async function runTagging() {
    setTagging(true); setTagMsg(null);
    let totalTagged = 0;
    try {
      for (let batch = 0; batch < 50; batch++) {
        const res = await apiPost<{ tagged: number; remaining: number }>('/ai/tag-reviews', {});
        totalTagged += res.tagged;
        setTagMsg(`Tagged ${totalTagged} review(s). ${res.remaining} remaining.`);
        if (res.remaining === 0 || res.tagged === 0) break;
      }
      reload();
    } catch (e: any) { setTagMsg(e.message || 'Unable to tag reviews'); }
    finally { setTagging(false); }
  }

  if (loading) return <div className="space-y-4"><Skeleton className="h-10 w-64" /><Skeleton className="h-60" /><Skeleton className="h-60" /></div>;
  if (error || !data) return <EmptyState title="Could not load customer insights" description={error || ''} action={<Button onClick={reload}>Retry</Button>} />;

  const sentimentData = [
    { name: 'Positive', value: data.sentimentCounts.positive, color: '#059669' },
    { name: 'Neutral', value: data.sentimentCounts.neutral, color: '#94a3b8' },
    { name: 'Negative', value: data.sentimentCounts.negative, color: '#e11d48' },
  ].filter(s => s.value > 0);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-bold tracking-tight">Customer Insights</h1><p className="mt-1 text-sm text-muted-foreground">Review sentiment, ratings, and complaint themes derived from actual reviews.</p></div>
        <Button variant="outline" size="sm" onClick={runTagging} disabled={tagging || !data.groqStatus.configured || data.groqStatus.reviewsPendingTags === 0} className="gap-1.5">
          {tagging ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
          Analyse review themes
        </Button>
      </div>

      {tagMsg && <div className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-900"><Info className="h-4 w-4 shrink-0" />{tagMsg}</div>}
      {!data.groqStatus.configured && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"><Info className="h-4 w-4 shrink-0" /> Groq is not configured. Sentiment and rating breakdowns still work from star ratings; complaint theme counts are unavailable until GROQ_API_KEY is set and reviews are tagged.</div>
      )}

      {/* Filters */}
      <Card className="p-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <Select value={product} onChange={e => setProduct(e.target.value)} aria-label="Filter by product">
            <option value="all">All products</option>
            {data.products.map(p => <option key={p.product_id} value={p.product_id}>{p.product_name}</option>)}
          </Select>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">From <Input type="date" className="w-36" value={from} onChange={e => setFrom(e.target.value)} /></div>
          <div className="flex items-center gap-1.5 text-xs text-muted-foreground">To <Input type="date" className="w-36" value={to} onChange={e => setTo(e.target.value)} /></div>
          <Button variant="ghost" size="sm" onClick={() => { setProduct('all'); setFrom(''); setTo(''); }}>Clear filters</Button>
          <span className="ml-auto text-xs text-muted-foreground">{data.totalReviews} reviews · avg {data.avgRating === null ? '—' : `${data.avgRating.toFixed(2)} / 5`}</span>
        </div>
      </Card>

      {data.totalReviews === 0 ? (
        <EmptyState icon={<MessageSquareQuote className="h-5 w-5" />} title="No reviews match these filters" description={data.products.length === 0 ? 'Import Reviews.csv to see customer sentiment and excerpts.' : 'Try widening the date range or selecting another product.'} action={data.products.length === 0 ? <Link to="/data"><Button>Import Reviews.csv</Button></Link> : undefined} />
      ) : (
        <>
          <div className="grid gap-5 md:grid-cols-2">
            <Card>
              <CardHeader><CardTitle>Review sentiment distribution</CardTitle><CardDescription>1–2★ negative · 3★ neutral · 4–5★ positive</CardDescription></CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={sentimentData} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={55} outerRadius={82} paddingAngle={3}>
                      {sentimentData.map(s => <Cell key={s.name} fill={s.color} />)}
                    </Pie>
                    <Tooltip content={<ChartTooltip />} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                  </PieChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
            <Card>
              <CardHeader><CardTitle>Rating distribution</CardTitle><CardDescription>Count of reviews per star rating</CardDescription></CardHeader>
              <CardContent className="h-64">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.ratingDistribution} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="star" tick={{ fontSize: 11, fill: '#64748b' }} tickFormatter={v => `${v}★`} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                    <Tooltip content={<ChartTooltip />} />
                    <Bar dataKey="count" name="Reviews" fill="#0f766e" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader><CardTitle>Most common complaint themes</CardTitle><CardDescription>Counts computed by the backend from Groq review tags (tagged once per review)</CardDescription></CardHeader>
            <CardContent>
              {data.themeTagsAvailable ? (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {data.complaintThemes.map(t => (
                    <div key={t.theme} className="flex items-center justify-between rounded-lg border border-rose-200/70 bg-rose-50/50 px-3 py-2 text-xs">
                      <span className="font-medium text-rose-900">{t.theme}</span>
                      <Badge className="border-rose-200 bg-white text-rose-700">{t.count} reviews</Badge>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="flex items-center gap-2 rounded-lg border border-dashed border-border bg-secondary/30 px-4 py-3 text-xs text-muted-foreground"><AlertCircle className="h-4 w-4 shrink-0" /> Complaint theme counts unavailable — Groq review tagging has not been run. Configure GROQ_API_KEY and click "Analyse review themes".</div>
              )}
              <div className="mt-3 text-[11px] text-muted-foreground">{data.themeTaggedCount} of {data.totalReviews} reviews have AI-generated tags stored.</div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader><CardTitle>Review excerpts</CardTitle><CardDescription>Actual review text from your dataset</CardDescription></CardHeader>
            <CardContent className="space-y-2">
              {data.reviews.slice(0, 30).map(r => (
                <div key={r.review_id} className="rounded-lg border border-border p-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                    <div className="flex items-center gap-2">
                      <Link to={`/products/${encodeURIComponent(r.product_id)}`} className="font-semibold text-foreground hover:text-primary">{r.product_name}</Link>
                      <span className="flex items-center gap-0.5 text-amber-600"><Star className="h-3 w-3 fill-current" />{r.rating}/5</span>
                      {r.complaint_theme && <Badge className="border-rose-200 bg-rose-50 text-rose-700">{r.complaint_theme}</Badge>}
                    </div>
                    <span>{formatDate(r.review_date)}</span>
                  </div>
                  <p className="mt-1.5 text-foreground">“{r.review_text}”</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
