import { useState, useRef, useEffect } from 'react';
import { MessageSquareText, Send, X, Sparkles, AlertCircle, Loader2 } from 'lucide-react';
import { apiPost } from '@/lib/api';
import { Button } from '@/components/ui/primitives';
import { cn } from '@/lib/utils';

interface Msg { role: 'user' | 'assistant'; text: string; factsUsed?: string[]; interpretation?: string; insufficient?: string | null; error?: boolean }

const SUGGESTIONS = [
  'Which products need immediate attention?',
  'Which products have the best gross margins?',
  'What are the most common customer complaints?',
  'Which products should I investigate before restocking?',
];

export function AskProdGuide({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [messages, setMessages] = useState<Msg[]>([]);
  const [question, setQuestion] = useState('');
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages, loading]);

  async function ask(q: string) {
    const trimmed = q.trim();
    if (!trimmed || loading) return;
    setQuestion('');
    setMessages(prev => [...prev, { role: 'user', text: trimmed }]);
    setLoading(true);
    try {
      const res = await apiPost<{ answer: string; factsUsed: string[]; interpretation: string; insufficientEvidenceNote: string | null; generatedByGroq: boolean }>('/ai/assistant', { question: trimmed });
      setMessages(prev => [...prev, { role: 'assistant', text: res.answer, factsUsed: res.factsUsed, interpretation: res.interpretation, insufficient: res.insufficientEvidenceNote }]);
    } catch (e: any) {
      setMessages(prev => [...prev, { role: 'assistant', text: e.message || 'Assistant unavailable.', error: true }]);
    } finally { setLoading(false); }
  }

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 backdrop-blur-[1px]" onClick={onClose}>
      <div className="flex h-full w-full max-w-md flex-col border-l border-border bg-background shadow-2xl" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-border bg-card px-5 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary"><Sparkles className="h-4 w-4" /></div>
            <div>
              <h2 className="text-sm font-semibold text-foreground">Ask ProdGuide</h2>
              <p className="text-[11px] text-muted-foreground">Answers grounded in your imported data</p>
            </div>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} aria-label="Close assistant"><X className="h-4 w-4" /></Button>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-4 space-y-4">
          {messages.length === 0 ? (
            <div className="space-y-4">
              <div className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
                Ask about decisions, margins, complaints, returns, or restocking. ProdGuide only uses calculated evidence from your dataset and states when data is insufficient.
              </div>
              <div>
                <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Suggested questions</div>
                <div className="space-y-2">
                  {SUGGESTIONS.map(s => (
                    <button key={s} onClick={() => ask(s)} className="w-full rounded-lg border border-border bg-card px-3 py-2 text-left text-xs text-foreground hover:border-primary/40 hover:bg-secondary/50">
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : messages.map((m, i) => (
            <div key={i} className={cn('flex flex-col', m.role === 'user' ? 'items-end' : 'items-start')}>
              <div className={cn('max-w-[90%] rounded-xl px-3.5 py-2.5 text-xs leading-relaxed',
                m.role === 'user' ? 'bg-primary text-primary-foreground' : m.error ? 'border border-rose-200 bg-rose-50 text-rose-800' : 'border border-border bg-card text-foreground')}>
                {m.text}
              </div>
              {m.role === 'assistant' && !m.error && (
                <div className="mt-1.5 max-w-[95%] space-y-1.5 text-[11px] text-muted-foreground">
                  {m.factsUsed && m.factsUsed.length > 0 && (
                    <div className="rounded-lg border border-border bg-secondary/40 px-2.5 py-2">
                      <div className="font-semibold text-foreground">Calculated facts used</div>
                      <ul className="mt-1 list-disc pl-4 space-y-0.5">{m.factsUsed.map((f, j) => <li key={j}>{f}</li>)}</ul>
                    </div>
                  )}
                  {m.interpretation && <div><span className="font-semibold text-foreground">Interpretation: </span>{m.interpretation}</div>}
                  {m.insufficient && <div className="flex items-start gap-1 text-amber-700"><AlertCircle className="mt-0.5 h-3 w-3 shrink-0" /> {m.insufficient}</div>}
                </div>
              )}
            </div>
          ))}
          {loading && <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Using calculated evidence… usually a few seconds</div>}
          <div ref={endRef} />
        </div>

        <form onSubmit={e => { e.preventDefault(); ask(question); }} className="flex items-center gap-2 border-t border-border bg-card p-3">
          <input value={question} onChange={e => setQuestion(e.target.value)} placeholder="Ask about your products…" className="h-9 flex-1 rounded-lg border border-input bg-background px-3 text-xs focus:outline-none focus:ring-2 focus:ring-ring" maxLength={600} />
          <Button type="submit" size="icon" disabled={loading || !question.trim()} aria-label="Send"><Send className="h-4 w-4" /></Button>
        </form>
      </div>
    </div>
  );
}
