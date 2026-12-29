import type Database from 'better-sqlite3';
import { parseCsvText, requireColumns, toNumber, toInt, isValidDateString, normalizeDate, type CsvIssue } from '../utils/csv.js';

export type ImportMode = 'replace' | 'append';
export type DatasetName = 'products' | 'sales' | 'reviews' | 'returns';

export interface ImportResult {
  dataset: DatasetName;
  mode: ImportMode;
  filename: string | null;
  totalRows: number;
  importedRows: number;
  skippedRows: number;
  errors: CsvIssue[];
  warnings: string[];
}

const LIMIT_ERRORS = 200;

function pushError(errors: CsvIssue[], row: number, message: string) {
  if (errors.length < LIMIT_ERRORS) errors.push({ row, message });
}

function recordHistory(db: Database.Database, result: ImportResult) {
  db.prepare(`INSERT INTO import_history (dataset, mode, filename, total_rows, imported_rows, skipped_rows, error_count, errors_json, status)
    VALUES (@dataset, @mode, @filename, @totalRows, @importedRows, @skippedRows, @errorCount, @errorsJson, @status)`).run({
    dataset: result.dataset,
    mode: result.mode,
    filename: result.filename,
    totalRows: result.totalRows,
    importedRows: result.importedRows,
    skippedRows: result.skippedRows,
    errorCount: result.errors.length,
    errorsJson: JSON.stringify(result.errors.slice(0, 50)),
    status: result.errors.length > 0 && result.importedRows === 0 ? 'failed' : (result.errors.length > 0 ? 'partial' : 'success'),
  });
}

function getExistingProductIds(db: Database.Database): Set<string> {
  const rows = db.prepare('SELECT product_id FROM products').all() as { product_id: string }[];
  return new Set(rows.map(r => r.product_id));
}

export function importProducts(db: Database.Database, csvText: string, mode: ImportMode, filename: string | null): ImportResult {
  const { rows, errors: parseErrors } = parseCsvText(csvText);
  const errors: CsvIssue[] = [...parseErrors];
  const warnings: string[] = [];
  const required = ['product_id', 'product_name', 'category', 'unit_cost', 'selling_price', 'current_stock', 'reorder_level'];
  const missing = requireColumns(rows, required);
  if (missing.length) {
    missing.forEach(m => pushError(errors, 1, m));
    const result: ImportResult = { dataset: 'products', mode, filename, totalRows: rows.length, importedRows: 0, skippedRows: rows.length, errors, warnings };
    recordHistory(db, result);
    return result;
  }

  const seen = new Set<string>();
  const toInsert: any[] = [];
  rows.forEach((r, i) => {
    const rowNum = i + 2;
    const product_id = String(r.product_id || '').trim();
    const product_name = String(r.product_name || '').trim();
    const category = String(r.category || '').trim();
    const unit_cost = toNumber(r.unit_cost);
    const selling_price = toNumber(r.selling_price);
    const current_stock = toInt(r.current_stock);
    const reorder_level = toInt(r.reorder_level);
    const lead_time_days = r.lead_time_days?.trim() ? toInt(r.lead_time_days) : null;
    const monthly_holding_cost_per_unit = r.monthly_holding_cost_per_unit?.trim() ? toNumber(r.monthly_holding_cost_per_unit) : null;

    if (!product_id) { pushError(errors, rowNum, 'product_id is required'); return; }
    if (seen.has(product_id)) { pushError(errors, rowNum, `Duplicate product_id in file: ${product_id}`); return; }
    seen.add(product_id);
    if (!product_name) { pushError(errors, rowNum, 'product_name is required'); return; }
    if (!category) { pushError(errors, rowNum, 'category is required'); return; }
    if (unit_cost === null || unit_cost < 0) { pushError(errors, rowNum, 'unit_cost must be a non-negative number'); return; }
    if (selling_price === null || selling_price < 0) { pushError(errors, rowNum, 'selling_price must be a non-negative number'); return; }
    if (current_stock === null || current_stock < 0) { pushError(errors, rowNum, 'current_stock must be a non-negative integer'); return; }
    if (reorder_level === null || reorder_level < 0) { pushError(errors, rowNum, 'reorder_level must be a non-negative integer'); return; }
    if (r.lead_time_days?.trim() && (lead_time_days === null || lead_time_days < 0)) { pushError(errors, rowNum, 'lead_time_days must be a non-negative integer when provided'); return; }
    if (r.monthly_holding_cost_per_unit?.trim() && (monthly_holding_cost_per_unit === null || monthly_holding_cost_per_unit < 0)) { pushError(errors, rowNum, 'monthly_holding_cost_per_unit must be a non-negative number when provided'); return; }

    toInsert.push({ product_id, product_name, category, unit_cost, selling_price, current_stock, reorder_level, lead_time_days, monthly_holding_cost_per_unit });
  });

  const insert = db.prepare(`INSERT INTO products (product_id, product_name, category, unit_cost, selling_price, current_stock, reorder_level, lead_time_days, monthly_holding_cost_per_unit)
    VALUES (@product_id, @product_name, @category, @unit_cost, @selling_price, @current_stock, @reorder_level, @lead_time_days, @monthly_holding_cost_per_unit)`);
  const exists = db.prepare('SELECT 1 FROM products WHERE product_id = ?');

  let imported = 0;
  let skipped = 0;
  const tx = db.transaction(() => {
    if (mode === 'replace') {
      // clear dependent tables too to keep integrity
      db.exec('DELETE FROM returns; DELETE FROM reviews; DELETE FROM sales; DELETE FROM products;');
      warnings.push('Replace mode: existing products, sales, reviews, and returns were cleared to maintain data integrity.');
    }
    for (const row of toInsert) {
      if (mode === 'append' && exists.get(row.product_id)) {
        skipped++;
        continue;
      }
      insert.run(row);
      imported++;
    }
  });

  try {
    tx();
  } catch (e: any) {
    pushError(errors, 0, `Database error: ${e.message || String(e)}`);
  }

  const result: ImportResult = { dataset: 'products', mode, filename, totalRows: rows.length, importedRows: imported, skippedRows: rows.length - imported, errors, warnings };
  // adjust skipped to be accurate (includes validation failures and duplicates)
  result.skippedRows = rows.length - imported;
  recordHistory(db, result);
  return result;
}

