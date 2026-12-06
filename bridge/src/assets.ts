/**
 * File assets the standard aws-cdk way, and the bridge-owned per-stack custom-resource response bucket.
 *
 * Uploading is the asset pipeline's job (cdk-assets / a CLI), never a Terraform resource. addFileAsset records
 * the asset (aws-cdk staged and hashed it already: cdk.out/asset.<sourceHash>) in a standard cloud-assembly
 * asset manifest (<artifactId>.assets.json, built with aws-cdk's AssetManifestBuilder) and returns the
 * bucket/key it will be published to. Publishing must happen strictly before `terraform apply`; Terraform
 * has no dependency edge on it. addDockerImageAsset does the same for Docker images: a `dockerImages` entry
 * (cdk-assets builds and pushes it to the bootstrap ECR repository, tag = asset hash) and the repository
 * name / image URI DefaultStackSynthesizer returns.
 */
import * as cdk from 'aws-cdk-lib';
import { generated } from './bridge-data';
import { ccClass } from './materialize';
import type { StackBridge } from './materialize';

export interface BridgeAssetOptions {
  /**
   * Destination bucket for file assets (no CDK bootstrap needed; must exist before publish). May contain
   * ${AWS::AccountId} / ${AWS::Region} placeholders. Default: the CDK bootstrap staging bucket
   * cdk-<qualifier>-assets-${AWS::AccountId}-${AWS::Region} (bootstrap is then a prerequisite).
   */
  readonly assetsBucketName?: string;
  /**
   * ECR repository for Docker image assets (must exist before publish). May contain ${AWS::AccountId} /
   * ${AWS::Region} placeholders. Default: the CDK bootstrap repository
   * cdk-<qualifier>-container-assets-${AWS::AccountId}-${AWS::Region}.
   */
  readonly imageAssetsRepositoryName?: string;
  /** prefix of the image tag (the tag is <prefix><asset hash>); default '' as in DefaultStackSynthesizer; placeholders specialized */
  readonly dockerTagPrefix?: string;
  /** prefix of the file asset object keys; default '' as in DefaultStackSynthesizer; placeholders specialized */
  readonly bucketPrefix?: string;
  /**
   * bootstrap qualifier for the default bucket and repository names. Default, as DefaultStackSynthesizer: context
   * `@aws-cdk/core:bootstrapQualifier` of the stack (read when the stack binds), else hnb659fds
   */
  readonly qualifier?: string;
  /** existing bucket for custom-resource responses; default: a bucket created in each stack that has a custom resource */
  readonly customResourceResponseBucket?: string;
  /** existing bucket with versioning Enabled for cfn-signal signals; default: a bucket created in each stack that has a wait condition */
  readonly signalBucket?: string;
}

export const DEFAULT_QUALIFIER = cdk.DefaultStackSynthesizer.DEFAULT_QUALIFIER;
/** the context key DefaultStackSynthesizer reads the qualifier from (aws-cdk-lib's BOOTSTRAP_QUALIFIER_CONTEXT) */
export const BOOTSTRAP_QUALIFIER_CONTEXT = '@aws-cdk/core:bootstrapQualifier';

/**
 * The asset options of one stack, with DefaultStackSynthesizer.bind's precedence: the synthesizer option, then the
 * stack's context, then the default. Bucket and repository names and both prefixes are specialized here.
 */
export interface StackAssetDestinations { qualifier: string; bucketName: string; repositoryName: string; bucketPrefix: string; dockerTagPrefix: string }
export function assetDestinationsFor(stack: cdk.Stack, opts: BridgeAssetOptions): StackAssetDestinations {
  const qualifier: string = opts.qualifier ?? stack.node.tryGetContext(BOOTSTRAP_QUALIFIER_CONTEXT) ?? DEFAULT_QUALIFIER;
  const spec = (t: string) => specialize(stack, qualifier, t);
  return {
    qualifier,
    bucketName: spec(opts.assetsBucketName ?? cdk.DefaultStackSynthesizer.DEFAULT_FILE_ASSETS_BUCKET_NAME),
    repositoryName: spec(opts.imageAssetsRepositoryName ?? cdk.DefaultStackSynthesizer.DEFAULT_IMAGE_ASSETS_REPOSITORY_NAME),
    bucketPrefix: spec(opts.bucketPrefix ?? cdk.DefaultStackSynthesizer.DEFAULT_FILE_ASSET_PREFIX),
    dockerTagPrefix: spec(opts.dockerTagPrefix ?? cdk.DefaultStackSynthesizer.DEFAULT_DOCKER_ASSET_PREFIX),
  };
}

