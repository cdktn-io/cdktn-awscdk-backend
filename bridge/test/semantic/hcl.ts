/**
 * A parser for the HCL templates and expressions the bridge writes into cdk.tf.json strings, so that two spellings of
 * one expression compare equal. Not a full HCL parser: template directives (`%{ if }`), heredocs and splats throw
 * HclSyntaxError, and the caller falls back to comparing the text.
 */
export class HclSyntaxError extends Error {}

export type Node =
  | { k: 'lit'; v: string | number | boolean | null }
  | { k: 'ref'; v: string }
  | { k: 'concat'; parts: Node[] }
  | { k: 'call'; fn: string; args: Node[] }
  | { k: 'list'; items: Node[] }
  | { k: 'obj'; entries: Record<string, Node> }
  | { k: 'cond'; if: Node; then: Node; else: Node }
  | { k: 'op'; op: string; args: Node[] }
  | { k: 'index'; of: Node; at: Node }
  | { k: 'for'; in: Node; key?: Node; value: Node; when?: Node; as: 'list' | 'map' };

const PRECEDENCE: Record<string, number> = { '||': 1, '&&': 2, '==': 3, '!=': 3, '<': 4, '>': 4, '<=': 4, '>=': 4, '+': 5, '-': 5, '*': 6, '/': 6, '%': 6 };
const IDENT = /[A-Za-z_][A-Za-z0-9_-]*/y;

/** the literal and interpolated parts of a string, as one node: a lone interpolation is its expression */
export function concat(parts: Node[]): Node {
  const out: Node[] = [];
  for (const p of parts.flatMap(x => (x.k === 'concat' ? x.parts : [x]))) {
    const last = out[out.length - 1];
    const text = p.k === 'lit' && p.v !== null ? String(p.v) : undefined;
    if (text === undefined) { out.push(p); continue; }
    if (last?.k === 'lit') { last.v = `${last.v}${text}`; } else if (text !== '') { out.push({ k: 'lit', v: text }); }
  }
  if (!out.length) { return { k: 'lit', v: '' }; }
  return out.length === 1 && out[0].k === 'lit' ? out[0] : { k: 'concat', parts: out };
}

class Parser {
  private i = 0;
  /** bound `for` variables: their names are not part of the meaning */
  private readonly scope: Array<Record<string, string>> = [];
  constructor(private readonly s: string) {}

  /** a whole JSON string: a template whose backslashes are already decoded */
  public template(): Node { return this.parts(false); }

  private fail(what: string): never { throw new HclSyntaxError(`${what} at ${this.i} of ${this.s}`); }
  private ws() { while (/\s/.test(this.s[this.i] ?? '')) { this.i++; } }
  private peek(t: string) { this.ws(); return this.s.startsWith(t, this.i); }
  private take(t: string) { if (!this.peek(t)) { return false; } this.i += t.length; return true; }
  private expect(t: string) { if (!this.take(t)) { this.fail(`expected ${t}`); } }
  private ident(): string | undefined {
    this.ws(); IDENT.lastIndex = this.i;
    const m = IDENT.exec(this.s);
    if (m) { this.i += m[0].length; }
    return m?.[0];
  }
  private word(w: string) {
    const at = this.i;
    if (this.ident() === w) { return true; }
    this.i = at;
    return false;
  }

  private parts(quoted: boolean): Node {
    const parts: Node[] = [];
    let text = '';
    const flush = () => { if (text) { parts.push({ k: 'lit', v: text }); text = ''; } };
    for (;;) {
      if (this.i >= this.s.length) { if (quoted) { this.fail('unterminated string'); } break; }
      const c = this.s[this.i];
      if (quoted && c === '"') { this.i++; break; }
      if (this.s.startsWith('$${', this.i) || this.s.startsWith('%%{', this.i)) { text += `${c}{`; this.i += 3; continue; }
      if (this.s.startsWith('%{', this.i)) { this.fail('template directive'); }
      if (this.s.startsWith('${', this.i)) {
        this.i += 2; flush();
        parts.push(this.expression());
        this.expect('}');
        continue;
      }
      if (quoted && c === '\\') {
        const e = this.s[this.i + 1];
        const simple: Record<string, string> = { n: '\n', r: '\r', t: '\t', '"': '"', '\\': '\\' };
        if (e in simple) { text += simple[e]; this.i += 2; continue; }
        const len = e === 'u' ? 4 : e === 'U' ? 8 : this.fail('unknown escape');
        text += String.fromCodePoint(parseInt(this.s.slice(this.i + 2, this.i + 2 + len), 16)); this.i += 2 + len;
        continue;
      }
      text += c; this.i++;
    }
    flush();
    // "${x}" is x with its type; every other mix is text
    return parts.length === 1 ? parts[0] : concat(parts);
  }

  private expression(): Node {
    const cond = this.binary(0);
    if (!this.take('?')) { return cond; }
    const then = this.expression();
    this.expect(':');
    return { k: 'cond', if: cond, then, else: this.expression() };
  }

  private binary(min: number): Node {
    let left = this.unary();
    for (;;) {
      this.ws();
      const op = [this.s.slice(this.i, this.i + 2), this.s[this.i]].find(o => o !== undefined && PRECEDENCE[o] > min);
      if (!op) { return left; }
      this.i += op.length;
      left = { k: 'op', op, args: [left, this.binary(PRECEDENCE[op])] };
    }
  }

  private unary(): Node {
    if (this.peek('!') && !this.peek('!=')) { this.i++; return { k: 'op', op: '!', args: [this.unary()] }; }
    if (this.take('-')) {
      const n = this.unary();
      return n.k === 'lit' && typeof n.v === 'number' ? { k: 'lit', v: -n.v } : { k: 'op', op: '-', args: [n] };
    }
    return this.postfix(this.primary());
  }

