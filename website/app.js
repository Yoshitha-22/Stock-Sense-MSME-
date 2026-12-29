(function () {
  const $ = s => document.querySelector(s);
  const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = (v, d = 0) => v.toLocaleString('en-IN', { maximumFractionDigits: d, minimumFractionDigits: d });
  const rs = v => v >= 1e5 ? '₹' + num(v / 1e5, 2) + ' lakh' : '₹' + num(v);
  const pct = v => num(v * 100, 1) + '%';
  const tag = s => `<span class="tag ${s.split(' ')[0]}">${s}</span>`;
  let data = Engine.load(window.SAMPLE), sample = true, budget = null, orderCost = 500, holding = 24;
  let R, tab = 'Overview', sku = null, filter = '', status = '', forecastPeriod = 'Weekly';

  const run = () => { R = Engine.analyse(data, { budget, orderCost, holdingRate: holding / 100 }); if (!R.items.some(i => i.sku === sku)) sku = R.items[0].sku; };

  /* line chart: series = [{name,color,values,start,dash}] */
  function chart(series, n, fmt, label) {
    const W = 800, H = 260, L = 60, B = 28, T = 8;
    const max = Math.max(1, ...series.flatMap(s => s.values)) * 1.08;
    const x = i => L + i * (W - L - 8) / Math.max(1, n - 1), y = v => T + (H - T - B) * (1 - v / max);
    let s = `<svg viewBox="0 0 ${W} ${H}" role="img">`;
    for (let k = 0; k <= 4; k++) { const v = max * k / 4; s += `<line x1="${L}" x2="${W - 8}" y1="${y(v)}" y2="${y(v)}" stroke="#dde3ea"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="11" fill="#5d6b7c">${fmt(v)}</text>`; }
    [0, Math.floor(n / 4), Math.floor(n / 2), Math.floor(3 * n / 4), n - 1].forEach((i, k) => { s += `<text x="${x(i)}" y="${H - 8}" text-anchor="${k === 4 ? 'end' : k ? 'middle' : 'start'}" font-size="11" fill="#5d6b7c">${label(i)}</text>`; });
    series.forEach(r => {
      s += `<polyline fill="none" stroke="${r.color}" stroke-width="2" ${r.dash ? 'stroke-dasharray="6 4"' : ''} points="${r.values.map((v, i) => x(i + r.start) + ',' + y(v)).join(' ')}"/>`;
      r.values.forEach((v, i) => s += `<circle cx="${x(i + r.start)}" cy="${y(v)}" r="4" fill="transparent"><title>${label(i + r.start)}: ${fmt(v)} (${r.name})</title></circle>`);
    });
    return s + '</svg>' + `<div class="note">${series.map(r => `<span style="color:${r.color}">${r.dash ? '- - -' : '——'}</span> ${r.name}`).join(' &nbsp; ')}</div>`;
  }
  const weekLabel = i => { const d = new Date(R.weeks[0] + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 7 * i); return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' }); };
  const trendChart = (hist, fc, fmt = v => num(v)) => chart([{ name: 'Actual', color: '#2a78d6', values: hist, start: 0 }, { name: 'Forecast', color: '#d9661f', values: [hist[hist.length - 1], ...fc], start: hist.length - 1, dash: true }], hist.length + fc.length, fmt, weekLabel);
  const periodChart = (hist, fc, labels, fmt = v => num(v)) => chart([{ name: 'Actual', color: '#2a78d6', values: hist, start: 0 }, { name: 'Forecast', color: '#d9661f', values: [hist[hist.length - 1], ...fc], start: hist.length - 1, dash: true }], hist.length + fc.length, fmt, i => labels[i] || '');

  function aggregateHistory(history) {
    const buckets = {};
    history.forEach((units, i) => {
      const date = R.weeks[i];
      let key;
      if (forecastPeriod === 'Monthly') key = date.slice(0, 7);
      else if (forecastPeriod === 'Yearly') key = date.slice(0, 4);
      else key = date;
      buckets[key] = (buckets[key] || 0) + units;
    });
    return Object.entries(buckets).map(([key, units]) => ({ key, units }));
  }

  function monthlyForecast(forecast) {
    const buckets = {};
    const last = new Date(R.weeks[R.weeks.length - 1] + 'T00:00:00Z');
    forecast.forEach((units, i) => {
      const d = new Date(last); d.setUTCDate(d.getUTCDate() + 7 * (i + 1));
      const key = d.toISOString().slice(0, 7);
      buckets[key] = (buckets[key] || 0) + units;
    });
    return Object.entries(buckets).map(([key, units]) => ({ key, units }));
  }

  function periodLabel(key) {
    if (forecastPeriod === 'Weekly') {
      const d = new Date(key + 'T00:00:00Z');
      return d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });
    }
    if (forecastPeriod === 'Monthly') {
      const d = new Date(key + '-01T00:00:00Z');
      return d.toLocaleDateString('en-IN', { month: 'short', year: 'numeric', timeZone: 'UTC' });
    }
    return key;
  }

  /* sortable table; cols = [title, sortValue, html] */
  const sorts = {};
  function table(id, cols, rows) {
    const s = sorts[id];
    if (s) rows = [...rows].sort((a, b) => { const p = cols[s.c][1](a), q = cols[s.c][1](b); return (p > q ? 1 : p < q ? -1 : 0) * s.d; });
    if (!rows.length) return '<p class="note">No matching rows.</p>';
    return `<div class="scroll"><table data-id="${id}"><thead><tr>${cols.map((c, i) => `<th class="${typeof c[1](rows[0]) === 'string' ? 't' : ''}" data-c="${i}">${c[0]}${s && s.c === i ? (s.d > 0 ? ' ▲' : ' ▼') : ''}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${cols.map(c => `<td class="${typeof c[1](r) === 'string' ? 't' : ''}">${c[2] ? c[2](r) : esc(c[1](r))}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  }
  const col = (t, f, h) => [t, f, h];
  const name = col('Product', i => i.name), stat = col('Status', i => i.status, i => tag(i.status));

  const VIEWS = {
    Overview() {
      const s = R.summary, top = R.items.filter(i => i.orderQty).sort((a, b) => a.priority - b.priority).slice(0, 8);
      const k = (l, v, n) => `<div class="card"><span>${l}</span><b>${v}</b><span>${n}</span></div>`;
      return `<div class="kpis">${k('Stock value', rs(s.stockValue), s.skus + ' products')}${k('Stockout risk', s.stockout, rs(s.salesAtRisk) + ' sales exposed')}
        ${k('Orders to place', s.orderCount, rs(s.orderValue))}${k('Excess stock', rs(s.excessValue), s.excess + ' products overstocked')}${k('Forecast accuracy', pct(s.accuracy), 'simple average: ' + pct(s.baseAccuracy))}</div>
        <div class="card"><h2>Weekly sales value (₹) and 13-week forecast</h2>${trendChart(R.weeklyRevenue, R.forecastRevenue, v => rs(Math.round(v)))}</div>
        <div class="card"><h2>Most urgent actions</h2>${table('top', [col('#', i => i.priority), name, stat, col('On hand', i => i.onHand), col('Order qty', i => i.orderQty), col('Value', i => i.orderValue, i => rs(i.orderValue))], top)}</div>`;
    },
    Forecast() {
      const i = R.items.find(x => x.sku === sku), acc = i.actual ? Math.max(0, 1 - i.absErr / i.actual) : 0;
      let chartHistory = i.history, chartForecast = i.forecast, chartLabels;
      let totalUnits = i.forecast.reduce((a, b) => a + b, 0), horizon = 'next 13 weeks';

      if (forecastPeriod === 'Monthly') {
        const actual = aggregateHistory(i.history), forecast = monthlyForecast(i.forecast);
        chartHistory = actual.map(x => x.units);
        chartForecast = forecast.map(x => x.units);
        chartLabels = actual.map(x => periodLabel(x.key)).concat(forecast.map(x => periodLabel(x.key)));
        horizon = 'next ' + forecast.length + ' forecast months';
      } else if (forecastPeriod === 'Yearly') {
        const actual = aggregateHistory(i.history);
        chartHistory = actual.map(x => x.units);
        const nextYear = String(+actual[actual.length - 1].key + 1);
        chartForecast = [totalUnits * 4];
        chartLabels = actual.map(x => periodLabel(x.key)).concat(nextYear);
        horizon = 'next 52 weeks';
      } else {
        chartLabels = R.weeks.concat(Array.from({ length: i.forecast.length }, (_, n) => {
          const d = new Date(R.weeks[R.weeks.length - 1] + 'T00:00:00Z');
          d.setUTCDate(d.getUTCDate() + 7 * (n + 1));
          return d.toISOString().slice(0, 10);
        })).map(periodLabel);
      }

      const unitHeading = forecastPeriod === 'Weekly' ? 'units per week' : forecastPeriod === 'Monthly' ? 'units per month' : 'units per year';
      return `<div class="card"><div class="row">
        <label>Product <select id="sku">${R.items.map(x => `<option value="${esc(x.sku)}" ${x.sku === sku ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
        <label>View <select id="forecast-period">${['Weekly', 'Monthly', 'Yearly'].map(x => `<option ${x === forecastPeriod ? 'selected' : ''}>${x}</option>`).join('')}</select></label>
        </div>
        <h2>${esc(i.name)}: ${unitHeading}</h2>${periodChart(chartHistory, chartForecast, chartLabels)}
        <p>Method chosen: <b>${i.method}</b> · accuracy on unseen weeks <b>${pct(acc)}</b> · ${horizon} <b>${num(totalUnits * (forecastPeriod === 'Yearly' ? 4 : 1))}</b> units · class ${i.abc}${i.xyz}</p></div>`;
    },
    Reorder() {
      const rows = R.items.filter(i => (!status || i.status === status) && (i.name + i.sku + i.category + i.supplier).toLowerCase().includes(filter.toLowerCase()));
      const s = R.summary;
      return `<div class="card"><div class="row"><input id="q" placeholder="Search product or supplier" value="${esc(filter)}">
        <select id="st"><option value="">All statuses</option>${['Stockout risk', 'Reorder now', 'Excess', 'Healthy'].map(x => `<option ${x === status ? 'selected' : ''}>${x}</option>`).join('')}</select>
        <label>Purchase budget ₹ <input id="budget" type="number" min="0" value="${budget ?? ''}" placeholder="no limit"></label>
        <label>Cost per order ₹ <input id="oc" type="number" min="1" value="${orderCost}" style="width:90px"></label>
        <label>Holding cost %/yr <input id="hc" type="number" min="1" value="${holding}" style="width:80px"></label>
        <button id="csv" class="primary">Download CSV</button></div>
        <p><b>${s.fundedCount} of ${s.orderCount}</b> orders fit the budget: ${rs(s.fundedValue)} of ${rs(s.orderValue)}.</p>
        ${table('plan', [name, stat, col('Class', i => i.abc + i.xyz), col('Weekly demand', i => i.weekly, i => num(i.weekly, 1)), col('On hand', i => i.onHand), col('On order', i => i.onOrder), col('Safety stock', i => i.safety), col('Reorder point', i => i.rop), col('Order qty', i => i.orderQty), col('Value', i => i.orderValue, i => rs(i.orderValue)), col('Priority', i => i.priority ?? 999, i => i.priority ? i.priority + (i.funded ? '' : ' (over budget)') : '–'), col('Supplier', i => i.supplier)], rows)}
        <p class="note">Click a column heading to sort. Class: A/B/C = sales value, X/Y/Z = how predictable demand is.</p></div>`;
    },
    Suppliers() {
      const v = (k, f) => s => s.orders ? f(s[k]) : '–';
      return `<div class="card"><h2>Supplier scorecard</h2>${table('sup', [col('Supplier', s => s.name), col('Orders', s => s.orders), col('On time', s => s.onTime ?? -1, v('onTime', pct)), col('Fill rate', s => s.fill ?? -1, v('fill', pct)), col('Rejected', s => s.reject ?? -1, v('reject', pct)), col('Lead days', s => s.leadDays ?? -1, v('leadDays', x => num(x, 1))), col('Score', s => s.score ?? -1, v('score', num)), col('Rating', s => s.rating || '', s => s.rating ? tag(s.rating) : '–')], R.suppliers)}
        <p class="note">Score = 50% on-time + 30% fill rate + 20% quality. Preferred 85+, Monitor 70–84, Review below 70.</p></div>`;
    },
    'Your data'() {
      return `<div class="card"><h2>Analyse your own business</h2><p>Select all four CSV files together: <b>products, sales, suppliers, purchase_orders</b>. Files stay on this computer.</p>
        <div class="row"><input type="file" id="files" accept=".csv" multiple><button id="reset">Restore sample data</button></div><p id="msg" class="note"></p>
        <h2>Required columns</h2>${Object.entries(Engine.SCHEMA).map(([f, c]) => `<p><b>${f}.csv</b>: ${c.join(', ')} <button data-t="${f}">Template</button></p>`).join('')}
        <p class="note">Dates are YYYY-MM-DD. Sales are one row per product per week, at least 26 weeks (60+ to detect seasonality).</p></div>`;
    }
  };

  function save(file, rows) {
    const cell = v => { let s = String(v); if (/^[=+\-@]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + rows.map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv' }));
    a.download = file; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function draw() {
    $('#badge').textContent = (sample ? 'Sample data' : 'Your data') + ' · up to week of ' + R.summary.to;
    $('#nav').innerHTML = Object.keys(VIEWS).map(t => `<button class="${t === tab ? 'on' : ''}" data-tab="${t}">${t}</button>`).join('');
    $('#main').innerHTML = VIEWS[tab]();
  }

  document.addEventListener('click', e => {
    const t = e.target;
    if (t.dataset.tab) { tab = t.dataset.tab; draw(); }
    else if (t.tagName === 'TH') { const id = t.closest('table').dataset.id, c = +t.dataset.c, s = sorts[id]; sorts[id] = { c, d: s && s.c === c ? -s.d : 1 }; draw(); }
    else if (t.dataset.t) save(t.dataset.t + '.csv', [Engine.SCHEMA[t.dataset.t]]);
    else if (t.id === 'reset') { data = Engine.load(window.SAMPLE); sample = true; budget = null; run(); draw(); }
    else if (t.id === 'csv') save('reorder_plan.csv', [['sku', 'product', 'supplier', 'status', 'order_qty', 'order_value', 'priority', 'within_budget'],
      ...R.items.filter(i => i.orderQty).sort((a, b) => a.priority - b.priority).map(i => [i.sku, i.name, i.supplier, i.status, i.orderQty, i.orderValue.toFixed(2), i.priority, i.funded ? 'yes' : 'no'])]);
  });
  document.addEventListener('input', e => {
    if (e.target.id === 'q') { filter = e.target.value; const p = e.target.selectionStart; draw(); const q = $('#q'); q.focus(); q.setSelectionRange(p, p); }
  });
  document.addEventListener('change', async e => {
    const t = e.target;
    if (t.id === 'sku') sku = t.value;
    else if (t.id === 'forecast-period') { forecastPeriod = t.value; }
    else if (t.id === 'st') status = t.value;
    else if (t.id === 'budget') { budget = t.value === '' ? null : Math.max(0, +t.value); run(); }
    else if (t.id === 'oc') { orderCost = +t.value > 0 ? +t.value : 500; run(); }
    else if (t.id === 'hc') { holding = +t.value > 0 ? +t.value : 24; run(); }
    else if (t.id === 'files') {
      try {
        const files = {};
        for (const f of t.files) { const k = f.name.toLowerCase().replace(/\.csv$/, ''); if (Engine.SCHEMA[k]) files[k] = await f.text(); }
        const missing = Object.keys(Engine.SCHEMA).filter(k => !files[k]);
        if (missing.length) throw new Error('Also select: ' + missing.map(k => k + '.csv').join(', '));
        const next = Engine.load(files); Engine.analyse(next);
        data = next; sample = false; budget = null; tab = 'Overview'; run();
      } catch (err) { const m = $('#msg'); m.textContent = err.message; m.className = 'err'; return; }
    } else return;
    draw();
  });
  run(); draw();
})();
