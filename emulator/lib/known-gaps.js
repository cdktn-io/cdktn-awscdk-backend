/**
 * Known gaps: corpus apps expected to fail on one image flavour, each with the cause it is expected to fail on.
 * A run fails only on a new failure (no entry, or the first error no longer matches the entry's `match`) and on a
 * stale gap (an entry whose app now passes), so `known-gaps.json` cannot quietly go out of date.
 * Entry: { test, flavour: stock|cdktn, category, detail, match, upstream: "owner/repo#n" | null }
 */
const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'known-gaps.json');
const CATEGORIES = ['refused-property', 'unknown-property', 'missing-aws-managed-object', 'emulator-bug', 'synth-environment', 'harness', 'out-of-scope'];

function validate(entries) {
  const seen = new Set();
  for (const e of entries) {
    for (const k of ['test', 'flavour', 'category', 'detail', 'match']) if (!e[k]) throw new Error(`known gap ${JSON.stringify(e)} lacks ${k}`);
    if (!['stock', 'cdktn'].includes(e.flavour)) throw new Error(`known gap ${e.test}: flavour must be stock or cdktn`);
    if (!CATEGORIES.includes(e.category)) throw new Error(`known gap ${e.test}: category ${e.category} is not one of ${CATEGORIES.join(', ')}`);
    const key = `${e.flavour} ${e.test}`;
    if (seen.has(key)) throw new Error(`known gap listed twice: ${key}`);
    seen.add(key);
  }
  return entries;
}

function load(flavour, file = FILE) {
  if (!fs.existsSync(file)) return [];
  return validate(JSON.parse(fs.readFileSync(file, 'utf8')).gaps).filter(e => e.flavour === flavour);
}

/** label one result: pass | known-gap | new-failure | stale-gap */
function classify(result, gaps) {
  const gap = gaps.find(g => g.test === result.test);
  if (result.result === 'pass') return gap ? { label: 'stale-gap', gap } : { label: 'pass' };
  if (gap && (result.firstError || '').includes(gap.match)) return { label: 'known-gap', gap };
  return { label: 'new-failure', gap };
}

/** the run's verdict: ok only when nothing is a new failure or a stale gap */
function verdict(results, gaps) {
  const labelled = results.map(r => ({ ...r, gapLabel: classify(r, gaps).label }));
  const count = l => labelled.filter(r => r.gapLabel === l).length;
  return { labelled, ok: count('new-failure') === 0 && count('stale-gap') === 0, counts: { pass: count('pass'), knownGap: count('known-gap'), newFailure: count('new-failure'), staleGap: count('stale-gap') } };
}

module.exports = { load, classify, verdict, validate, CATEGORIES };