/**
 * aws-cdk's StringSpecializer.specialize: ${Qualifier} always, account/region only when the stack env is concrete (the
 * rest stays a placeholder: cdk-assets fills it from its credentials at publish time, and the location returned to the
 * L2 becomes Fn::Sub → cfncompat sub).
 */
function specialize(stack: cdk.Stack, qualifier: string, template: string): string {
  let name = template.replace(/\$\{Qualifier\}/g, qualifier);
  if (!cdk.Token.isUnresolved(stack.account)) { name = name.replace(/\$\{AWS::AccountId\}/g, stack.account); }
  if (!cdk.Token.isUnresolved(stack.region)) { name = name.replace(/\$\{AWS::Region\}/g, stack.region); }
  return name;
}

const responseBuckets = new WeakMap<StackBridge, string>();

/**
 * Response transport for cfncompat_custom_resource: lazily, one awscc_s3_bucket per stack. cfncompat deletes each
 * response object after reading it; the 1-day expiration only sweeps objects left by a timed-out handler
 * (awscc_s3_bucket has no force_destroy, so a leftover object would block destroy until it expires).
 */
export function responseBucketFor(b: StackBridge, opts: BridgeAssetOptions): string {
  if (opts.customResourceResponseBucket) { return opts.customResourceResponseBucket; }
  let name = responseBuckets.get(b);
  if (!name) {
    const K = ccClass(generated('AWS::S3::Bucket'));
    const tags = Object.entries(b.cdkStack.tags.tagValues()).filter(([k]) => !k.startsWith('aws:')).map(([key, value]) => ({ key, value }));
    const res = new K(b.tfStack, 'CfncompatResponses', {
      lifecycleConfiguration: { rules: [{ id: 'expire-leftover-responses', status: 'Enabled', expirationInDays: 1 }] },
      ...(tags.length ? { tags } : {}),
    });
    res.overrideLogicalId('cfncompat_responses');
    b.report.warnings.push('bridge-owned bucket cfncompat_responses added (custom-resource response transport; no CloudFormation counterpart)');
    responseBuckets.set(b, name = res.bucketName as string);
  }
  return name;
}

const signalBuckets = new WeakMap<StackBridge, string>();

/**
 * Signal transport for cfncompat_wait_condition_handle (cfncompat RFC 008): lazily, one versioned awscc_s3_bucket per
 * stack, separate from the response bucket (ruling 2026-11-13). Destroying a handle deletes every version under its
 * key, so the bucket is empty when Terraform destroys it after the handles.
 */
export function signalBucketFor(b: StackBridge, opts: BridgeAssetOptions): string {
  if (opts.signalBucket) { return opts.signalBucket; }
  let name = signalBuckets.get(b);
  if (!name) {
    const K = ccClass(generated('AWS::S3::Bucket'));
    const tags = Object.entries(b.cdkStack.tags.tagValues()).filter(([k]) => !k.startsWith('aws:')).map(([key, value]) => ({ key, value }));
    const res = new K(b.tfStack, 'CfncompatSignals', { versioningConfiguration: { status: 'Enabled' }, ...(tags.length ? { tags } : {}) });
    res.overrideLogicalId('cfncompat_signals');
    b.report.warnings.push('bridge-owned bucket cfncompat_signals added (versioned; cfn-signal transport of the wait-condition handles; no CloudFormation counterpart)');
    signalBuckets.set(b, name = res.bucketName as string);
  }
  return name;
}