export function importSales(db: Database.Database, csvText: string, mode: ImportMode, filename: string | null): ImportResult {
  const { rows, errors: parseErrors } = parseCsvText(csvText);
  const errors: CsvIssue[] = [...parseErrors];
  const warnings: string[] = [];
  const required = ['date', 'order_id', 'product_id', 'quantity'];
  const missing = requireColumns(rows, required);
  if (missing.length) {
    missing.forEach(m => pushError(errors, 1, m));
    const result: ImportResult = { dataset: 'sales', mode, filename, totalRows: rows.length, importedRows: 0, skippedRows: rows.length, errors, warnings };
    recordHistory(db, result);
    return result;
  }

  const productPriceById = new Map((db.prepare('SELECT product_id, selling_price FROM products').all() as { product_id: string; selling_price: number }[]).map(r => [r.product_id, r.selling_price]));
  if (productPriceById.size === 0) {
    pushError(errors, 1, 'No products found. Import Products.csv before Sales.csv.');
    const result: ImportResult = { dataset: 'sales', mode, filename, totalRows: rows.length, importedRows: 0, skippedRows: rows.length, errors, warnings };
    recordHistory(db, result);
    return result;
  }

  const toInsert: any[] = [];
  rows.forEach((r, i) => {
    const rowNum = i + 2;
    const date = String(r.date || '').trim();
    const order_id = String(r.order_id || '').trim();
    const product_id = String(r.product_id || '').trim();
    const quantity = toInt(r.quantity);
    const unit_price = r.unit_price?.trim() ? toNumber(r.unit_price) : null;
    const discount_amount = r.discount_amount?.trim() ? toNumber(r.discount_amount) : 0;

    if (!isValidDateString(date)) { pushError(errors, rowNum, 'date must be a valid date (YYYY-MM-DD)'); return; }
    if (!order_id) { pushError(errors, rowNum, 'order_id is required'); return; }
    if (!product_id) { pushError(errors, rowNum, 'product_id is required'); return; }
    if (!productPriceById.has(product_id)) { pushError(errors, rowNum, `Unknown product_id: ${product_id}`); return; }
    if (quantity === null || quantity <= 0) { pushError(errors, rowNum, 'quantity must be a positive integer'); return; }
    if (r.unit_price?.trim() && (unit_price === null || unit_price < 0)) { pushError(errors, rowNum, 'unit_price must be a non-negative number when provided'); return; }
    if (discount_amount === null || discount_amount < 0) { pushError(errors, rowNum, 'discount_amount must be a non-negative number'); return; }

    // if unit_price is missing, use the product's selling_price
    const effectiveUnitPrice = unit_price ?? productPriceById.get(product_id)!;
    toInsert.push({ date: normalizeDate(date), order_id, product_id, quantity, unit_price: effectiveUnitPrice, discount_amount: discount_amount ?? 0 });
  });

  const insert = db.prepare(`INSERT OR IGNORE INTO sales (date, order_id, product_id, quantity, unit_price, discount_amount)
    VALUES (@date, @order_id, @product_id, @quantity, @unit_price, @discount_amount)`);
  let imported = 0;
  const tx = db.transaction(() => {
    if (mode === 'replace') {
      db.exec('DELETE FROM sales;');
      warnings.push('Replace mode: existing sales were cleared.');
    }
    for (const row of toInsert) {
      const info = insert.run(row);
      if (info.changes > 0) imported++;
      else { /* duplicate ignored in append/replace */ }
    }
  });

  try { tx(); } catch (e: any) { pushError(errors, 0, `Database error: ${e.message || String(e)}`); }

  const result: ImportResult = { dataset: 'sales', mode, filename, totalRows: rows.length, importedRows: imported, skippedRows: rows.length - imported, errors, warnings };
  recordHistory(db, result);
  return result;
}

