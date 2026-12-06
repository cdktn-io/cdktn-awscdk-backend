/**
 * CreationPolicy.ResourceSignal and AWS::CloudFormation::WaitCondition(Handle) through cfncompat RFC 008: the two
 * resources as plain TerraformResources (no released cfncompat has them; attribute names are the provider schema's,
 * branch feat/rfc008-signals), and the rewrite of the cfn-signal / cfn-init lines of user data into the forms that make
 * no CloudFormation call. The rewrite works on the user data's parts (literal text and carriers), never on rendered text.
 * Wiring (handles, waits, depends_on fan-out, bucket, pin) lives in materialize.ts (StackBridge.prepareSignals).
 */
import { Construct } from 'constructs';
import { TerraformResource } from 'cdktn';
import { CARRIER, isCarrier } from './carrier';

export const WAIT_HANDLE_RESOURCE = 'cfncompat_wait_condition_handle';
export const WAIT_RESOURCE = 'cfncompat_wait_condition';
/** pinned in a stack that emits the wait resources; the build carries the RFC 009 resource too (README "Signals") */
export const SIGNALS_CFNCOMPAT_VERSION = '0.4.0-dev.rfc008';
/** provider limits: wait timeout 1-43200 s; handle expires_in up to 604800 s (the SigV4 maximum) */
export const MAX_TIMEOUT = 43200;
export const HANDLE_EXPIRES_IN = 604800;
/** EC2's user-data limit, raw bytes before base64 */
export const USER_DATA_LIMIT = 16384;
/** bytes reserved for one presigned URL when measuring user data (an estimate: a long session token can exceed it) */
export const URL_BUDGET = 2048;
export const METADATA_DIR = '/var/lib/cfncompat';
const HEREDOC_END = 'CFNCOMPAT_EOF';

/** createOnlyProperties of the signal targets (cdktn-io/awscc 1.111.0 schemas): `generation` hashes the template's values of these */
export const CREATE_ONLY: Record<string, string[]> = {
  'AWS::EC2::Instance': ['AvailabilityZone', 'CpuOptions', 'ElasticGpuSpecifications', 'ElasticInferenceAccelerators', 'EnclaveOptions',
    'HibernationOptions', 'HostResourceGroupArn', 'ImageId', 'Ipv6AddressCount', 'Ipv6Addresses', 'KeyName', 'LaunchTemplate',
    'LicenseSpecifications', 'NetworkInterfaces', 'PlacementGroupName', 'PrivateIpAddress', 'SecurityGroups', 'SubnetId'],
  'AWS::AutoScaling::AutoScalingGroup': ['InstanceId', 'AutoScalingGroupName'],
};
/** the cfncompat_wait_condition target types */
export const TARGET_TYPES = ['AWS::EC2::Instance', 'AWS::AutoScaling::AutoScalingGroup'];
/** where each type keeps user data */
export const USER_DATA_PATHS: Record<string, string[]> = {
  'AWS::EC2::Instance': ['UserData'],
  'AWS::EC2::LaunchTemplate': ['LaunchTemplateData', 'UserData'],
  'AWS::AutoScaling::LaunchConfiguration': ['UserData'],
};

/** drop undefined members (Terraform JSON has no undefined) */
function defined(x: Record<string, any>): Record<string, any> {
  return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined));
}

export interface WaitConditionHandleConfig { readonly bucket: string; readonly keyPrefix: string; readonly generation?: string; readonly expiresIn: number }
export class CfncompatWaitConditionHandle extends TerraformResource {
  constructor(scope: Construct, id: string, private readonly config: WaitConditionHandleConfig) {
    super(scope, id, { terraformResourceType: WAIT_HANDLE_RESOURCE, terraformGeneratorMetadata: { providerName: 'cfncompat' } });
  }
  /** `<bucket>/<key>`, the wait's handle_id */
  public get handleId(): string { return this.getStringAttribute('id'); }
  /** the presigned PUT URL (Sensitive): Ref of a WaitConditionHandle */
  public get url(): string { return this.getStringAttribute('url'); }
  protected synthesizeAttributes() {
    const c = this.config;
    return defined({ bucket: c.bucket, key_prefix: c.keyPrefix, generation: c.generation, expires_in: c.expiresIn });
  }
}

