/**
 * A stack's explicit `synthesizer` prop. The seam binds the backend's synthesizer for every stack and hands the
 * explicit one over (SynthesisBackendSupportBeta1.requestedStackSynthesizer). CliCredentialsStackSynthesizer and
 * DefaultStackSynthesizer: their asset destination settings are honoured (the bridge's asset manifest is written as
 * CliCredentialsStackSynthesizer writes it), role settings are refused, CloudFormation-only settings are recorded.
 * Every other synthesizer is refused. docs/known-limits.md.
 */
import * as cdk from 'aws-cdk-lib';
import type { BridgeAssetOptions } from './assets';

/** the synthesizer's asset destination props → the bridge's own option of the same meaning */
const ASSET_PROPS: Record<string, keyof BridgeAssetOptions> = {
  qualifier: 'qualifier',
  fileAssetsBucketName: 'assetsBucketName',
  imageAssetsRepositoryName: 'imageAssetsRepositoryName',
  bucketPrefix: 'bucketPrefix',
  dockerTagPrefix: 'dockerTagPrefix',
};
/** DefaultStackSynthesizer props that only shape the CloudFormation template or deployment: no Terraform effect */
const CFN_ONLY = ['generateBootstrapVersionRule', 'bootstrapStackVersionSsmParameter', 'useLookupRoleForStackOperations', 'fileAssetKeyArnExportName'];

export interface RequestedSynthesizer {
  /** asset options of this stack: they win over the backend's options */
  readonly assetOptions: BridgeAssetOptions;
  /** for the stack's report warnings */
  readonly notes: string[];
}

export function requestedSynthesizerOf(stack: cdk.Stack): RequestedSynthesizer | undefined {
  // optional: a seam build before requestedStackSynthesizer binds an explicit synthesizer itself (it then fails at synthesis)
  const s: cdk.IStackSynthesizer | undefined = (cdk.SynthesisBackendSupportBeta1 as any).requestedStackSynthesizer?.(stack);
  if (!s) { return undefined; }
  const name = s.constructor?.name ?? 'an unnamed synthesizer';
  const where = `${stack.node.path} passes synthesizer ${name}`;
  // exact classes only: a subclass may override what the bridge would not reproduce
  if (s.constructor !== cdk.CliCredentialsStackSynthesizer && s.constructor !== cdk.DefaultStackSynthesizer) {
    throw new Error(`[cdktn-bridge] ${where}, which is not supported: ${refusal(name)}. Pass no synthesizer (the cdktn `
      + 'synthesizer writes assets as CliCredentialsStackSynthesizer does), or a CliCredentialsStackSynthesizer for other asset destinations');
  }
  // the props as passed (unspecialized): private in aws-cdk-lib, read here as aws-cdk-lib's own copies do
  const props: Record<string, unknown> = (s as any).props ?? {};
  const set = Object.keys(props).filter(k => props[k] !== undefined);
  const refused = set.filter(k => !(k in ASSET_PROPS) && !CFN_ONLY.includes(k));
  if (refused.length) {
    throw new Error(`[cdktn-bridge] ${where} with ${refused.join(', ')}, which the cdktn backend cannot honour: assets are published and `
      + 'Terraform deploys with the caller\'s credentials, no role is assumed (configure assume_role in your Terraform provider instead). '
      + `Only ${Object.keys(ASSET_PROPS).join(', ')} are honoured`);
  }
  const assetOptions: Record<string, unknown> = {};
  for (const k of set.filter(x => x in ASSET_PROPS)) { assetOptions[ASSET_PROPS[k]] = props[k]; }
  const honoured = set.filter(k => k in ASSET_PROPS);
  const notes = [`explicit ${name}: ${honoured.length ? `${honoured.join(', ')} honoured` : 'default asset destinations'}; assets published with the caller's credentials (no role, no bootstrap version check)`];
  const cfnOnly = set.filter(k => CFN_ONLY.includes(k));
  if (cfnOnly.length) { notes.push(`explicit ${name}: ${cfnOnly.join(', ')} dropped (CloudFormation-only: no bootstrap version rule or lookup role in Terraform)`); }
  return { assetOptions: assetOptions as BridgeAssetOptions, notes };
}

function refusal(name: string): string {
  switch (name) {
    case 'LegacyStackSynthesizer': return 'it passes asset locations as CloudFormation parameters, which only the CloudFormation deployment fills';
    case 'BootstraplessSynthesizer': return 'it is meant for stacks deployed through CloudFormation with an existing role (deployRoleArn, cloudFormationExecutionRoleArn) and supports no assets';
    case 'AppStagingSynthesizer': return 'its staging resources are a CloudFormation support stack per environment, and its roles publish the assets';
    case 'NestedStackSynthesizer': return 'a nested stack is flattened into its parent\'s Terraform configuration';
    default: return 'the cdktn backend knows only the asset destinations of CliCredentialsStackSynthesizer and DefaultStackSynthesizer';
  }
}
