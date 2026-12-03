#!/usr/bin/env node
/**
 * Markdown table of the latest result per test and tool (emulator/.scratch/runs/<test>/<tool>/result.json).
 * The first error is re-read from the failing step's log with the current extractor.
 *   node emulator/report.js [filter-regex]
 */
const fs = require('fs');
const path = require('path');
const { firstError } = require('./lib/sh');

const RUNS = path.join(process.env.T1_SCRATCH || path.join(__dirname, '.scratch'), 'runs');
const filter = new RegExp(process.argv[2] || '.');
const rows = {};
for (const t of fs.readdirSync(RUNS).sort()) {
  for (const tool of ['terraform', 'tofu']) {
    const f = path.join(RUNS, t, tool, 'result.json');
    if (!fs.existsSync(f)) continue;
    const r = JSON.parse(fs.readFileSync(f, 'utf8'));
    if (!filter.test(r.test)) continue;
    let err = r.firstError;
    const bad = r.steps.find(s => !s.ok);
    const m = bad && bad.step.match(/^(initial|update) (apply|re-plan) (\S+)/);
    if (m && !r.expectFailAt) {
      const log = path.join(RUNS, t, tool, `${m[3]}.${m[1]}-${m[2] === 'apply' ? 'apply' : 'replan'}.log`);
      if (fs.existsSync(log)) err = `${bad.step}: ${firstError(fs.readFileSync(log, 'utf8')) || bad.detail}`;
    }
    (rows[r.test] ??= {})[tool] = { result: r.result, err };
  }
}
console.log('| Test | terraform | tofu | First error |\n|---|---|---|---|');
let pass = { terraform: 0, tofu: 0 }; let n = 0;
for (const [test, v] of Object.entries(rows)) {
  n++;
  for (const k of ['terraform', 'tofu']) if (v[k] && v[k].result === 'pass') pass[k]++;
  const err = (v.terraform && v.terraform.result !== 'pass' && v.terraform.err) || (v.tofu && v.tofu.result !== 'pass' && v.tofu.err) || '';
  console.log(`| ${test} | ${v.terraform ? v.terraform.result : '-'} | ${v.tofu ? v.tofu.result : '-'} | ${err.replace(/\|/g, '/')} |`);
}
console.log(`\n${n} tests; terraform ${pass.terraform} pass, tofu ${pass.tofu} pass`);