export interface WaitConditionConfig {
  readonly handleId: string;
  readonly signalCount?: any;
  readonly timeout: number;
  readonly target?: { type: string; id: string; min_successful_instances_percent?: any };
}
export class CfncompatWaitCondition extends TerraformResource {
  constructor(scope: Construct, id: string, private readonly config: WaitConditionConfig) {
    super(scope, id, { terraformResourceType: WAIT_RESOURCE, terraformGeneratorMetadata: { providerName: 'cfncompat' } });
  }
  /** GetAtt Data: `{"<UniqueId>":"<Data>"}` as JSON text */
  public get data(): string { return this.getStringAttribute('data'); }
  protected synthesizeAttributes() {
    const c = this.config;
    return defined({ handle_id: c.handleId, signal_count: c.signalCount, timeout: c.timeout, target: c.target && defined(c.target) });
  }
}

/**
 * CloudFormation's CreationPolicy Timeout (ISO 8601, PT#H#M#S) in seconds; WaitCondition's Timeout is plain seconds.
 * Outside 1-43200 is an error: CloudFormation's maximum is 12 hours, and the provider refuses it.
 */
export function timeoutSeconds(v: any, at: string, iso: boolean): number {
  let n: number | undefined;
  if (iso) {
    const m = typeof v === 'string' ? /^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?$/.exec(v) : null;
    if (m && (m[1] || m[2] || m[3])) { n = Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0); }
  } else if (typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v.trim()))) {
    n = Number(v);
  }
  if (n === undefined) { throw new Error(`[cdktn-bridge] ${at} is ${JSON.stringify(v)}: not ${iso ? 'an ISO 8601 duration PT#H#M#S' : 'a number of seconds'} known at synth`); }
  if (n < 1 || n > MAX_TIMEOUT) { throw new Error(`[cdktn-bridge] ${at} is ${n} s: outside 1-${MAX_TIMEOUT} (CloudFormation's 12-hour maximum, which cfncompat_wait_condition enforces)`); }
  return n;
}

// ---------------------------------------------------------------- user data rewrite

/** a piece of one line: literal text or an opaque carrier */
type Seg = string | Record<string, any>;
interface Tok { kind: 'word' | 'ws' | 'op' | 'comment'; raw: Seg[]; value?: string; inner: Seg[]; subst: boolean; redirect: boolean }

/** what the bridge knows about the stack, and the tokens it hands back */
export interface RewriteContext {
  /** logical ids with a ResourceSignal that the bridge maps (signal targets) */
  isTarget(lid: string): boolean;
  /** logical ids with AWS::CloudFormation::Init metadata */
  hasInit(lid: string): boolean;
  /** the stack's name, for a literal --stack */
  stackName: string;
  /** a carrier that stands for this stack (--stack Ref AWS::StackName / AWS::StackId) */
  isThisStack(c: Record<string, any>): boolean;
  /** the handle URL of target `lid`, as a carrier */
  url(lid: string): Record<string, any>;
  /** `lid`'s metadata as JSON text (a carrier), its bytes known at synth and how many deploy-time values it holds */
  metadata(lid: string): { carrier: Record<string, any>; bytes: number; unknown: number };
  /** another carrier of the user data: its text bytes known at synth and how many deploy-time values it holds */
  measure(c: Record<string, any>): { bytes: number; unknown: number };
}

export interface Problem { message: string; targets: string[] }
export interface RewriteResult {
  /** the rewritten parts, or undefined when nothing changed */
  parts?: any[];
  /** targets whose cfn-signal line was rewritten, and resources whose metadata was inlined */
  signalled: string[];
  inlined: string[];
  problems: Problem[];
  /** lines left as they were, with why (report warnings) */
  notes: string[];
  /** raw size after the rewrite: literal bytes, URL_BUDGET per URL, measured metadata and carriers; deploy-time values counted in `unknown` (0 bytes each) */
  bytes: number;
  unknown: number;
}