export function importReviews(db: Database.Database, csvText: string, mode: ImportMode, filename: string | null): ImportResult {
  const { rows, errors: parseErrors } = parseCsvText(csvText);
  const errors: CsvIssue[] = [...parseErrors];
  const warnings: string[] = [];
  const required = ['review_id', 'product_id', 'review_date', 'rating', 'review_text'];
  const missing = requireColumns(rows, required);
  if (missing.length) {
    missing.forEach(m => pushError(errors, 1, m));
    const result: ImportResult = { dataset: 'reviews', mode, filename, totalRows: rows.length, importedRows: 0, skippedRows: rows.length, errors, warnings };
    recordHistory(db, result);
    return result;
  }

  const productIds = getExistingProductIds(db);
  if (productIds.size === 0) {
    pushError(errors, 1, 'No products found. Import Products.csv before Reviews.csv.');
    const result: ImportResult = { dataset: 'reviews', mode, filename, totalRows: rows.length, importedRows: 0, skippedRows: rows.length, errors, warnings };
    recordHistory(db, result);
    return result;
  }

  const seen = new Set<string>();
  const toInsert: any[] = [];
  rows.forEach((r, i) => {
    const rowNum = i + 2;
    const review_id = String(r.review_id || '').trim();
    const product_id = String(r.product_id || '').trim();
    const review_date = String(r.review_date || '').trim();
    const rating = toInt(r.rating);
    const review_text = String(r.review_text || '').trim();
    const verified_purchase = r.verified_purchase?.trim()
      ? (['1', 'true', 'yes', 'y'].includes(r.verified_purchase.trim().toLowerCase()) ? 1 : (['0', 'false', 'no', 'n'].includes(r.verified_purchase.trim().toLowerCase()) ? 0 : null))
      : null;

    if (!review_id) { pushError(errors, rowNum, 'review_id is required'); return; }
    if (seen.has(review_id)) { pushError(errors, rowNum, `Duplicate review_id in file: ${review_id}`); return; }
    seen.add(review_id);
    if (!product_id) { pushError(errors, rowNum, 'product_id is required'); return; }
    if (!productIds.has(product_id)) { pushError(errors, rowNum, `Unknown product_id: ${product_id}`); return; }
    if (!isValidDateString(review_date)) { pushError(errors, rowNum, 'review_date must be a valid date (YYYY-MM-DD)'); return; }
    if (rating === null || rating < 1 || rating > 5) { pushError(errors, rowNum, 'rating must be an integer between 1 and 5'); return; }
    if (!review_text) { pushError(errors, rowNum, 'review_text is required'); return; }
    if (r.verified_purchase?.trim() && verified_purchase === null) { pushError(errors, rowNum, 'verified_purchase must be true/false/1/0 when provided'); return; }

    // initial sentiment from rating (backend rule) - Groq can refine later
    const sentiment = rating <= 2 ? 'negative' : rating === 3 ? 'neutral' : 'positive';
    toInsert.push({ review_id, product_id, review_date: normalizeDate(review_date), rating, review_text, verified_purchase, sentiment });
  });

  const insert = db.prepare(`INSERT INTO reviews (review_id, product_id, review_date, rating, review_text, verified_purchase, sentiment)
    VALUES (@review_id, @product_id, @review_date, @rating, @review_text, @verified_purchase, @sentiment)`);
  const exists = db.prepare('SELECT 1 FROM reviews WHERE review_id = ?');
  let imported = 0;
  const tx = db.transaction(() => {
    if (mode === 'replace') {
      db.exec('DELETE FROM reviews;');
      warnings.push('Replace mode: existing reviews were cleared.');
    }
    for (const row of toInsert) {
      if (mode === 'append' && exists.get(row.review_id)) continue;
      try { insert.run(row); imported++; } catch { /* skip dup */ }
    }
  });
  try { tx(); } catch (e: any) { pushError(errors, 0, `Database error: ${e.message || String(e)}`); }

  const result: ImportResult = { dataset: 'reviews', mode, filename, totalRows: rows.length, importedRows: imported, skippedRows: rows.length - imported, errors, warnings };
  recordHistory(db, result);
  return result;
}

