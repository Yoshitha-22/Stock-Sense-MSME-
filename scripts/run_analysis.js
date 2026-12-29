const fs = require('fs'), path = require('path'), root = path.join(__dirname, '..');
const E = require(path.join(root, 'website', 'engine.js'));
const files = {}; for (const k in E.SCHEMA) files[k] = fs.readFileSync(path.join(root, 'data', k + '.csv'), 'utf8');
const res = E.analyse(E.load(files));
fs.writeFileSync(path.join(root, 'reports', 'results.json'), JSON.stringify(res));
fs.writeFileSync(path.join(root, 'website', 'data.js'), 'window.SAMPLE=' + JSON.stringify(files) + ';');
const s = res.summary; console.log(s);
const m = {}; res.items.forEach(i => m[i.method] = (m[i.method] || 0) + 1); console.log(m);
console.log(res.suppliers.map(s => [s.name, s.score.toFixed(0), s.onTime.toFixed(2), s.rating].join(' ')));