const HELPERS: Record<string, 'signal' | 'init'> = { 'cfn-signal': 'signal', 'cfn-init': 'init', 'cfn-signal.exe': 'signal', 'cfn-init.exe': 'init' };
/** option → takes a value; the rest of a helper's options are refused as unrecognised */
const SIGNAL_OPTS: Record<string, { value: boolean; keep: boolean; name: string }> = {
  '-s': { value: true, keep: true, name: 'success' }, '--success': { value: true, keep: true, name: 'success' },
  '-i': { value: true, keep: true, name: 'id' }, '--id': { value: true, keep: true, name: 'id' },
  '-e': { value: true, keep: true, name: 'exit-code' }, '--exit-code': { value: true, keep: true, name: 'exit-code' },
  '-r': { value: true, keep: true, name: 'reason' }, '--reason': { value: true, keep: true, name: 'reason' },
  '-d': { value: true, keep: true, name: 'data' }, '--data': { value: true, keep: true, name: 'data' },
  '--http-proxy': { value: true, keep: true, name: 'http-proxy' }, '--https-proxy': { value: true, keep: true, name: 'https-proxy' },
  '--stack': { value: true, keep: false, name: 'stack' }, '--resource': { value: true, keep: false, name: 'resource' },
  '--url': { value: true, keep: false, name: 'url' }, '--region': { value: true, keep: false, name: 'region' },
  '-f': { value: true, keep: false, name: 'credential-file' }, '--credential-file': { value: true, keep: false, name: 'credential-file' },
  '--role': { value: true, keep: false, name: 'role' }, '--access-key': { value: true, keep: false, name: 'access-key' },
  '--secret-key': { value: true, keep: false, name: 'secret-key' },
};
const INIT_OPTS: Record<string, { value: boolean; keep: boolean; name: string }> = {
  '-s': { value: true, keep: false, name: 'stack' }, '--stack': { value: true, keep: false, name: 'stack' },
  '-r': { value: true, keep: false, name: 'resource' }, '--resource': { value: true, keep: false, name: 'resource' },
  '-c': { value: true, keep: true, name: 'configsets' }, '--configsets': { value: true, keep: true, name: 'configsets' },
  '-u': { value: true, keep: false, name: 'url' }, '--url': { value: true, keep: false, name: 'url' },
  '--region': { value: true, keep: false, name: 'region' },
  '-v': { value: false, keep: true, name: 'verbose' }, '--verbose': { value: false, keep: true, name: 'verbose' },
  '-t': { value: false, keep: true, name: 'strict' }, '--strict': { value: false, keep: true, name: 'strict' },
  '--http-proxy': { value: true, keep: true, name: 'http-proxy' }, '--https-proxy': { value: true, keep: true, name: 'https-proxy' },
  '-f': { value: true, keep: false, name: 'credential-file' }, '--credential-file': { value: true, keep: false, name: 'credential-file' },
  '--role': { value: true, keep: false, name: 'role' }, '--access-key': { value: true, keep: false, name: 'access-key' },
  '--secret-key': { value: true, keep: false, name: 'secret-key' },
};
/** words that may precede a command and keep it in command position */
const WRAPPERS = new Set(['sudo', 'exec', 'nohup', 'time', 'command', 'env']);

/** the parts of a user data value Fn::Base64(literal | Fn::Join('', [...]) | concat); undefined: another shape */
export function userDataParts(v: any): any[] | undefined {
  if (!isCarrier(v) || v[CARRIER].t !== 'fn' || (v[CARRIER] as any).fn !== 'base64') { return undefined; }
  const a = (v[CARRIER] as any).args?.[0];
  if (typeof a === 'string') { return [a]; }
  if (!isCarrier(a)) { return undefined; }
  const n = a[CARRIER] as any;
  if (n.t === 'concat') { return [...n.parts]; }
  if (n.t === 'join' && Array.isArray(n.values)) {
    const values = n.values.filter((x: any) => !(isCarrier(x) && x[CARRIER].t === 'null'));
    return values.flatMap((x: any, i: number) => (i ? [n.delim, x] : [x]));
  }
  return undefined;
}

/** a user data value rebuilt from parts: Fn::Base64 over a concat */
export function userDataFrom(original: any, parts: any[]): any {
  const n = original[CARRIER];
  return { [CARRIER]: { ...n, args: [{ [CARRIER]: { t: 'concat', parts: mergeLiterals(parts) } }] } };
}

function mergeLiterals(parts: any[]): any[] {
  const out: any[] = [];
  for (const p of parts) {
    if (p === '') { continue; }
    if (typeof p === 'string' && typeof out[out.length - 1] === 'string') { out[out.length - 1] += p; } else { out.push(p); }
  }
  return out;
}

/** does a value hold helper names in its text (at any depth)? */
export function mentionsHelpers(v: any): boolean {
  if (typeof v === 'string') { return /cfn-(signal|init)/.test(v); }
  if (Array.isArray(v)) { return v.some(mentionsHelpers); }
  if (v && typeof v === 'object') { return Object.values(v).some(mentionsHelpers); }
  return false;
}

