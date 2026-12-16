// @ts-check
'use strict';
/**
 * Turns the JSON of a saved plan (`terraform show -json <planfile>`) into the parts of a prepared change:
 * no-op, destructive changes, permission classification and a rendering with sensitive values redacted.
 */

const SENSITIVE = '(sensitive value)';
const UNKNOWN = '(known after apply)';

/** resource types whose changes alter who may do what */
const PERMISSION_TYPES = /(^|_)iam_|_polic(y|ies)(_|$)|_permissions?(_|$)|_grants?(_|$)|security_group|kms_key|lakeformation|_ram_|_sso_/;
/** attribute names that carry permissions inside any resource type (inline, key and trust policies; grants) */
const PERMISSION_ATTRIBUTES = /polic(y|ies)|principal|permission|assume_role|(^|_)grants?($|_)/i;
const KNOWN_ACTIONS = new Set(['no-op', 'create', 'read', 'update', 'delete', 'forget']);

/**
 * @param {any} plan the parsed `show -json` output of a saved plan
 * @returns {{ noOp: boolean, destructiveChanges: import('./contract').EngineDestructiveChange[],
 *   permissionChange: import('./contract').EnginePermissionChange, text: string, summary: { add: number, change: number, destroy: number, forget: number } }}
 */
function interpretPlan(plan) {
  if (!plan || typeof plan !== 'object' || (plan.resource_changes !== undefined && !Array.isArray(plan.resource_changes))) {
    throw new Error('not the JSON of a saved plan (expected resource_changes)');
  }
  if (plan.errored) {
    throw new Error('the plan errored; it cannot be applied');
  }
  /** @type {import('./contract').EngineDestructiveChange[]} */
  const destructiveChanges = [];
  const lines = [];
  const summary = { add: 0, change: 0, destroy: 0, forget: 0 };
  let broadening = false;
  let narrowing = false;
  let unclassified = false;

  for (const rc of plan.resource_changes ?? []) {
    if (rc.mode === 'data') { continue; }
    const actions = rc.change?.actions ?? [];
    if (!actions.length || actions.some(a => !KNOWN_ACTIONS.has(a))) { unclassified = true; }
    const moved = rc.previous_address && rc.previous_address !== rc.address;
    const importing = !!rc.change?.importing;
    if (isNoOp(actions) && !moved && !importing) { continue; }

    const kind = actionKind(actions);
    // a forget (lifecycle destroy = false, removed blocks) leaves the object in place: destructive for management only
    if (kind === 'replace' || kind === 'delete') {
      destructiveChanges.push({ address: rc.address, action: kind, resourceType: rc.type });
    } else if (kind === 'forget' || kind === 'forget-replace') {
      destructiveChanges.push({ address: rc.address, action: 'forget', resourceType: rc.type });
    }
    if (kind === 'create' || kind === 'replace' || kind === 'forget-replace') { summary.add++; }
    if (kind === 'update') { summary.change++; }
    if (kind === 'delete' || kind === 'replace') { summary.destroy++; }
    if (kind === 'forget' || kind === 'forget-replace') { summary.forget++; }

    if (touchesPermissions(rc)) {
      if (kind === 'delete' || kind === 'forget') { narrowing = true; } else { broadening = true; }
    }
    lines.push(...renderResource(rc, kind, moved, importing));
  }

  const outputLines = [];
  for (const [name, oc] of Object.entries(plan.output_changes ?? {})) {
    const actions = oc?.actions ?? [];
    if (isNoOp(actions)) { continue; }
    const kind = actionKind(actions);
    const after = kind === 'delete' ? '' : ` = ${show(oc.after, oc.after_sensitive, oc.after_unknown)}`;
    outputLines.push(`  ${SYMBOL[kind] ?? '?'} ${name}${after}`);
  }

  const noOp = lines.length === 0 && outputLines.length === 0;
  const text = scrub([
    ...lines,
    ...(outputLines.length ? ['Outputs:', ...outputLines] : []),
    noOp ? 'No changes.' : `Plan: ${summary.add} to add, ${summary.change} to change, ${summary.destroy} to destroy${summary.forget ? `, ${summary.forget} to forget` : ''}.`,
  ].join('\n'), sensitiveStrings(plan));

  // unknown actions cannot be classified: fail safe to broadening
  const permissionChange = broadening || unclassified ? 'broadening' : narrowing ? 'non-broadening' : 'none';
  return { noOp, destructiveChanges, permissionChange, text, summary };
}

