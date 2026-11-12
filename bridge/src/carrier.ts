/**
 * Carrier AST (RFC C2): every non-literal value the backend renders is `{ "Fn::Tf": Node }`.
 * Nodes embed UNRESOLVED arguments (RFC §2.2): aws-cdk core resolves the carrier again, so by the
 * time the materializer sees a node its arguments are plain JSON and nested carriers.
 */
export type Kind = 'string' | 'list' | 'number' | 'bool' | 'any';
export type Node =
  | { t: 'ref'; lid: string; type: string; attr: string; kind?: Kind } // attr: 'Ref' | GetAtt name
  | { t: 'param'; lid: string } // Ref to a CfnParameter
  | { t: 'pseudo'; name: string }
  | { t: 'azs'; region: any }
  | { t: 'fn'; fn: string; args: any[]; kind?: Kind } // fn = cfncompat provider function name
  | { t: 'join'; delim: string; values: any }
  | { t: 'sub'; body: string; vars?: Record<string, any> }
  | { t: 'concat'; parts: any[] }
  | { t: 'json'; value: any } // Stack.toJsonString / Fn::ToJsonString
  | { t: 'tf'; id: number; kind?: Kind } // a cdktn value passed in with toCdk()
  | { t: 'if'; cond: any; a: any; b: any } // Fn::If: cond = condition name (or a cond node)
  | { t: 'cond'; lid: string } // a reference to a CfnCondition (nested conditions, Fn::If)
  | { t: 'fim'; map: string; k1: any; k2: any; def?: any; hasDef?: boolean } // Fn::FindInMap (def: DefaultValue)
  | { t: 'import'; name: any } // Fn::ImportValue (cross-stack, strong)
  | { t: 'sgo'; stack: any; output: any; region?: any; role?: any } // Fn::GetStackOutput (cross-stack, weak)
  | { t: 'null' };

export const CARRIER = 'Fn::Tf';
export const isCarrier = (x: any): x is { [CARRIER]: Node } =>
  x != null && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === 1 && CARRIER in x;
export const carrier = (n: Node) => ({ [CARRIER]: n });

/** literal strings and carriers → one concat carrier (RFC C5); adjacent literals merged */
export function concatOf(items: any[]): any {
  const parts: any[] = [];
  const pushLit = (s: string) => {
    if (typeof parts[parts.length - 1] === 'string') { parts[parts.length - 1] += s; } else { parts.push(s); }
  };
  for (const p of items) {
    const ps = isCarrier(p) && p[CARRIER].t === 'concat' ? (p[CARRIER] as any).parts : [p];
    for (const q of ps) {
      if (q === '' || q === undefined) { continue; }
      if (typeof q === 'number' || typeof q === 'boolean') { pushLit(String(q)); continue; }
      if (typeof q === 'string') { pushLit(q); continue; }
      if (!isCarrier(q)) { throw new Error(`[cdktn-bridge] cannot concatenate ${JSON.stringify(q)}`); }
      parts.push(q);
    }
  }
  if (parts.length === 0) { return ''; }
  if (parts.length === 1) { return parts[0]; }
  return carrier({ t: 'concat', parts });
}