/** split parts into lines of segments */
function linesOf(parts: any[]): Seg[][] {
  const lines: Seg[][] = [[]];
  for (const p of parts) {
    if (typeof p !== 'string') { lines[lines.length - 1].push(p); continue; }
    const pieces = p.split('\n');
    pieces.forEach((s, i) => {
      if (i > 0) { lines.push([]); }
      if (s !== '') { lines[lines.length - 1].push(s); }
    });
  }
  return lines;
}

/** shell-word tokens of one line: quotes, backslash, operators, comments; a carrier is an opaque piece of the current word */
function lex(line: Seg[]): { toks: Tok[]; open: boolean } {
  const toks: Tok[] = [];
  let cur: Tok | undefined;
  let quote: '' | "'" | '"' = '';
  const word = () => (cur ??= { kind: 'word', raw: [], inner: [], subst: false, redirect: false });
  const push = (arr: Seg[], s: Seg) => { if (typeof s === 'string' && typeof arr[arr.length - 1] === 'string') { arr[arr.length - 1] += s; } else { arr.push(s); } };
  const end = () => { if (cur) { toks.push(cur); cur = undefined; } };
  for (let si = 0; si < line.length; si++) {
    const seg = line[si];
    if (typeof seg !== 'string') { const w = word(); push(w.raw, seg); push(w.inner, seg); continue; }
    for (let i = 0; i < seg.length; i++) {
      const c = seg[i];
      if (quote) {
        const w = word();
        push(w.raw, c);
        if (c === quote) { quote = ''; continue; }
        if (quote === '"' && (c === '`' || (c === '$' && seg[i + 1] === '('))) { w.subst = true; }
        push(w.inner, c);
        continue;
      }
      if (c === ' ' || c === '\t') {
        end();
        const last = toks[toks.length - 1];
        if (last?.kind === 'ws') { push(last.raw, c); } else { toks.push({ kind: 'ws', raw: [c], inner: [], subst: false, redirect: false }); }
        continue;
      }
      if (c === '#' && !cur) { toks.push({ kind: 'comment', raw: [seg.slice(i), ...line.slice(si + 1)], inner: [], subst: false, redirect: false }); return { toks, open: false }; }
      if (c === "'" || c === '"') { quote = c; push(word().raw, c); continue; }
      if (c === '\\') {
        const w = word();
        const next = seg[i + 1];
        if (next === undefined) { push(w.raw, c); end(); return { toks, open: true }; } // a continuation line
        push(w.raw, c + next); push(w.inner, next); i++;
        continue;
      }
      if (c === '`' || (c === '$' && seg[i + 1] === '(')) {
        // the whole substitution (to its closing parenthesis or backtick in this piece of text) is one opaque word
        const w = word();
        w.subst = true;
        let k = i + 1;
        if (c === '$') { for (let depth = 0; k < seg.length; k++) { if (seg[k] === '(') { depth++; } else if (seg[k] === ')' && --depth === 0) { break; } } } else { while (k < seg.length && seg[k] !== '`') { k++; } }
        push(w.raw, seg.slice(i, k + 1)); push(w.inner, seg.slice(i, k + 1));
        i = k;
        continue;
      }
      if ('|&;()'.includes(c)) {
        end();
        const two = seg.slice(i, i + 2);
        const op = two === '||' || two === '&&' || two === ';;' ? two : c;
        toks.push({ kind: 'op', raw: [op], inner: [], subst: false, redirect: false });
        i += op.length - 1;
        continue;
      }
      if (c === '<' || c === '>') { const w = word(); w.redirect = true; push(w.raw, c); push(w.inner, c); continue; }
      const w = word();
      push(w.raw, c); push(w.inner, c);
    }
  }
  end();
  for (const t of toks) { if (t.kind === 'word' && t.inner.every(s => typeof s === 'string')) { t.value = (t.inner as string[]).join(''); } }
  return { toks, open: quote !== '' };
}

const rawText = (t: Tok) => t.raw;
const helperOf = (t: Tok): 'signal' | 'init' | undefined => (t.kind === 'word' && t.value !== undefined ? HELPERS[t.value.split(/[\\/]/).pop()!] : undefined);

/**
 * Rewrites the cfn-signal and cfn-init commands of one user data (Linux shell) whose --resource names a signal target
 * (cfn-signal) or a resource with Init metadata (cfn-init). `where` labels messages. Pure: the context supplies tokens.
 */