/** @param {string[]} actions */
function isNoOp(actions) {
  return actions.every(a => a === 'no-op' || a === 'read');
}

const SYMBOL = { create: '+', update: '~', replace: '-/+', delete: '-', forget: '.', 'forget-replace': './+', 'no-op': ' ', read: '<=' };

/**
 * `forget-replace`: a replacement whose old object is forgotten, not destroyed (forget+create, lifecycle destroy = false)
 * @param {string[]} actions @returns {'create'|'update'|'replace'|'delete'|'forget'|'forget-replace'|'no-op'}
 */
function actionKind(actions) {
  if (actions.includes('forget')) { return actions.includes('create') ? 'forget-replace' : 'forget'; }
  if (actions.includes('delete') && actions.includes('create')) { return 'replace'; }
  if (actions.includes('delete')) { return 'delete'; }
  if (actions.includes('create')) { return 'create'; }
  if (actions.includes('update')) { return 'update'; }
  return 'no-op';
}

/** @param {any} rc */
function touchesPermissions(rc) {
  if (PERMISSION_TYPES.test(rc.type ?? '')) { return true; }
  const c = rc.change ?? {};
  return changedPaths(c.before, c.after, c.after_unknown).some(p => p.some(k => typeof k === 'string' && PERMISSION_ATTRIBUTES.test(k)));
}

/**
 * Attribute paths whose value differs between before and after (unknown after counts as different)
 * @returns {(string|number)[][]}
 */
function changedPaths(before, after, unknown, prefix = []) {
  if (unknown === true) { return [prefix]; }
  const isObj = (v) => v !== null && typeof v === 'object';
  if (!isObj(before) && !isObj(after) && !isObj(unknown)) {
    // an attribute absent on one side and null on the other is unset on both
    return (before ?? null) === (after ?? null) || JSON.stringify(before ?? null) === JSON.stringify(after ?? null) ? [] : [prefix];
  }
  const keys = new Set([...Object.keys(isObj(before) ? before : {}), ...Object.keys(isObj(after) ? after : {}), ...Object.keys(isObj(unknown) ? unknown : {})]);
  const out = [];
  for (const k of keys) {
    const key = Array.isArray(before) || Array.isArray(after) ? Number(k) : k;
    out.push(...changedPaths(isObj(before) ? before[k] : undefined, isObj(after) ? after[k] : undefined, isObj(unknown) ? unknown[k] : undefined, [...prefix, key]));
  }
  if (!keys.size && JSON.stringify(before) !== JSON.stringify(after)) { out.push(prefix); }
  return out;
}

/** One line per resource; updates also list each changed top-level attribute, redacted */
function renderResource(rc, kind, moved, importing) {
  const notes = [];
  if (moved) { notes.push(`moved from ${rc.previous_address}`); }
  if (importing) { notes.push('import'); }
  const forced = (rc.change?.replace_paths ?? []).map(p => p.join('.'));
  if (kind === 'forget' || kind === 'forget-replace') { notes.push(kind === 'forget' ? 'removed from state, the object is kept' : 'the old object is forgotten, not destroyed'); }
  if ((kind === 'replace' || kind === 'forget-replace') && forced.length) { notes.push(`forces replacement: ${forced.join(', ')}`); }
  const label = kind === 'forget-replace' ? 'replace' : kind;
  const lines = [`  ${SYMBOL[kind]} ${rc.address} (${label}${notes.length ? `; ${notes.join('; ')}` : ''})`];
  if (kind !== 'update') { return lines; }
  const c = rc.change;
  const keys = new Set([...Object.keys(c.before ?? {}), ...Object.keys(c.after ?? {})]);
  for (const k of [...keys].sort()) {
    if (!changedPaths(c.before?.[k], c.after?.[k], c.after_unknown?.[k]).length) { continue; }
    const before = show(c.before?.[k], c.before_sensitive?.[k], undefined);
    const after = show(c.after?.[k], c.after_sensitive?.[k], c.after_unknown?.[k]);
    lines.push(`      ${k}: ${before} => ${after}`);
  }
  return lines;
}

