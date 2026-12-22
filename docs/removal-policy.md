# DeletionPolicy and UpdateReplacePolicy (`retainPolicy`)

aws-cdk's `RemovalPolicy.RETAIN` writes `DeletionPolicy: Retain` and `UpdateReplacePolicy: Retain`;
`RETAIN_ON_UPDATE_OR_DELETE` writes `RetainExceptOnCreate` and `Retain`; `SNAPSHOT` writes `Snapshot` twice. Many L2s
(buckets, tables, log groups, user pools) retain by default. The synthesizer option `retainPolicy` decides what a
retaining `DeletionPolicy` becomes:

| `retainPolicy` | Retaining `DeletionPolicy` becomes | `destroy` | Version floor |
|---|---|---|---|
| `'forget'` (default) | `lifecycle { destroy = false }` | forgets the object: removed from state, left in AWS | terraform 1.16.3, OpenTofu 1.12.4 |
| `'record'` | nothing | deletes it | none |
| `'prevent_destroy'` | `lifecycle { prevent_destroy = true }` (also for `UpdateReplacePolicy` alone) | refuses to plan | none |

```ts
new CdktnSynthesisBackend({ region: 'us-east-1', retainPolicy: 'record' })
```

Any other value is refused when the backend is constructed.

Each case is a loss in the stack's report (`reportFor(stack).losses`), one per resource, so every retained resource
is listed with what differs from CloudFormation. Under `forget`:

- **Retaining values:** `Retain`, `RetainExceptOnCreate`, and `Snapshot` on the types that support it
  (`SNAPSHOT_TYPES`: RDS, DocDB, Neptune, Redshift, ElastiCache, EC2 volumes). `Snapshot` keeps the resource itself;
  no snapshot is taken. `Snapshot` on another type is ignored by CloudFormation, which deletes it: so does `destroy`.
- **Replacement:** with `destroy = false` both tools forget the old object and create the new one
  (`forget+create`, terraform 1.17.0 and OpenTofu 1.12.4/1.13.2): this matches `UpdateReplacePolicy: Retain`, except
  that the old object is forgotten before the new one is created. With `UpdateReplacePolicy: Delete` the old object is
  still kept (a loss); `UpdateReplacePolicy: Retain` without a retaining `DeletionPolicy` is dropped (a loss).
- **Removal from the app:** Terraform keeps `lifecycle` only in the configuration, so a resource removed from the app is
  deleted at the next apply; OpenTofu records `destroy = false` in state and forgets it.
- **Version floor:** `destroy` in a resource's `lifecycle` exists from Terraform 1.16.0
  ([changelog](https://github.com/hashicorp/terraform/blob/v1.16/CHANGELOG.md), #38784) and OpenTofu 1.12.0
  ([changelog](https://github.com/opentofu/opentofu/blob/v1.12/CHANGELOG.md), #3409), but the first releases fail to
  plan the replacement of such a resource: Terraform before 1.16.3 with `create_before_destroy` (hashicorp/terraform#39088),
  OpenTofu before 1.12.4 with a saved plan (`invalid change action ForgetThenCreate`, opentofu/opentofu#4324; the
  engine always saves plans). The bridge sets the typed `lifecycle.destroy` of cdktn core
  ([cdk-terrain#673](https://github.com/open-constructs/cdk-terrain/pull/673)), which checks it against `targetVersions`
  at synth: a range that admits terraform below 1.16.3 or OpenTofu below 1.12.4 fails the synth (the bridge adds
  `retainPolicy: 'record'` as the way out to the message). A stack under `forget`
  that declares no `targetVersions` gets terraform `>=1.16.3` and OpenTofu `>=1.12.4` from the bridge, whether or not it
  retains anything: context can only be set when the stack is constructed. Core writes the targets into the
  `required_version` of `settings.tf.json` / `settings.tofu.json`; older tools then stop at `init`, and the engine at its
  version check.
- **Destroy exit code:** `tofu destroy`, and `tofu apply` of a destroy plan, exit 1 after forgetting ("Destroy was
  successful but left behind forgotten instances") unless given `-suppress-forget-errors` (OpenTofu 1.12.0+, on both
  commands); Terraform exits 0 with a warning. The engine passes the flag to OpenTofu and lists the forgotten
  addresses after each apply ([cli.md](cli.md)).
- **Nested stacks:** a retaining `DeletionPolicy` on the `AWS::CloudFormation::Stack` of a flattened nested stack applies
  to its resources ([nested-stacks.md](nested-stacks.md)).

Evidence: `bridge/probes-retain.ts` (`evidence/probes/probes-retain.json`; every case passes both tools' `validate`,
`evidence/retain/validate.txt`) and `bridge/e2e-retain-forget.sh` (local `terraform_data` on both tools, by release:
`evidence/retain/e2e-retain-forget.txt`). On the local emulator, T1 test `retain-forget-default` (DynamoDB table and
SQS queue, both tools) shows a rename forgetting the old table and destroy leaving the table with empty state; the
rest of the emulator tier synthesizes with `'record'` so that its leftover check still covers every resource
([emulator/README.md](../emulator/README.md)).

Exceptions and their exit conditions: [debt-ledger.md](debt-ledger.md).
