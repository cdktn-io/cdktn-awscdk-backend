// Conditions round: per-feature transitions between all-r1.json and all-cond.json (run from coverage/).
const fs = require('fs');
const cmp = JSON.parse(fs.readFileSync('results-cond/compare.json', 'utf8'));
const B = new Map(JSON.parse(fs.readFileSync('all-cond.json', 'utf8')).apps.map(a => [a.id, a]));
const A = new Map(JSON.parse(fs.readFileSync('all-r1.json', 'utf8')).apps.map(a => [a.id, a]));
const tally = xs => Object.entries(xs.reduce((m, k) => ((m[k] = (m[k] || 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
const passes = m => [...m.values()].filter(a => a.outcome === 'pass').length;
console.log('passes r1', passes(A), 'cond', passes(B));
console.log('fixed by previous first error:', tally(cmp.fixed.map(f => f.was)));
console.log('regressed:', JSON.stringify(cmp.regressed, null, 1));
const fromCond = cmp.changedKey.filter(c => /Conditions|Mappings/.test(c.was));
console.log('was Conditions/Mappings, now another first error:', tally(fromCond.map(c => c.now)));
console.log('other first-error changes:', tally(cmp.changedKey.filter(c => !/Conditions|Mappings/.test(c.was)).map(c => `${c.was} -> ${c.now}`)));
const firstNow = tally([...B.values()].filter(a => a.cfnSynth && a.outcome !== 'pass').map(a => a.key)).slice(0, 25);
console.log('first-error keys now (top 25):', firstNow);
const bridgeErr = [...B.values()].filter(a => a.outcome !== 'pass' && /bridge-defect/.test(a.group || ''));
console.log('bridge-defect group now:', bridgeErr.map(a => `${a.id}: ${a.key}`));
