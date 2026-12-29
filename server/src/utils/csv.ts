import Papa from 'papaparse';
import { z } from 'zod';

export type CsvIssue = { row: number; message: string };

export function parseCsvText(text: string): { rows: Record<string, string>[]; errors: CsvIssue[] } {
  const result = Papa.parse<Record<string, string>>(text, {
    header: true,
    skipEmptyLines: true,
    transformHeader: (h) => h.trim().toLowerCase().replace(/\s+/g, '_'),
    transform: (v) => (typeof v === 'string' ? v.trim() : v),
  });
  const errors: CsvIssue[] = result.errors.map(e => ({
    row: (e.row ?? 0) + 2, // +1 for header, +1 for 1-based
    message: e.message,
  }));
  // drop rows that are entirely empty
  const rows = (result.data || []).filter(row => Object.values(row).some(v => String(v ?? '').trim() !== ''));
  return { rows, errors };
}

export function requireColumns(rows: Record<string, string>[], required: string[]): string[] {
  if (rows.length === 0) return required.length ? [`CSV has no data rows. Required columns: ${required.join(', ')}`] : [];
  const present = new Set(Object.keys(rows[0]).map(k => k.toLowerCase()));
  return required.filter(c => !present.has(c.toLowerCase())).map(c => `Missing required column: ${c}`);
}

export function toNumber(value: string | undefined | null): number | null {
  if (value === undefined || value === null) return null;
  const s = String(value).trim();
  if (s === '') return null;
  const cleaned = s.replace(/[₹,\s]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

export function toInt(value: string | undefined | null): number | null {
  const n = toNumber(value);
  if (n === null) return null;
  if (!Number.isInteger(n)) return null;
  return n;
}

export function isValidDateString(value: string | undefined | null): boolean {
  if (!value) return false;
  const s = String(value).trim();
  // Accept YYYY-MM-DD or ISO-ish
  if (!/^\d{4}-\d{2}-\d{2}/.test(s)) return false;
  const d = new Date(s);
  return !Number.isNaN(d.getTime());
}

export function normalizeDate(value: string): string {
  // store as YYYY-MM-DD
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}
