/* Single calculation engine used by both the website and the report generator. */
(function (g) {
  const sum = a => a.reduce((s, x) => s + x, 0), mean = a => a.length ? sum(a) / a.length : 0;
  const std = a => { if (a.length < 2) return 0; const m = mean(a); return Math.sqrt(sum(a.map(x => (x - m) ** 2)) / (a.length - 1)); };

  function parseCSV(text) {
    const rows = []; let row = [], cell = '', q = false;
    text = text.replace(/^﻿/, '');
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ',') { row.push(cell); cell = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
      else cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    const body = rows.filter(r => r.some(x => x.trim() !== ''));
    const head = (body.shift() || []).map(h => h.trim().toLowerCase());
    return body.map(r => Object.fromEntries(head.map((h, i) => [h, (r[i] || '').trim()])));
  }

  const SCHEMA = {
    products: ['sku', 'name', 'category', 'supplier_id', 'unit_cost', 'unit_price', 'on_hand', 'on_order', 'moq', 'lead_time_days'],
    sales: ['week_start', 'sku', 'units'],
    suppliers: ['supplier_id', 'name'],
    purchase_orders: ['po_id', 'supplier_id', 'sku', 'order_date', 'promised_date', 'received_date', 'qty_ordered', 'qty_received', 'qty_rejected']
  };
  const NUMERIC = { products: ['unit_cost', 'unit_price', 'on_hand', 'on_order', 'moq', 'lead_time_days'], sales: ['units'], purchase_orders: ['qty_ordered', 'qty_received', 'qty_rejected'] };

  function load(files) {
    const out = {};
    for (const k in SCHEMA) {
      const rows = parseCSV(files[k] || '');
      if (!rows.length) throw new Error(k + '.csv is empty');
      const missing = SCHEMA[k].filter(c => !(c in rows[0]));
      if (missing.length) throw new Error(k + '.csv is missing columns: ' + missing.join(', '));
      rows.forEach((r, i) => (NUMERIC[k] || []).forEach(c => {
        const v = Number(r[c]);
        if (r[c] === '' || !isFinite(v) || v < 0) throw new Error(`${k}.csv row ${i + 2}: "${c}" must be a number of 0 or more (got "${r[c]}")`);
        r[c] = v;
      }));
      const dates = { sales: ['week_start'], purchase_orders: ['order_date', 'received_date', 'promised_date'] }[k] || [];
      rows.forEach((r, i) => dates.forEach(c => { if (!/^\d{4}-\d{2}-\d{2}$/.test(r[c]) || isNaN(Date.parse(r[c]))) throw new Error(`${k}.csv row ${i + 2}: "${c}" must be a date as YYYY-MM-DD`); }));
      out[k] = rows;
    }
    return out;
  }

  /* ---- forecasting: each method returns h weekly values from history y ---- */
  const flat = (v, h) => Array(h).fill(Math.max(0, v));
  const ses = (y, a) => y.reduce((l, x) => a * x + (1 - a) * l, y[0]);
  const METHODS = {
    'Moving average (8 wk)': (y, h) => flat(mean(y.slice(-8)), h),
    'Exponential smoothing': (y, h) => flat(ses(y, 0.2), h),
    'Damped trend': (y, h) => {
      let l = y[0], b = 0; const p = 0.95;
      for (let i = 1; i < y.length; i++) { const prev = l; l = 0.2 * y[i] + 0.8 * (l + p * b); b = 0.05 * (l - prev) + 0.95 * p * b; }
      let acc = 0; return Array.from({ length: h }, (_, i) => { acc += p ** (i + 1); return Math.max(0, l + acc * b); });
    },
    'Seasonal (last year, level-adjusted)': (y, h) => {
      const n = y.length; if (n < 60) return null;
      const around = i => mean(y.slice(Math.max(0, i - 1), Math.min(n, i + 2)));
      const recent = mean(y.slice(-8)), then = mean(y.slice(n - 60, n - 52));
      const k = then > 0 ? Math.min(2, Math.max(0.5, recent / then)) : 1;
      return Array.from({ length: h }, (_, i) => around(n - 52 + (i % 52)) * k);
    }
  };

  function forecast(y, h) {
    const n = y.length, W = Math.min(13, Math.floor(n / 4));
    const score = (fn, end) => { const f = fn(y.slice(0, end), W); return f && f.map((v, i) => y[end + i] - v); };
    let best = null, bestErr = Infinity;
    for (const [name, fn] of Object.entries(METHODS)) {       // choose on the earlier window...
      const e = score(fn, n - 2 * W); if (!e) continue;
      const err = sum(e.map(Math.abs)); if (err < bestErr) { bestErr = err; best = name; }
    }
    const test = score(METHODS[best], n - W);                 // ...report accuracy on the later, unseen one
    const base = score(METHODS['Moving average (8 wk)'], n - W);
    const actual = sum(y.slice(n - W));
    return { method: best, values: METHODS[best](y, h), absErr: sum(test.map(Math.abs)), baseAbsErr: sum(base.map(Math.abs)), actual,
      rmse: Math.sqrt(mean(test.map(e => e * e))) };
  }

  const Z = { 0.9: 1.2816, 0.95: 1.6449, 0.975: 1.96, 0.99: 2.3263 };
  const DEFAULTS = { orderCost: 500, holdingRate: 0.24, service: { A: 0.975, B: 0.95, C: 0.9 }, budget: null };

  function analyse(d, opts) {
    const o = Object.assign({}, DEFAULTS, opts || {});
    const DAY = 864e5, days = (a, b) => (Date.parse(b) - Date.parse(a)) / DAY;
    const weeks = [...new Set(d.sales.map(r => r.week_start))].sort();
    if (weeks.length < 26) throw new Error('sales.csv needs at least 26 weeks of history; found ' + weeks.length);
    weeks.forEach((w, i) => { if (i && days(weeks[i - 1], w) !== 7) throw new Error(`sales.csv dates must be weekly with no gaps (check ${weeks[i - 1]} to ${w})`); });
    const wi = new Map(weeks.map((w, i) => [w, i])), hist = new Map();
    d.products.forEach(p => { if (hist.has(p.sku)) throw new Error('products.csv lists ' + p.sku + ' twice'); hist.set(p.sku, Array(weeks.length).fill(0)); });
    d.sales.forEach(r => { const h = hist.get(r.sku); if (!h) throw new Error('sales.csv has unknown SKU ' + r.sku); h[wi.get(r.week_start)] += r.units; });

    const supName = Object.fromEntries(d.suppliers.map(s => [s.supplier_id, s.name]));
    const suppliers = d.suppliers.map(s => {
      const po = d.purchase_orders.filter(r => r.supplier_id === s.supplier_id);
      if (!po.length) return { id: s.supplier_id, name: s.name, orders: 0 };
      const lead = po.map(r => days(r.order_date, r.received_date));
      const onTime = mean(po.map(r => r.received_date <= r.promised_date ? 1 : 0));
      const fill = sum(po.map(r => r.qty_received)) / Math.max(1, sum(po.map(r => r.qty_ordered)));
      const reject = sum(po.map(r => r.qty_rejected)) / Math.max(1, sum(po.map(r => r.qty_received)));
      const score = 100 * (0.5 * onTime + 0.3 * Math.min(1, fill) + 0.2 * Math.max(0, 1 - 10 * reject));
      return { id: s.supplier_id, name: s.name, orders: po.length, onTime, fill, reject, leadDays: mean(lead), leadSd: std(lead), score,
        rating: score >= 85 ? 'Preferred' : score >= 70 ? 'Monitor' : 'Review' };
    });
    const sup = Object.fromEntries(suppliers.map(s => [s.id, s]));

    const items = d.products.map(p => {
      const y = hist.get(p.sku), f = forecast(y, 13), s = sup[p.supplier_id];
      const year = y.slice(-52);
      return { sku: p.sku, name: p.name, category: p.category, supplierId: p.supplier_id, supplier: supName[p.supplier_id] || p.supplier_id,
        cost: p.unit_cost, price: p.unit_price, onHand: p.on_hand, onOrder: p.on_order, moq: p.moq,
        leadDays: s && s.orders ? s.leadDays : p.lead_time_days, leadSd: s && s.orders ? s.leadSd : 0,
        history: y, forecast: f.values, method: f.method, absErr: f.absErr, baseAbsErr: f.baseAbsErr, actual: f.actual, rmse: f.rmse,
        revenue: sum(year) * p.unit_price * 52 / year.length, annualUnits: sum(year) * 52 / year.length };
    });

    const totalRev = sum(items.map(i => i.revenue)); let cum = 0;
    [...items].sort((a, b) => b.revenue - a.revenue).forEach(i => { const before = cum / (totalRev || 1); cum += i.revenue; i.abc = before < 0.8 ? 'A' : before < 0.95 ? 'B' : 'C'; });

    items.forEach(i => {
      const ltw = i.leadDays / 7, n = Math.max(1, Math.ceil(ltw));
      i.weekly = mean(i.forecast.slice(0, n));
      const err = i.actual ? i.rmse / (i.actual / Math.min(13, Math.floor(weeks.length / 4))) : 1;
      i.xyz = err < 0.2 ? 'X' : err < 0.4 ? 'Y' : 'Z';
      i.z = Z[o.service[i.abc]] || 1.6449;
      i.ltWeeks = ltw; i.ltSdWeeks = i.leadSd / 7;
      i.safety = Math.ceil(i.z * Math.sqrt(ltw * i.rmse ** 2 + i.weekly ** 2 * i.ltSdWeeks ** 2));
      i.rop = Math.ceil(i.weekly * ltw + i.safety);
      i.eoq = Math.ceil(Math.sqrt(2 * i.weekly * 52 * o.orderCost / Math.max(0.01, i.cost * o.holdingRate)));
      const pos = i.onHand + i.onOrder;
      i.orderQty = pos <= i.rop && i.weekly > 0 ? Math.max(i.moq, i.rop - pos + i.eoq) : 0;
      i.orderValue = i.orderQty * i.cost;
      i.cover = i.weekly > 0 ? i.onHand / i.weekly : null;
      i.shortUnits = Math.max(0, i.weekly * ltw - pos);
      i.salesAtRisk = i.shortUnits * i.price;
      i.excessUnits = Math.max(0, Math.floor(i.onHand - (i.rop + i.eoq)));
      i.excessValue = i.excessUnits * i.cost;
      i.status = i.shortUnits > 0 ? 'Stockout risk' : i.orderQty > 0 ? 'Reorder now' : i.excessUnits > 0.25 * (i.rop + i.eoq) ? 'Excess' : 'Healthy';
    });

    // Budget optimisation: fund the orders protecting the most gross margin per rupee first.
    const urgency = i => (i.shortUnits > 0 ? 1e6 : 0) + (i.price - i.cost) * i.weekly * i.ltWeeks / Math.max(1, i.orderValue);
    let left = o.budget == null ? Infinity : o.budget;
    items.filter(i => i.orderQty > 0).sort((a, b) => urgency(b) - urgency(a)).forEach((i, k) => {
      i.priority = k + 1; i.funded = i.orderValue <= left; if (i.funded) left -= i.orderValue;
    });

    const orders = items.filter(i => i.orderQty > 0);
    const act = sum(items.map(i => i.actual));
    const summary = {
      skus: items.length, weeks: weeks.length, from: weeks[0], to: weeks[weeks.length - 1],
      revenue: totalRev, stockValue: sum(items.map(i => i.onHand * i.cost)),
      accuracy: act ? Math.max(0, 1 - sum(items.map(i => i.absErr)) / act) : 0,
      baseAccuracy: act ? Math.max(0, 1 - sum(items.map(i => i.baseAbsErr)) / act) : 0,
      stockout: items.filter(i => i.status === 'Stockout risk').length,
      reorder: items.filter(i => i.status === 'Reorder now').length,
      excess: items.filter(i => i.status === 'Excess').length,
      healthy: items.filter(i => i.status === 'Healthy').length,
      salesAtRisk: sum(items.map(i => i.salesAtRisk)), excessValue: sum(items.map(i => i.excessValue)),
      orderValue: sum(orders.map(i => i.orderValue)), orderCount: orders.length,
      fundedValue: sum(orders.filter(i => i.funded).map(i => i.orderValue)), fundedCount: orders.filter(i => i.funded).length
    };
    const monthly = weeks.map((w, t) => sum(items.map(i => i.history[t] * i.price)));
    const next = Array.from({ length: 13 }, (_, t) => sum(items.map(i => i.forecast[t] * i.price)));
    return { summary, items, suppliers, weeks, weeklyRevenue: monthly, forecastRevenue: next, options: o };
  }

  const api = { parseCSV, load, analyse, SCHEMA };
  if (typeof module !== 'undefined') module.exports = api; else g.Engine = api;
})(this);
