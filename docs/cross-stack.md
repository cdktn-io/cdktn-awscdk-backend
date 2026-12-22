# Cross-stack references

Between top-level stacks of one app, design B1 (`terraform_remote_state`):

- **Producer.** Every `Export` (a `CfnOutput` with `exportName`, `exportValue`, and the `ExportsOutput…` exports
  aws-cdk generates for a reference) is a Terraform output of the producer's root module; an `Export` inside a
  flattened nested stack is one too (`<prefix>_<lid>`). Outputs aws-cdk generates for a reference (`Exports/Output…`,
  a weak reference's `Publish/Output…`) carry the logical id and export name **stock aws-cdk gives them**
  (`ExportsOutputRefBucket239F7DF2`), recomputed with aws-cdk's own formula from the CloudFormation form of the
  reference; without that they would embed the bridge's internal reference rendering. Plain outputs are unchanged.
- **Consumer.** `Fn::ImportValue` of an export of another stack in the app, and `Fn::GetStackOutput` (weak
  references), read `data.terraform_remote_state.<producer>.outputs.<output>`, one data source per producer. Lists
  round-trip as in CloudFormation: aws-cdk joins with `||` on export and splits on import, the bridge renders both.
- **Scope.** As in CloudFormation, export names and stack names are matched among the app's stacks in the **same
  account and region** (an env-agnostic account matches any; `Fn::GetStackOutput` uses its `Region`). So one Stage
  per environment can export the same names. The same name twice in one account and region is a synth error naming
  both outputs. Export and import names built from tokens the bridge knows at synth (`Fn.join`/`Fn.sub` over
  `AWS::StackName`, region, account, pinned parameters) are folded; an export name only known at deploy (it refers
  to a resource) is still an output, with a warning that no stack can import it by name.
- **Backend.** The synthesizer option `backend: (tf, stack) => TerraformBackend` creates each stack's backend
  (default: `LocalBackend` with `path: terraform.tfstate`). The remote state is derived from the producer's backend
  element: `local` paths (and `workspace_dir`) are rebased from the producer's stack directory to the consumer's
  (`../<producer>/terraform.tfstate`); `s3` uses cdktn core's derivation (bucket, key, region, ... copied). Any
  other backend is a synth error naming it.
- **Sensitive.** An output is `sensitive` only when its value refers to a `NoEcho` parameter (Terraform requires
  it), and the consumer reads it through `sensitive()` (remote state drops the mark). Other exports are plain, as
  CloudFormation exports are: plans show the imported values. cdktn core marks every cross-stack output sensitive.
- **Order and metadata.** aws-cdk's stack dependencies become cdktn stack dependencies, so
  `cdk.out/terraform/manifest.json` lists them per stack, next to a new `imports` list (`producer`, `output`). The
  bridge report has `exports`, `imports` and `importValues`. An import whose producer aws-cdk did not record as a
  dependency (a literal `Fn.importValue`) gets one in the Terraform manifest, with a warning. A literal import of an
  export made in another Stage's assembly cannot be a dependency of this manifest: its `imports` entry carries
  `manifest`, the relative path to the producer's Terraform manifest, and the report warns to deploy that Stage first.
  Mutual imports (A imports B's export, B imports A's) are a bridge error naming both exports. Remote-state names
  that would collide (`Prod.Data`, `Prod_Data`) get a short hash suffix. No in-use guard: a stale output across
  states is the state layer's concern.
- **External exports.** `Fn::ImportValue` of a name no stack of the app exports is a synth error naming it, unless
  context `@cdktn/bridge:importValues` gives the value: `{"<export name>": "<value>"}` (a synth-time constant).
- **Not supported.** Cross-account references (aws-cdk asks the synthesizer for a CloudFormation execution role:
  a bridge error). Cross-region strong references keep working through aws-cdk's SSM writer/reader custom
  resources; cross-region weak ones read the state of the producer in that region like any weak reference. A
  reference across Stages stays aws-cdk's own error. The consumer must be able to read the producer's whole state.
- **cdktn core workarounds.** Core's `crossStackReference` refuses hosted stacks and `LocalBackend.getRemoteStateDataSource`
  uses the path verbatim; the bridge builds the outputs and data sources itself (`bridge/src/crossstack.ts`).

Exceptions and their exit conditions: [debt-ledger.md](debt-ledger.md).