export function rewriteUserData(parts: any[], ctx: RewriteContext, where: string): RewriteResult {
  const res: RewriteResult = { signalled: [], inlined: [], problems: [], notes: [], bytes: 0, unknown: 0 };
  const lines = linesOf(parts);
  const windows = typeof parts[0] === 'string' && /^\s*<(powershell|script)>/i.test(parts[0]);
  const cloudConfig = typeof parts[0] === 'string' && /^(#cloud-config|#include|Content-Type:)/i.test(parts[0]);
  const out: Seg[][] = [];
  let changed = false;
  let continued = false;
  let heredoc = false;
  const counted = new Set<any>();
  for (const line of lines) {
    const { toks, open } = lex(line);
    const prevContinued = continued;
    continued = open;
    const text = line.filter(s => typeof s === 'string').join('');
    if (!/cfn-(signal|init)/.test(text)) {
      if (/<</.test(text)) { heredoc = true; }
      out.push(line);
      continue;
    }
    let lineOut: Seg[] = [];
    const before: Seg[][] = [];
    let i = 0;
    let atCommand = true;
    let lineChanged = false;
    while (i < toks.length) {
      const t = toks[i];
      if (t.kind === 'op') { atCommand = true; lineOut.push(...rawText(t)); i++; continue; }
      if (t.kind === 'ws' || t.kind === 'comment') { lineOut.push(...rawText(t)); i++; continue; }
      const helper = helperOf(t);
      if (!helper || !atCommand) {
        if (!(t.value !== undefined && (WRAPPERS.has(t.value) || /^[A-Za-z_][A-Za-z0-9_]*=/.test(t.value)))) { atCommand = false; }
        lineOut.push(...rawText(t)); i++;
        continue;
      }
      // the command: helper word up to the next operator or comment
      let j = i + 1;
      while (j < toks.length && toks[j].kind !== 'op' && toks[j].kind !== 'comment') { j++; }
      const cmd = toks.slice(i, j);
      const decision = decide(helper, cmd, ctx, where, { windows, cloudConfig, prevContinued, heredoc });
      if (decision.problem) { res.problems.push(decision.problem); }
      if (decision.note) { res.notes.push(decision.note); }
      if (!decision.rewrite) {
        for (const x of cmd) { lineOut.push(...rawText(x)); }
      } else {
        const r = decision.rewrite;
        lineOut.push(...rawText(t));
        for (const w of r.keep) { lineOut.push(' ', ...rawText(w)); }
        if (helper === 'signal') {
          const u = ctx.url(r.lid);
          counted.add(u);
          lineOut.push(" '", u, "'");
          res.signalled.push(r.lid);
          res.bytes += URL_BUDGET;
        } else {
          const file = `${METADATA_DIR}/${r.lid}.json`;
          const meta = ctx.metadata(r.lid);
          counted.add(meta.carrier);
          before.push([`mkdir -p ${METADATA_DIR} && cat > ${file} <<'${HEREDOC_END}'`], [meta.carrier], [HEREDOC_END]);
          res.bytes += meta.bytes;
          res.unknown += meta.unknown;
          lineOut.push(` ${file}`);
          res.inlined.push(r.lid);
        }
        // the whitespace before the next operator stays
        if (j < toks.length && toks[j - 1]?.kind === 'ws') { lineOut.push(...rawText(toks[j - 1])); }
        lineChanged = true;
      }
      atCommand = false;
      i = j;
    }
    if (lineChanged) { changed = true; out.push(...before, lineOut); } else { out.push(line); }
    if (/<</.test(text)) { heredoc = true; }
  }
  if (!changed) { res.bytes = 0; return res; }
  const rebuilt: any[] = [];
  out.forEach((l, k) => { if (k > 0) { rebuilt.push('\n'); } rebuilt.push(...l); });
  res.parts = mergeLiterals(rebuilt);
  for (const p of res.parts) {
    if (typeof p === 'string') { res.bytes += Buffer.byteLength(p, 'utf8'); continue; }
    if (counted.has(p)) { continue; }
    const m = ctx.measure(p);
    res.bytes += m.bytes;
    res.unknown += m.unknown;
  }
  return res;
}

interface Decision { rewrite?: { lid: string; keep: Tok[] }; problem?: Problem; note?: string }

function decide(helper: 'signal' | 'init', cmd: Tok[], ctx: RewriteContext, where: string,
  st: { windows: boolean; cloudConfig: boolean; prevContinued: boolean; heredoc: boolean }): Decision {
  const name = cmd[0].value!;
  const words = cmd.filter(t => t.kind === 'word');
  const opts = helper === 'signal' ? SIGNAL_OPTS : INIT_OPTS;
  // the resource the command names, read before anything else so a problem can name its target
  let resource: Tok | undefined;
  let stack: Tok | undefined;
  let positional = false;
  let unrecognised: string | undefined;
  const keep: Tok[] = [];
  for (let k = 1; k < words.length; k++) {
    const w = words[k];
    if (w.subst) { unrecognised ??= `a command substitution ($(...) or backticks) in its arguments`; continue; }
    if (w.redirect) { unrecognised ??= `a redirection in its arguments`; continue; }
    if (w.value === undefined || !w.value.startsWith('-') || w.value === '-') {
      positional = true;
      continue;
    }
    const eq = w.value.indexOf('=');
    const flag = w.value.startsWith('--') && eq > 0 ? w.value.slice(0, eq) : /^-[a-z]./.test(w.value) ? w.value.slice(0, 2) : w.value;
    const o = opts[flag];
    if (!o) { unrecognised ??= `option ${w.value}`; continue; }
    let value: Tok | undefined;
    const group = [w];
    if (o.value && flag === w.value) {
      value = words[k + 1];
      if (!value) { unrecognised ??= `option ${flag} without a value`; continue; }
      group.push(value);
      k++;
    } else if (o.value) {
      value = { kind: 'word', raw: [], inner: [w.value.slice(flag.length + (flag.startsWith('--') ? 1 : 0))], subst: false, redirect: false, value: w.value.slice(flag.length + (flag.startsWith('--') ? 1 : 0)) };
    }
    if (o.name === 'resource') { resource = value; }
    if (o.name === 'stack') { stack = value; }
    if (o.keep) { keep.push(...joinGroup(group)); }
  }
  const lid = resource?.value !== undefined && /^[A-Za-z0-9]+$/.test(resource.value) ? resource.value : undefined;
  const relevant = lid !== undefined && (helper === 'signal' ? ctx.isTarget(lid) : ctx.hasInit(lid));
  const label = `${where}: user data line "${tokText(cmd)}"`;
  if (positional && !resource) { return {}; } // the handle URL or metadata file form already: nothing to rewrite
  if (lid === undefined) {
    const why = resource ? 'its --resource is not a literal logical id' : 'it names no --resource';
    return { problem: { message: `${label}: ${name} cannot be rewritten: ${why}`, targets: [] } };
  }
  if (!relevant) {
    return { note: `${label} left unchanged: ${lid} ${helper === 'signal' ? 'has no CreationPolicy.ResourceSignal the bridge maps' : 'has no AWS::CloudFormation::Init metadata'} in this stack, so the line still addresses a CloudFormation stack that does not exist` };
  }
  const fail = (why: string): Decision => ({ problem: { message: `${label}: ${name} for ${lid} cannot be rewritten: ${why}`, targets: ctx.isTarget(lid) ? [lid] : [] } });
  if (st.windows || name.endsWith('.exe')) {
    return fail('Windows user data (the bridge rewrites Linux shell only: the PowerShell form of the helper and of the inlined metadata file is not verified)');
  }
  if (st.cloudConfig) { return fail('the user data is cloud-config or MIME, not a shell script'); }
  if (st.prevContinued) { return fail('the line continues a previous line (backslash or open quote)'); }
  if (st.heredoc) { return fail('a heredoc earlier in the user data: the line may be heredoc data, not a command'); }
  if (unrecognised) { return fail(`unrecognised ${unrecognised}`); }
  if (positional) { return fail('a positional argument together with --resource'); }
  if (stack && !(stack.value === ctx.stackName || (stack.value === undefined && isCarrierOnly(stack) && ctx.isThisStack(stack.inner[0] as any)))) {
    return fail(`its --stack ${stack.value !== undefined ? `"${stack.value}"` : 'value'} is not this stack (${ctx.stackName})`);
  }
  return { rewrite: { lid, keep } };
}

const isCarrierOnly = (w: Tok) => w.inner.length === 1 && typeof w.inner[0] !== 'string';
/** an option word and its separate value, kept as written (a space between them) */
function joinGroup(group: Tok[]): Tok[] {
  if (group.length === 1) { return group; }
  return [{ kind: 'word', raw: [...group[0].raw, ' ', ...group[1].raw], inner: [], subst: false, redirect: false }];
}
function tokText(toks: Tok[]): string {
  return toks.map(t => t.raw.map(s => (typeof s === 'string' ? s : '<token>')).join('')).join('').trim().slice(0, 200);
}