export function importReturns(db: Database.Database, csvText: string, mode: ImportMode, filename: string | null): ImportResult {
  const { rows, errors: parseErrors } = parseCsvText(csvText);
  const errors: CsvIssue[] = [...parseErrors];
  const warnings: string[] = [];
  const required = ['return_id', 'product_id', 'return_date', 'quantity', 'refund_amount'];
  const missing = requireColumns(rows, required);
  if (missing.length) {
    missing.forEach(m => pushError(errors, 1, m));
    const result: ImportResult = { dataset: 'returns', mode, filename, totalRows: rows.length, importedRows: 0, skippedRows: rows.length, errors, warnings };
    recordHistory(db, result);
    return result;
  }

  const productIds = getExistingProductIds(db);
  if (productIds.size === 0) {
    pushError(errors, 1, 'No products found. Import Products.csv before Returns.csv.');
    const result: ImportResult = { dataset: 'returns', mode, filename, totalRows: rows.length, importedRows: 0, skippedRows: rows.length, errors, warnings };
    recordHistory(db, result);
    return result;
  }

  const seen = new Set<string>();
  const toInsert: any[] = [];
  rows.forEach((r, i) => {
    const rowNum = i + 2;
    const return_id = String(r.return_id || '').trim();
    const product_id = String(r.product_id || '').trim();
    const return_date = String(r.return_date || '').trim();
    const quantity = toInt(r.quantity);
    const refund_amount = toNumber(r.refund_amount);
    const order_id = r.order_id?.trim() ? String(r.order_id).trim() : null;
    const return_reason = r.return_reason?.trim() ? String(r.return_reason).trim() : null;

    if (!return_id) { pushError(errors, rowNum, 'return_id is required'); return; }
    if (seen.has(return_id)) { pushError(errors, rowNum, `Duplicate return_id in file: ${return_id}`); return; }
    seen.add(return_id);
    if (!product_id) { pushError(errors, rowNum, 'product_id is required'); return; }
    if (!productIds.has(product_id)) { pushError(errors, rowNum, `Unknown product_id: ${product_id}`); return; }
    if (!isValidDateString(return_date)) { pushError(errors, rowNum, 'return_date must be a valid date (YYYY-MM-DD)'); return; }
    if (quantity === null || quantity <= 0) { pushError(errors, rowNum, 'quantity must be a positive integer'); return; }
    if (refund_amount === null || refund_amount < 0) { pushError(errors, rowNum, 'refund_amount must be a non-negative number'); return; }

    toInsert.push({ return_id, product_id, return_date: normalizeDate(return_date), quantity, refund_amount, order_id, return_reason });
  });

  const insert = db.prepare(`INSERT INTO returns (return_id, product_id, return_date, quantity, refund_amount, order_id, return_reason)
    VALUES (@return_id, @product_id, @return_date, @quantity, @refund_amount, @order_id, @return_reason)`);
  const exists = db.prepare('SELECT 1 FROM returns WHERE return_id = ?');
  let imported = 0;
  const tx = db.transaction(() => {
    if (mode === 'replace') {
      db.exec('DELETE FROM returns;');
      warnings.push('Replace mode: existing returns were cleared.');
    }
    for (const row of toInsert) {
      if (mode === 'append' && exists.get(row.return_id)) continue;
      try { insert.run(row); imported++; } catch { /* dup */ }
    }
  });
  try { tx(); } catch (e: any) { pushError(errors, 0, `Database error: ${e.message || String(e)}`); }

  const result: ImportResult = { dataset: 'returns', mode, filename, totalRows: rows.length, importedRows: imported, skippedRows: rows.length - imported, errors, warnings };
  recordHistory(db, result);
  return result;
}

export function getImportHistory(db: Database.Database) {
  return db.prepare(`SELECT id, dataset, mode, filename, total_rows, imported_rows, skipped_rows, error_count, status, created_at
    FROM import_history ORDER BY id DESC LIMIT 50`).all();
}

export function clearAllData(db: Database.Database) {
  const tx = db.transaction(() => {
    db.exec('DELETE FROM ai_insight_cache; DELETE FROM returns; DELETE FROM reviews; DELETE FROM sales; DELETE FROM products; DELETE FROM import_history;');
    db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('is_demo_data', 'false')").run();
  });
  tx();
}
