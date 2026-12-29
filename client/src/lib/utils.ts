import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatINR(n: number | null | undefined, compact = false): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  if (compact && Math.abs(n) >= 100000) {
    return `₹${(n / 100000).toFixed(2)}L`;
  }
  if (compact && Math.abs(n) >= 1000) {
    return `₹${(n / 1000).toFixed(1)}k`;
  }
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
}

export function formatNumber(n: number | null | undefined, digits = 0): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('en-IN', { maximumFractionDigits: digits }).format(n);
}

export function formatPct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || !Number.isFinite(n)) return '—';
  return `${n.toFixed(digits)}%`;
}

export function formatDate(d: string | null | undefined): string {
  if (!d) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).format(new Date(d + 'T00:00:00Z'));
  } catch { return d; }
}

export const DECISION_META = {
  IMPROVE: { label: 'IMPROVE', short: 'Improve', color: 'bg-rose-50 text-rose-700 border-rose-200', dot: 'bg-rose-500', chart: '#e11d48', description: 'Investigate quality or customer dissatisfaction' },
  REVIEW_FOR_DISCONTINUATION: { label: 'REVIEW FOR DISCONTINUATION', short: 'Review Discontinuation', color: 'bg-amber-50 text-amber-800 border-amber-200', dot: 'bg-amber-500', chart: '#d97706', description: 'Human review of weak, costly performance' },
  RESTOCK: { label: 'RESTOCK', short: 'Restock', color: 'bg-sky-50 text-sky-700 border-sky-200', dot: 'bg-sky-500', chart: '#0284c7', description: 'Healthy demand, low stock cover' },
  MONITOR: { label: 'MONITOR', short: 'Monitor', color: 'bg-violet-50 text-violet-700 border-violet-200', dot: 'bg-violet-500', chart: '#7c3aed', description: 'Mixed, changing, or limited evidence' },
  MAINTAIN: { label: 'MAINTAIN', short: 'Maintain', color: 'bg-emerald-50 text-emerald-700 border-emerald-200', dot: 'bg-emerald-500', chart: '#059669', description: 'Healthy, no immediate action' },
} as const;

export type DecisionKey = keyof typeof DECISION_META;

export const EVIDENCE_META = {
  High: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  Medium: 'bg-amber-50 text-amber-700 border-amber-200',
  Low: 'bg-slate-100 text-slate-600 border-slate-200',
} as const;