/** A value with its sensitivity and unknown markers applied, as short text */
function show(value, sensitive, unknown) {
  const text = JSON.stringify(redact(value, sensitive, unknown)) ?? 'null';
  const plain = text.replace(new RegExp(`"(${escape(SENSITIVE)}|${escape(UNKNOWN)})"`, 'g'), '$1');
  return plain.length > 200 ? `${plain.slice(0, 197)}...` : plain;
}

function escape(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/**
 * Replaces every value marked sensitive (the plan's *_sensitive mask) and every unknown one
 * @param {any} value @param {any} sensitive @param {any} unknown
 */
function redact(value, sensitive, unknown) {
  if (sensitive === true) { return SENSITIVE; }
  if (unknown === true) { return UNKNOWN; }
  if (Array.isArray(value)) {
    return value.map((v, i) => redact(v, Array.isArray(sensitive) ? sensitive[i] : undefined, Array.isArray(unknown) ? unknown[i] : undefined));
  }
  if (value !== null && typeof value === 'object') {
    const isObj = (m) => m !== null && typeof m === 'object' && !Array.isArray(m);
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v, isObj(sensitive) ? sensitive[k] : undefined, isObj(unknown) ? unknown[k] : undefined)]));
  }
  // value null with an unknown map: a not-yet-known collection
  return value === null && unknown && typeof unknown === 'object' ? UNKNOWN : value;
}

/**
 * Every string the plan marks sensitive anywhere (resource values, prior state, outputs, sensitive variables).
 * Marks do not always follow a value into derived attributes (terraform_data's `output` of a sensitive `input` is
 * unmarked), so the rendering is also scrubbed of these strings wherever they appear.
 * @param {any} plan @returns {string[]}
 */
function sensitiveStrings(plan) {
  const found = new Set();
  const collect = (value, mask) => {
    if (mask === true) {
      const walk = (v) => { if (typeof v === 'string') { found.add(v); } else if (v && typeof v === 'object') { Object.values(v).forEach(walk); } };
      walk(value);
    } else if (value && typeof value === 'object' && mask && typeof mask === 'object') {
      for (const k of Object.keys(mask)) { collect(value[k], mask[k]); }
    }
  };
  for (const rc of plan.resource_changes ?? []) {
    collect(rc.change?.before, rc.change?.before_sensitive);
    collect(rc.change?.after, rc.change?.after_sensitive);
  }
  const visitModule = (m) => {
    for (const r of m?.resources ?? []) { collect(r.values, r.sensitive_values); }
    (m?.child_modules ?? []).forEach(visitModule);
  };
  visitModule(plan.prior_state?.values?.root_module);
  for (const oc of Object.values(plan.output_changes ?? {})) {
    collect(/** @type {any} */ (oc).before, /** @type {any} */ (oc).before_sensitive);
    collect(/** @type {any} */ (oc).after, /** @type {any} */ (oc).after_sensitive);
  }
  for (const o of Object.values(plan.prior_state?.values?.outputs ?? {})) { collect(/** @type {any} */ (o).value, /** @type {any} */ (o).sensitive || undefined); }
  for (const [name, v] of Object.entries(plan.configuration?.root_module?.variables ?? {})) {
    if (/** @type {any} */ (v).sensitive) { collect(plan.variables?.[name]?.value, true); }
  }
  // very short strings would scrub unrelated text
  return [...found].filter(s => s.length >= 4);
}

/** @param {string} text @param {string[]} secrets */
function scrub(text, secrets) {
  let out = text;
  for (const s of secrets.sort((a, b) => b.length - a.length)) {
    for (const form of new Set([s, JSON.stringify(s).slice(1, -1)])) { out = out.split(form).join(SENSITIVE); }
  }
  return out;
}

/**
 * `terraform output -json` as the toolkit's outputs map: strings as they are, other values as JSON, sensitive ones redacted
 * @param {Record<string, { sensitive?: boolean, value?: any }>} outputs
 * @returns {Record<string, string>}
 */
function outputsFromJson(outputs) {
  return Object.fromEntries(Object.entries(outputs ?? {}).map(([name, o]) => [
    name,
    o.sensitive ? SENSITIVE : typeof o.value === 'string' ? o.value : JSON.stringify(o.value),
  ]));
}

module.exports = { interpretPlan, outputsFromJson, redact, SENSITIVE, UNKNOWN };
