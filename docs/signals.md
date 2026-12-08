# Signals (CreationPolicy, WaitCondition)

`bridge/src/signals.ts` and `StackBridge.prepareSignals` map [cfncompat RFC 008](https://github.com/cdktn-io/terraform-provider-cfncompat/blob/main/RFCs/008-resource-signal-polyfill.md). Signal stacks pin cfncompat
`0.4.0-dev.rfc008`: a build of cfncompat `main` (unreleased, carries RFC 008 and RFC 009) made with
`go build -ldflags "-X main.version=0.4.0-dev.rfc008"`; `PLUGIN_DIR` must hold it.

- **Mapped:**
  - `CreationPolicy.ResourceSignal` on `AWS::EC2::Instance` and `AWS::AutoScaling::AutoScalingGroup` becomes
    `cfncompat_wait_condition_handle` `<lid>_SignalHandle` plus `cfncompat_wait_condition` `<lid>_Signal`, with
    `target`, `signal_count` and `timeout` in seconds. `AutoScalingCreationPolicy.MinSuccessfulInstancesPercent`
    becomes `target.min_successful_instances_percent` (passed through).
  - The L1 `WaitConditionHandle`/`WaitCondition` map 1:1. `Ref` of the handle is its `url`, and an output with it is
    sensitive. `GetAtt Data` is `data`. A WaitCondition with a CreationPolicy gets an implicit handle.
- **User data rewrite:** Linux shell only. The bridge rewrites the instance's `UserData`, or the launch template's or
  launch configuration's.
  - `cfn-signal ... --stack <this stack> --resource <lid>` becomes `cfn-signal <kept options> '<handle url>'`.
  - `cfn-init ... --resource <lid>` reads `/var/lib/cfncompat/<lid>.json`, which a quoted heredoc writes just before it
    from the resource's `AWS::CloudFormation::Init` metadata (jsonencode). The metadata is always inlined
    into the user data; there is no other transport for it.
  - User data that would exceed 16,384 bytes after the rewrite is a synth error naming the resource and the size. The
    count is the literal bytes, plus 2,048 per URL, plus the metadata as Terraform will encode it. A deploy-time value
    (in the metadata or the user data) counts its literal text (the pieces of a join or `Fn::Sub`) and 0 bytes for the
    rest; the report lists how many such values a holder has (`userDataUnknown`), and within 1 KB of the limit they
    add a warning.
  - Lines naming a resource that is not a signal target are left unchanged, with a warning (the EKS corpus lines).
  - User data the rewrite cannot parse (`Fn::Sub`, as in CloudFormation templates and `CfnInclude`, or a helper inside
    MultipartUserData) is attributed by the `--resource`/`-r` words in its text. Naming a signal target refuses that
    target; naming neither a target nor a resource with Init metadata leaves it unchanged with a warning.
- **Ordering:** whatever references the target, depends on it or outputs it gets `depends_on` the wait. The target's
  own inputs do not, so there is no cycle. A flattened nested stack counts as one resource, as in CloudFormation. If
  its parameters read the target, or it `DependsOn` the target, every resource in it waits. A resource or output that
  reads one of its outputs, or `DependsOn` it, waits for every signal inside it.
- **The handle's `generation`:** a sha256 of the target's create-only properties (awscc 1.109.0, unchanged through 1.112.0). A property that
  depends on the user data holding the handle URL is left out, as a recorded loss (see Timeouts).
- **Bucket:** a versioned bucket per top-level stack (nested stacks use their root's),
  `awscc_s3_bucket.cfncompat_signals`, separate from the custom-resource response bucket. Option
  `signalBucket` uses an existing versioned bucket for every handle instead (probe `signal-bucket-option`).
- **Timeouts:** `expires_in` is always 604800 and a `Timeout` outside 1-43200 s is a synth error. So a wait created
  with its handle passes the provider's URL-expiry pre-check with at least 6.5 days to spare, unless Terraform signs with
  temporary credentials that expire sooner. The URL is signed once, when the handle is created. A wait re-created without
  its handle is checked against that old expiry, so it fails from 7 days minus its timeout after the handle's creation,
  until the handle is replaced (`terraform apply -replace=<handle>`). That happens on a re-apply after a failed or
  timed-out wait, on a ReplacingUpdate replacement of a group (the new group's name changes `target.id`, while the
  handle has no generation: the group's create-only properties are unset, and the launch configuration or template
  holds the URL, so it would be a cycle), and on an instance replaced through a create-only property left out of the
  generation. Each case is a recorded loss.
- **CDK's grant stays:** CDK's `cloudformation:SignalResource`/`DescribeStackResource` grant is inert and left in place.
- **Refused:**
  - Windows user data and MIME or cloud-config user data.
  - Lines the lexer cannot prove are commands: continuations, an earlier heredoc, substitutions, redirections, an
    unknown option, a non-literal `--resource`, or another stack.
  - A target with no line ("nothing signals").
  - A non-ISO or deploy-time timeout, or `Count` < 1.
  - `AutoScalingCreationPolicy` without `ResourceSignal`.
  - `Ref` of a WaitCondition, and a WaitCondition with both a CreationPolicy and a `Handle`.

  `--drop` turns a refused target into a loss. A refused line tied to no target (a non-literal `--resource`, the
  cfn-init line of a resource that is not a target) stays as written, with a warning, as for any line the rewrite does not handle. A
  target left without a rewritten line is then dropped as "nothing signals". The 16 KB error stays. The
  rolling-update signal fields and `CodeDeployLambdaAliasUpdate` stay refused with their existing messages.
- **Evidence:**
  - `bridge/probes-signals.ts` has 57 cases (33 synthesize). All 33 pass `terraform validate` 1.17.0 and `tofu
    validate` 1.13.2 (`validate-signals.sh`, `evidence/signals/validate.txt`, with a negative control). The probe
    line includes the losses, warnings and user-data sizes of flattened nested stacks.
  - Sweep: `coverage/results-rfc008/rfc008.md`.
  - Emulator: not covered yet (`emulator/README.md`).
