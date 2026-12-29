import type Database from 'better-sqlite3';
import { format, subDays } from 'date-fns';
import { clearAllData } from './importService.js';

// deterministic pseudo-random generator so demo results are reproducible
function mulberry32(seed: number) {
  return function () {
    let t = seed += 0x6D2B79F5;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

const PRODUCTS = [
  { id: 'P001', name: 'Wireless Headphones Pro', category: 'Audio', cost: 1450, price: 2799, stock: 38, reorder: 60, lead: 10, holding: 12 },
  { id: 'P002', name: 'USB-C Fast Charger 65W', category: 'Accessories', cost: 320, price: 899, stock: 45, reorder: 70, lead: 7, holding: 4 },
  { id: 'P003', name: 'Mechanical Keyboard Compact', category: 'Peripherals', cost: 2100, price: 4299, stock: 34, reorder: 35, lead: 14, holding: 18 },
  { id: 'P004', name: 'Smart Fitness Band', category: 'Wearables', cost: 1150, price: 2499, stock: 140, reorder: 40, lead: 7, holding: 10 },
  { id: 'P005', name: 'Portable Bluetooth Speaker', category: 'Audio', cost: 980, price: 2199, stock: 130, reorder: 40, lead: 9, holding: 9 },
  { id: 'P006', name: 'Ergonomic Laptop Stand', category: 'Workspace', cost: 620, price: 1599, stock: 90, reorder: 35, lead: 8, holding: 7 },
  { id: 'P007', name: 'Noise-Cancelling Earbuds', category: 'Audio', cost: 1650, price: 3499, stock: 95, reorder: 45, lead: 12, holding: 14 },
  { id: 'P008', name: 'USB-C Braided Cable 2m', category: 'Accessories', cost: 90, price: 299, stock: 420, reorder: 120, lead: 5, holding: 1.5 },
  { id: 'P009', name: 'Desk LED Lamp', category: 'Workspace', cost: 1550, price: 1899, stock: 18, reorder: 30, lead: 10, holding: 120 },
  { id: 'P010', name: 'Wireless Mouse Silent', category: 'Peripherals', cost: 410, price: 1099, stock: 85, reorder: 35, lead: 7, holding: 5 },
  { id: 'P011', name: 'Smart Plug 16A', category: 'Smart Home', cost: 1020, price: 1199, stock: 260, reorder: 40, lead: 6, holding: 35 },
  { id: 'P012', name: 'Tablet Sleeve 11-inch', category: 'Accessories', cost: 340, price: 899, stock: 55, reorder: 25, lead: 7, holding: 4 },
];

// base units/day at midpoint of the 120-day window
const PROFILES: Record<string, { base: number; trend: number }> = {
  P001: { base: 6.0, trend: 0.12 },
  P002: { base: 5.2, trend: 0.22 },
  P003: { base: 0.8, trend: 0.05 },
  P004: { base: 3.0, trend: -0.70 }, // strong decline
  P005: { base: 2.4, trend: 0.05 },
  P006: { base: 0.9, trend: 0.04 },
  P007: { base: 3.4, trend: 0.10 },
  P008: { base: 8.5, trend: 0.08 },
  P009: { base: 0.30, trend: -0.15 },
  P010: { base: 2.0, trend: 0.02 },
  P011: { base: 0.25, trend: -0.10 },
  P012: { base: 0.04, trend: 0 }, // insufficient evidence
};

// Bundle pairs generate shared order_ids (purchase association, not causation)
const BUNDLES = [
  ['P002', 'P008'],
  ['P003', 'P010'],
  ['P001', 'P002'],
  ['P005', 'P008'],
  ['P007', 'P008'],
  ['P009', 'P008'],
  ['P011', 'P008'],
  ['P006', 'P010'],
];

const NEGATIVE_TEXT: Record<string, { theme: string; texts: string[] }[]> = {
  P001: [
    { theme: 'Battery life', texts: [
      'Battery drains quickly, barely lasts 3 hours on a full charge.',
      'The battery performance is disappointing for this price.',
      'Charging takes forever and battery drops fast even on standby.',
      'Battery died within a month of regular use.',
    ]},
    { theme: 'Build quality', texts: [
      'Headband creaks and feels flimsy after a few weeks.',
      'Ear cushions started peeling off way too soon.',
    ]},
  ],
  P004: [
    { theme: 'Tracking accuracy', texts: [
      'Step and sleep tracking are inaccurate compared to my phone.',
      'GPS readings jump around during runs.',
    ]},
  ],
  P007: [
    { theme: 'Connectivity', texts: [
      'Earbuds disconnect randomly during calls.',
      'Pairing with my phone is unreliable.',
    ]},
    { theme: 'Fit & comfort', texts: [
      'Tips hurt after 30 minutes of use.',
      'They fall out easily while walking.',
    ]},
  ],
  P009: [{ theme: 'Light output', texts: ['The light is dimmer than expected for a desk lamp.', 'Color temperature is not what was advertised.'] }],
  P011: [{ theme: 'Setup difficulty', texts: ['Setup took several attempts to connect to Wi-Fi.', 'App is confusing to configure.'] }],
};

const GENERIC_NEGATIVE = [
  'Arrived later than expected and packaging was dented.',
  'Not quite as described in the listing.',
  'Stopped working after a short period of use.',
];

const POSITIVE_TEXT: Record<string, string[]> = {
  P001: ['Great sound quality and comfortable for long calls.', 'Good value for the audio quality.'],
  P002: ['Charges my laptop fast and stays cool.', 'Compact and reliable charger.'],
  P003: ['Crisp keys and solid build, great for coding.', 'Very satisfying typing feel.'],
  P004: ['Battery lasts a week and the app is clean.', 'Good fitness tracker for daily use.'],
  P005: ['Rich bass and pairs quickly.', 'Perfect for small get-togethers.'],
  P006: ['Sturdy stand, improves my posture.', 'Folds flat and looks premium.'],
  P007: ['Good active noise cancellation for the price.', 'Clear call quality.'],
  P008: ['Durable cable, has lasted months.', 'Fast charging and no fraying.'],
  P009: ['Nice warm light and sleek design.', 'Good desk lamp for reading.'],
  P010: ['Silent clicks and accurate tracking.', 'Comfortable for long workdays.'],
  P011: ['Easy setup and works with voice assistants.', 'Reliable smart plug.'],
  P012: ['Fits snugly and protects my tablet.', 'Good quality fabric.'],
};

const RETURN_REASONS: Record<string, string[]> = {
  P001: ['Battery issue', 'Defective on arrival', 'Not as described'],
  P007: ['Connectivity issue', 'Fit/comfort issue', 'Defective on arrival'],
  P004: ['Sync problem', 'Not as described', 'Changed mind'],
  P009: ['Changed mind', 'Not as described'],
  P011: ['Changed mind', 'Wrong item ordered'],
};
const GENERIC_RETURN_REASONS = ['Changed mind', 'Damaged in transit', 'Wrong item ordered', 'Not as described'];

export function seedDemoData(db: Database.Database) {
  const rand = mulberry32(20261229);
  const anchor = new Date();
  const days = 120;
  const dateAt = (daysAgo: number) => format(subDays(anchor, daysAgo), 'yyyy-MM-dd');
  const productById = new Map(PRODUCTS.map(p => [p.id, p]));

  const tx = db.transaction(() => {
    clearAllData(db);

    const insertProduct = db.prepare(`INSERT INTO products (product_id, product_name, category, unit_cost, selling_price, current_stock, reorder_level, lead_time_days, monthly_holding_cost_per_unit)
      VALUES (@id, @name, @category, @cost, @price, @stock, @reorder, @lead, @holding)`);
    for (const p of PRODUCTS) insertProduct.run(p);

    const insertSale = db.prepare(`INSERT INTO sales (date, order_id, product_id, quantity, unit_price, discount_amount) VALUES (?, ?, ?, ?, ?, ?)`);
    const insertReview = db.prepare(`INSERT INTO reviews (review_id, product_id, review_date, rating, review_text, verified_purchase) VALUES (?, ?, ?, ?, ?, ?)`);
    const insertReturn = db.prepare(`INSERT INTO returns (return_id, product_id, return_date, quantity, refund_amount, order_id, return_reason) VALUES (?, ?, ?, ?, ?, ?, ?)`);

    let orderCounter = 1000;
    let reviewCounter = 1;
    let returnCounter = 1;

    for (let d = days - 1; d >= 0; d--) {
      const date = dateAt(d);
      const progress = (days - 1 - d) / (days - 1); // 0 = oldest, 1 = latest

      // determine how many units each product should sell on this day
      const remaining = new Map<string, number>();
      for (const p of PRODUCTS) {
        const prof = PROFILES[p.id];
        let trendFactor = 1 + prof.trend * (progress - 0.5) * 2;
        if (p.id === 'P004') trendFactor = 1.8 - 1.55 * progress; // early high, recent low
        const expected = Math.max(0, prof.base * trendFactor * (0.75 + 0.5 * rand()));
        let units = Math.floor(expected) + (rand() < (expected - Math.floor(expected)) ? 1 : 0);
        // P012: only a couple of units in the last few days
        if (p.id === 'P012') units = d <= 2 && rand() < 0.5 ? 1 : 0;
        remaining.set(p.id, units);
      }

      // create orders: first bundle orders to produce purchase associations, then standalone orders
      const makeOrder = (items: { id: string; qty: number }[], orderDate: string) => {
        const orderId = `ORD-${orderCounter++}`;
        for (const item of items) {
          const prod = productById.get(item.id)!;
          const discount = rand() < 0.08 ? Math.round(prod.price * 0.08 * item.qty) : 0;
          insertSale.run(orderDate, orderId, item.id, item.qty, prod.price, discount);

          let retProb = 0.012;
          if (item.id === 'P001') retProb = 0.14;
          else if (item.id === 'P007') retProb = 0.17;
          else if (item.id === 'P004') retProb = 0.04;
          else if (item.id === 'P009') retProb = 0.05;
          else if (item.id === 'P011') retProb = 0.04;
          if (rand() < retProb) {
            const reasons = RETURN_REASONS[item.id] || GENERIC_RETURN_REASONS;
            const reason = reasons[Math.floor(rand() * reasons.length)];
            insertReturn.run(`RET-${returnCounter++}`, item.id, orderDate, 1, prod.price, orderId, reason);
          }
        }
      };

      // bundle orders (probabilistic; require both products to have remaining units)
      for (const bundle of BUNDLES) {
        const [a, b] = bundle;
        const bundleProb = bundle.includes('P008') ? 0.65 : 0.40;
        while ((remaining.get(a) || 0) > 0 && (remaining.get(b) || 0) > 0 && rand() < bundleProb) {
          const qtyA = Math.min(1, remaining.get(a)!);
          const qtyB = Math.min(1, remaining.get(b)!);
          makeOrder([{ id: a, qty: qtyA }, { id: b, qty: qtyB }], date);
          remaining.set(a, remaining.get(a)! - qtyA);
          remaining.set(b, remaining.get(b)! - qtyB);
        }
      }

      // remaining units grouped into 1-2 item orders with qty 1-2
      for (const p of PRODUCTS) {
        while ((remaining.get(p.id) || 0) > 0) {
          const qty = Math.min(remaining.get(p.id)!, rand() < 0.15 ? 2 : 1);
          const items: { id: string; qty: number }[] = [{ id: p.id, qty }];
          remaining.set(p.id, remaining.get(p.id)! - qty);
          // occasionally add a companion item from another product with remaining stock
          if (rand() < 0.25) {
            const others = PRODUCTS.filter(o => o.id !== p.id && (remaining.get(o.id) || 0) > 0);
            if (others.length) {
              const companion = others[Math.floor(rand() * others.length)];
              const cqty = Math.min(1, remaining.get(companion.id)!);
              items.push({ id: companion.id, qty: cqty });
              remaining.set(companion.id, remaining.get(companion.id)! - cqty);
            }
          }
          makeOrder(items, date);
        }
      }

      // Reviews: ~1-2 per day (~180 total)
      const reviewsToday = 1 + (rand() < 0.55 ? 1 : 0);
      for (let r = 0; r < reviewsToday; r++) {
        const weightedIds = [
          'P001','P001','P001','P001','P002','P002','P003','P004','P004',
          'P005','P006','P007','P007','P007','P008','P008','P009','P010','P011',
        ];
        const pid = weightedIds[Math.floor(rand() * weightedIds.length)];
        const negScenarios: Record<string, number> = {
          P001: 0.48, P004: 0.16, P007: 0.42, P009: 0.16, P011: 0.15,
        };
        const negProb = negScenarios[pid] ?? 0.05;
        const roll = rand();
        let rating: number;
        let text: string;
        if (roll < negProb) {
          rating = rand() < 0.75 ? 1 : 2;
          const themes = NEGATIVE_TEXT[pid];
          if (themes && rand() < 0.85) {
            const theme = themes[Math.floor(rand() * themes.length)];
            text = theme.texts[Math.floor(rand() * theme.texts.length)];
          } else {
            text = GENERIC_NEGATIVE[Math.floor(rand() * GENERIC_NEGATIVE.length)];
          }
        } else if (roll < negProb + 0.12) {
          rating = 3;
          text = 'Decent product but there is room for improvement.';
        } else {
          rating = rand() < 0.7 ? 5 : 4;
          const pos = POSITIVE_TEXT[pid] || ['Good product overall.'];
          text = pos[Math.floor(rand() * pos.length)];
        }
        insertReview.run(`REV-${reviewCounter++}`, pid, date, rating, text, rand() < 0.85 ? 1 : 0);
      }
    }

    db.prepare(`INSERT OR REPLACE INTO app_settings (key, value) VALUES ('is_demo_data', 'true')`).run();
  });

  tx();
  return {
    products: PRODUCTS.length,
    days,
    orders: (db.prepare('SELECT COUNT(DISTINCT order_id) as c FROM sales').get() as any).c,
    salesRows: (db.prepare('SELECT COUNT(*) as c FROM sales').get() as any).c,
    reviews: (db.prepare('SELECT COUNT(*) as c FROM reviews').get() as any).c,
    returns: (db.prepare('SELECT COUNT(*) as c FROM returns').get() as any).c,
  };
}
