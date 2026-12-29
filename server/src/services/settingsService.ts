import type Database from 'better-sqlite3';
import type { AppSettings } from '../types/index.js';

export const DEFAULT_SETTINGS: AppSettings = {
  target_stock_coverage_days: 30,
  recent_period_days: 30,
  comparison_period_days: 30,
  default_lead_time_days: 7,
  min_sales_for_analysis: 5,
  restock_coverage_buffer_days: 7,
  negative_review_threshold: 0.25,
  return_rate_threshold: 0.10,
  min_margin_for_restock: 0.10,
  discontinuation_min_days: 45,
  discontinued_max_avg_daily_sales: 0.5,
  assume_returns_unsellable: true,
};

export function getSettings(db: Database.Database): AppSettings {
  const rows = db.prepare('SELECT key, value FROM app_settings').all() as { key: string; value: string }[];
  const map = new Map(rows.map(r => [r.key, r.value]));
  const out: any = { ...DEFAULT_SETTINGS };
  for (const key of Object.keys(DEFAULT_SETTINGS) as (keyof AppSettings)[]) {
    const raw = map.get(key);
    if (raw === undefined) continue;
    const def = DEFAULT_SETTINGS[key];
    if (typeof def === 'boolean') out[key] = raw === 'true';
    else if (typeof def === 'number') {
      const n = Number(raw);
      if (!Number.isNaN(n)) out[key] = n;
    } else out[key] = raw;
  }
  return out as AppSettings;
}

export function updateSettings(db: Database.Database, patch: Partial<AppSettings>): AppSettings {
  const current = getSettings(db);
  const merged = { ...current, ...patch };
  const stmt = db.prepare(`
    INSERT INTO app_settings (key, value, updated_at) VALUES (@key, @value, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `);
  const tx = db.transaction((entries: [string, unknown][]) => {
    for (const [key, value] of entries) {
      stmt.run({ key, value: String(value) });
    }
  });
  const entries = (Object.keys(patch) as (keyof AppSettings)[])
    .filter(k => k in DEFAULT_SETTINGS)
    .map(k => [k, merged[k]] as [string, unknown]);
  tx(entries);
  return getSettings(db);
}

export function getSetting(db: Database.Database, key: keyof AppSettings): AppSettings[keyof AppSettings] {
  return getSettings(db)[key];
}
