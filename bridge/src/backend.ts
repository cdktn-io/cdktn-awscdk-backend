/**
 * CdktnSynthesisBackend: the seam implementation (ISynthesisBackendBeta1 of the fork). Pure (C1): every
 * hook returns a carrier that embeds its unresolved arguments; nothing is recorded or cached.
 */
import * as cdk from 'aws-cdk-lib';
import type { IConstruct } from 'constructs';
import { carrier, concatOf, Kind } from './carrier';
import { entryOf } from './bridge-data';
import { CdktnStackSynthesizer, CdktnStackSynthesizerOptions } from './synthesizer';
import { isCustomType } from './materialize';
import { WAIT_CONDITION_TYPES } from './policies';

const PSEUDO = ['AWS::AccountId', 'AWS::Region', 'AWS::Partition', 'AWS::URLSuffix', 'AWS::StackName', 'AWS::StackId', 'AWS::NotificationARNs'];

/** CFN intrinsic → cfncompat provider function (single-argument ones take `args` as is) */
const FN: Record<string, { fn: string; kind?: Kind; single?: boolean }> = {
  'Fn::Base64': { fn: 'base64', kind: 'string', single: true },
  'Fn::Select': { fn: 'select', kind: 'any' },
  'Fn::Split': { fn: 'split', kind: 'list' },
  'Fn::Length': { fn: 'length', kind: 'number', single: true },
  'Fn::Equals': { fn: 'condition_equals', kind: 'bool' },
  'Fn::And': { fn: 'condition_and', kind: 'bool', single: true },
  'Fn::Or': { fn: 'condition_or', kind: 'bool', single: true },
  'Fn::Not': { fn: 'condition_not', kind: 'bool' },
  'Fn::Contains': { fn: 'condition_contains', kind: 'bool' },
};

export class BridgeError extends Error {
  constructor(feature: string, scope?: IConstruct) {
    super(`[cdktn-bridge] ${feature}${scope ? ` (at ${scope.node.path})` : ''}`);
  }
}

export class CdktnSynthesisBackend implements cdk.ISynthesisBackendBeta1 {
  public readonly backendId = 'cdktn:awscc';
  public readonly tokenResolver = new cdk.DefaultTokenResolver({
    join(left: any, right: any) {
      if (left === undefined) { return right; }
      if (right === undefined) { return left; }
      return concatOf([left, right]);
    },
  });
  public readonly stackSynthesizer: cdk.IReusableStackSynthesizer;

  constructor(options: CdktnStackSynthesizerOptions = {}) {
    // stock aws-cdk-lib ignores `synthesisBackendBeta1` and would quietly synthesize CloudFormation
    if (typeof (cdk as any).SynthesisBackendSupportBeta1 !== 'function') {
      throw new Error('[cdktn-bridge] this aws-cdk-lib has no synthesis-backend seam (SynthesisBackendSupportBeta1): install a build of the aws-cdk fork (README "Dependencies")');
    }
    this.stackSynthesizer = new CdktnStackSynthesizer(options);
  }

  public resolveReference(ref: cdk.ReferenceTargetBeta1, context: cdk.IResolveContext): any {
    if (ref.pseudo) { return this.resolvePseudo(ref.attribute, context); }
    const el: any = ref.target;
    if (ref.rendering !== undefined) { throw new BridgeError(`${this.backendId}: reference rendering ${ref.rendering} (cloudformation-include) is not supported`, el); }
    if (cdk.CfnParameter.isCfnElement(el) && el instanceof cdk.CfnParameter) {
      return carrier({ t: 'param', lid: el.logicalId });
    }
    const type = ref.cfnResourceType;
    if (!type) { throw new BridgeError(`${this.backendId}: reference to ${el.constructor?.name} ${ref.attribute} is not supported`, el); }
    // custom resources: Ref/GetAtt resolved in materialize; so are WaitCondition types (materialize names what they need)
    const e = isCustomType(type) || WAIT_CONDITION_TYPES[type] ? undefined : entryOf(type);
    if (e?.state === 'override') {
      if (ref.attribute === 'Ref' && e.ref) {
        // Ref = a property every child copies verbatim: the parent's own (unresolved) property value
        const prop = e.ref.property;
        return el[prop.charAt(0).toLowerCase() + prop.slice(1)];
      }
      throw new BridgeError(`${this.backendId}: ${ref.attribute} of decomposed ${type} has no faithful Terraform target`, el);
    }
    const kind: Kind = ref.typeHint === cdk.ResolutionTypeHint.STRING_LIST ? 'list' : ref.typeHint === cdk.ResolutionTypeHint.NUMBER ? 'number' : 'string';
    return carrier({ t: 'ref', lid: el.logicalId, type, attr: ref.attribute, kind });
  }