  private postfix(node: Node): Node {
    for (;;) {
      if (this.s[this.i] === '.' && node.k !== 'lit') {
        this.i++;
        const m = /^(\d+|[A-Za-z_][A-Za-z0-9_-]*)/.exec(this.s.slice(this.i)) ?? this.fail('expected an attribute');
        this.i += m[0].length;
        node = node.k === 'ref' ? { k: 'ref', v: `${node.v}.${m[0]}` } : { k: 'index', of: node, at: { k: 'lit', v: m[0] } };
      } else if (this.s[this.i] === '[') {
        this.i++;
        const at = this.expression();
        this.expect(']');
        node = { k: 'index', of: node, at };
      } else { return node; }
    }
  }

  private primary(): Node {
    this.ws();
    const c = this.s[this.i];
    if (c === '"') { this.i++; return this.parts(true); }
    if (c === '(') { this.i++; const n = this.expression(); this.expect(')'); return n; }
    if (c === '[') { this.i++; return this.listOrFor(); }
    if (c === '{') { this.i++; return this.objectOrFor(); }
    const num = /^\d+(\.\d+)?([eE][+-]?\d+)?/.exec(this.s.slice(this.i));
    if (num) { this.i += num[0].length; return { k: 'lit', v: Number(num[0]) }; }
    let name = this.ident() ?? this.fail('expected an expression');
    if (name === 'true' || name === 'false') { return { k: 'lit', v: name === 'true' }; }
    if (name === 'null') { return { k: 'lit', v: null }; }
    while (this.s.startsWith('::', this.i)) { this.i += 2; name += `::${this.ident() ?? this.fail('expected a function name')}`; }
    if (this.s[this.i] === '(') { this.i++; return call(name, this.items(')')); }
    if (name.includes('::')) { this.fail('expected ('); }
    return { k: 'ref', v: this.bound(name) ?? name };
  }

  private bound(name: string) { return [...this.scope].reverse().find(s => name in s)?.[name]; }

  private items(close: string): Node[] {
    const out: Node[] = [];
    while (!this.take(close)) { out.push(this.expression()); if (!this.take(',')) { this.expect(close); break; } }
    return out;
  }

  private listOrFor(): Node {
    if (this.word('for')) { return this.forExpr(']', 'list'); }
    return { k: 'list', items: this.items(']') };
  }

  private forExpr(close: string, as: 'list' | 'map'): Node {
    const names = [this.ident() ?? this.fail('expected a variable')];
    if (this.take(',')) { names.push(this.ident() ?? this.fail('expected a variable')); }
    if (!this.word('in')) { this.fail('expected in'); }
    const source = this.expression();
    this.expect(':');
    this.scope.push(Object.fromEntries(names.map((n, i) => [n, `<${this.scope.length}.${names.length - i}>`])));
    const first = this.expression();
    const value = as === 'map' ? (this.expect('=>'), this.expression()) : first;
    const when = this.word('if') ? this.expression() : undefined;
    this.scope.pop();
    this.expect(close);
    return { k: 'for', as, in: source, ...(as === 'map' ? { key: first } : {}), value, ...(when ? { when } : {}) };
  }

  private objectOrFor(): Node {
    if (this.word('for')) { return this.forExpr('}', 'map'); }
    const entries: Record<string, Node> = {};
    while (!this.take('}')) {
      const at = this.i;
      const bare = this.ident();
      let key: Node;
      if (bare !== undefined && (this.peek('=') || this.peek(':'))) { key = { k: 'lit', v: bare }; } else { this.i = at; key = this.expression(); }
      if (!this.take('=')) { this.expect(':'); }
      const text = key.k === 'lit' ? String(key.v) : `(${render(key)})`;
      if (text in entries) { this.fail(`duplicate key ${text}`); }
      entries[text] = this.expression();
      this.take(',');
    }
    return { k: 'obj', entries };
  }
}

/** `join("", [a, b])` over a literal list is the template "${a}${b}" */
function call(fn: string, args: Node[]): Node {
  const [sep, list] = args;
  if (fn === 'join' && args.length === 2 && sep.k === 'lit' && sep.v === '' && list.k === 'list' && list.items.length > 1) { return concat(list.items); }
  return { k: 'call', fn, args };
}

export function parseTemplate(s: string): Node { return new Parser(s).template(); }

/** readable HCL for a node, object keys sorted: also the canonical text of the node */
export function render(n: Node): string {
  switch (n.k) {
    case 'lit': return JSON.stringify(n.v);
    case 'ref': return n.v;
    case 'concat': return `"${n.parts.map(p => (p.k === 'lit' ? JSON.stringify(p.v).slice(1, -1) : `\${${render(p)}}`)).join('')}"`;
    case 'call': return `${n.fn}(${n.args.map(render).join(', ')})`;
    case 'list': return `[${n.items.map(render).join(', ')}]`;
    case 'obj': return `{${Object.keys(n.entries).sort().map(k => `${JSON.stringify(k)} = ${render(n.entries[k])}`).join(', ')}}`;
    case 'cond': return `(${render(n.if)} ? ${render(n.then)} : ${render(n.else)})`;
    case 'op': return n.args.length === 1 ? `${n.op}${render(n.args[0])}` : `(${render(n.args[0])} ${n.op} ${render(n.args[1])})`;
    case 'index': return `${render(n.of)}[${render(n.at)}]`;
    case 'for': return `${n.as === 'map' ? '{' : '['}for ${render(n.in)} : ${n.key ? `${render(n.key)} => ` : ''}${render(n.value)}${n.when ? ` if ${render(n.when)}` : ''}${n.as === 'map' ? '}' : ']'}`;
  }
}
