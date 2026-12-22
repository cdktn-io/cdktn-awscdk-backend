# Assets

Uploading is the asset pipeline's job (`cdk deploy` through the CLI fork, [cli.md](cli.md#assets), or standalone
`cdk-assets`), never a Terraform resource (`bridge/src/assets.ts`, the synthesizer's
`addFileAsset` / `addDockerImageAsset`). The bound synthesizer records each asset in a standard asset manifest
(`<artifactId>.assets.json`, aws-cdk's `AssetManifestBuilder`) and returns the location stock gives the construct:

- **Same as `DefaultStackSynthesizer`:** the entry's source (directory or executable; build args, contexts, secrets,
  ssh, target, file, network mode, platform, outputs, cache options), the asset id (`<assetName>-<hash>` when named),
  the destinations (bootstrap bucket `cdk-<qualifier>-assets-<account>-<region>`, object key = hash; bootstrap ECR
  repository `cdk-<qualifier>-container-assets-<account>-<region>`, image tag = `<dockerTagPrefix><hash>`), the
  `region` when the stack's is concrete, and the location expressions (image URI
  `<account>.dkr.ecr.<region>.<urlSuffix>/<repository>:<tag>`).
- **Different, as `CliCredentialsStackSynthesizer`:** no `assumeRoleArn` (publishing uses the caller's credentials), so
  the destination key's hash suffix differs; no bootstrap-version check; no template file entry (there is no
  template). Executable file assets are refused; executable image sources (`TarballImageAsset`) are supported.
- **Rendering:** account and region are specialized when the stack env is concrete; otherwise the placeholders stay in
  the manifest (cdk-assets fills them from its credentials) and the location becomes `provider::cfncompat::sub` over
  the `cfncompat_pseudo_parameters` data source (account, region, URL suffix). Publish in the provider's region.
- Options: `assetsBucketName`, `imageAssetsRepositoryName`, `bucketPrefix`, `dockerTagPrefix`, `qualifier`, with
  `DefaultStackSynthesizer`'s precedence and specialization: the qualifier is the option, else the stack's context
  `@aws-cdk/core:bootstrapQualifier` (`cdk.json`; read when the stack is constructed), else `hnb659fds`; `${Qualifier}`
  and a concrete env's account and region are filled into names and prefixes. No role ARN or bootstrap-version SSM
  parameter is written (no publishing role, no version check). A nested stack's assets go to its root's manifest. The
  deprecated `DockerImageAsset.repositoryName` changes only the hash, as in stock.
- **A stack's explicit `synthesizer`** (`bridge/src/requested-synthesizer.ts`; needs the seam's
  `SynthesisBackendSupportBeta1.requestedStackSynthesizer`, else the stack fails as before with
  `TemplateRequiresCloudFormationBackend`): the seam binds the cdktn synthesizer and hands the explicit one over. A
  `CliCredentialsStackSynthesizer` or `DefaultStackSynthesizer` is honoured for its asset destinations (`qualifier`,
  `fileAssetsBucketName`, `imageAssetsRepositoryName`, `bucketPrefix`, `dockerTagPrefix`), which win over the backend
  options above; the asset manifest equals stock `CliCredentialsStackSynthesizer`'s with the same props, minus the template
  entry (`evidence/probes/probes-synthesizer.json`). `DefaultStackSynthesizer`'s `generateBootstrapVersionRule`,
  `bootstrapStackVersionSsmParameter`, `useLookupRoleForStackOperations` and `fileAssetKeyArnExportName` are
  CloudFormation-only: dropped, with a report warning. Any role prop (deploy, CloudFormation execution, lookup, file or
  image publishing role, external id, additional options) is refused. So is every other synthesizer, subclasses included.

Exceptions and their exit conditions: [debt-ledger.md](debt-ledger.md).