  public resolveIntrinsic(name: string, args: any, context: cdk.IResolveContext): any {
    const scope = context.scope as IConstruct;
    switch (name) {
      case 'Fn::Join': return carrier({ t: 'join', delim: args[0], values: args[1] });
      case 'Fn::GetAZs': return carrier({ t: 'azs', region: args });
      case 'Fn::Sub': return Array.isArray(args) ? carrier({ t: 'sub', body: args[0], vars: args[1] }) : carrier({ t: 'sub', body: args });
      case 'Fn::ToJsonString': return carrier({ t: 'json', value: args });
      case 'Fn::Cidr':
        if (args[2] === undefined) { throw new BridgeError(`${this.backendId}: Fn::Cidr without a size mask`, scope); }
        return carrier({ t: 'fn', fn: 'cidr', args, kind: 'list' });
      case 'Ref':
      case 'Fn::GetAtt':
        return this.stringAddressed(name, args, context);
      // decided in materialize, where the Conditions and Mappings of the stack are known
      case 'Fn::If': return carrier({ t: 'if', cond: args[0], a: args[1], b: args[2] });
      case 'Fn::FindInMap':
        return carrier({ t: 'fim', map: args[0], k1: args[1], k2: args[2], ...(args[3] !== undefined ? { def: args[3].DefaultValue, hasDef: true } : {}) });
      // cross-stack: read from the producer's state in materialize (crossstack.ts)
      case 'Fn::ImportValue': return carrier({ t: 'import', name: args });
      case 'Fn::GetStackOutput':
        return carrier({ t: 'sgo', stack: args?.StackName, output: args?.OutputName, region: args?.Region, role: args?.RoleArn });
    }
    const m = FN[name];
    if (m) { return carrier({ t: 'fn', fn: m.fn, args: m.single ? [args] : args, kind: m.kind }); }
    throw new BridgeError(`${this.backendId}: intrinsic ${name} is not supported`, scope);
  }

  /** `Fn.ref('X')` / `Fn.getAtt('X', 'Attr')`: resolve the logical name within the resolving stack */
  private stringAddressed(name: string, args: any, context: cdk.IResolveContext): any {
    const [lidName, attr] = name === 'Ref' ? [args, 'Ref'] : args;
    if (typeof lidName === 'string' && (PSEUDO.includes(lidName) || lidName === 'AWS::NoValue')) { return this.resolvePseudo(lidName, context); }
    const stack = cdk.Stack.of(context.scope);
    const el = stack.node.findAll().find(c => cdk.CfnElement.isCfnElement(c) && cdk.Stack.of(c) === stack && stack.resolve((c as cdk.CfnElement).logicalId) === lidName) as any;
    if (!el) { throw new BridgeError(`${this.backendId}: ${name} ${lidName}: no such element in ${stack.node.path}`, context.scope); }
    if (el instanceof cdk.CfnParameter) { return carrier({ t: 'param', lid: el.logicalId }); }
    if (!el.cfnResourceType) { throw new BridgeError(`${this.backendId}: ${name} ${lidName} is not a resource`, context.scope); }
    return carrier({ t: 'ref', lid: el.logicalId, type: el.cfnResourceType, attr: typeof attr === 'string' ? attr : String(attr), kind: 'string' });
  }

  public resolveCondition(condition: cdk.CfnCondition, _context: cdk.IResolveContext): any {
    return carrier({ t: 'cond', lid: condition.logicalId });
  }

  public resolvePseudo(name: string, context: cdk.IResolveContext): any {
    if (name === 'AWS::NoValue') { return carrier({ t: 'null' }); }
    if (!PSEUDO.includes(name)) { throw new BridgeError(`${this.backendId}: unknown pseudo parameter ${name}`, context.scope as IConstruct); }
    return carrier({ t: 'pseudo', name });
  }

  public requireCapability(capability: string, context: cdk.IResolveContext): void {
    if (capability !== 'AWS::LanguageExtensions') { throw new BridgeError(`${this.backendId}: capability ${capability}`, context.scope as IConstruct); }
    // FindInMap-with-default, ToJsonString and Length are rendered by cfncompat: nothing to enable
  }

  /**
   * Resolved here, unlike other hooks: only this resolve may allow a token as an object key (CfnJson, a
   * BuildSpec keyed by an ARN), which core marks `$IntrinsicKey$N: [key, value]` (INTRINSIC_KEY, materialize).
   */
  public stringify(obj: any, context: cdk.IResolveContext, _options?: cdk.StringifyOptionsBeta1): any {
    return carrier({ t: 'json', value: context.resolve(obj, { allowIntrinsicKeys: true }) }); // `space` is dropped: jsonencode has no indentation
  }
}
