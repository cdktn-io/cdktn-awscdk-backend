// Convert a bridge cdk.tf.json into an all-terraform_data stand-in (no provider, no AWS), keeping the bridge's lifecycle
// blocks, depends_on and reference graph. Usage: node e2e-standin.js <cdk.tf.json> <out main.tf.json>
// Adapted from the independent verifier's converter (research/verify-update-policy-and-docker-assets.md, finding 4).
// Model of awscc (every computed attribute UseStateForUnknown, schema f7a7625a):
// - a reference to any awscc attribute -> terraform_data.<name>.id (stable on update, new on replace);
//   launch_template_data -> .input.launch_template_data (known at plan, as an awscc config value);
// - a custom resource -> terraform_data with input { gen = var.cr_gen, value = "same" }: its data["Value"] is
//   .output.value, unknown at plan whenever var.cr_gen changes and then resolving to the same "same";
// - a security group -> triggers_replace = [var.sg_gen] (var.sg_gen changes = the group is replaced);
// - createOnly: the ASG reference of hooks/warm pools/scaling policies/scheduled actions/capacity providers, the whole
//   launch configuration, the launch template name -> triggers_replace. Everything else -> input (update in place).
// Knobs: var.svc_count (an unrelated change), var.cr_gen, var.sg_gen.
const fs = require('fs');
const [src, dst] = process.argv.slice(2);
const t = JSON.parse(fs.readFileSync(src, 'utf8'));
const out = { variable: { cr_gen: { type: 'string', default: '1' }, sg_gen: { type: 'string', default: '1' }, svc_count: { type: 'number', default: 1 } }, resource: { terraform_data: {} } };
const R = out.resource.terraform_data;
const CREATE_ONLY_ASG = { awscc_autoscaling_lifecycle_hook: 'auto_scaling_group_name', awscc_autoscaling_warm_pool: 'auto_scaling_group_name', awscc_autoscaling_scaling_policy: 'auto_scaling_group_name', awscc_autoscaling_scheduled_action: 'auto_scaling_group_name' };
const rw = s => s
  .replace(/provider::cfncompat::base64\(/g, 'base64encode(')
  .replace(/provider::cfncompat::select\(([^,]+),\s*/g, 'element(' + '__LIST__,$1)__SEL__(') // placeholder, fixed below
  .replace(/data\.cfncompat_availability_zones\.azs\.[a-z_]+/g, '["us-east-1a","us-east-1b"]')
  .replace(/data\.cfncompat_ssm_parameter_value\.[A-Za-z0-9_]+\.[a-z_]+/g, '"ami-12345678"')
  .replace(/data\.cfncompat_pseudo_parameters\.pseudo\.([a-z_]+)/g, '"pseudo-$1"')
  .replace(/cfncompat_custom_resource\.([A-Za-z0-9_]+)\.data\["[A-Za-z0-9]+"\]/g, 'terraform_data.$1.output.value')
  .replace(/cfncompat_custom_resource\.([A-Za-z0-9_]+)\.[a-z_]+/g, 'terraform_data.$1.id')
  .replace(/awscc_[a-z0-9_]+\.([A-Za-z0-9_]+)\.launch_template_data/g, 'terraform_data.$1.input.launch_template_data')
  .replace(/awscc_[a-z0-9_]+\.([A-Za-z0-9_]+)\.[a-z_]+(\[[^\]]*\])?(\.[a-z_]+)*/g, 'terraform_data.$1.id')
  .replace(/(awscc_[a-z0-9_]+|cfncompat_custom_resource)\.([A-Za-z0-9_]+)/g, 'terraform_data.$2');
// select(i, list) -> element(list, i): on the expression strings with a tiny parser
function fixSelect(s) {
  let i;
  while ((i = s.indexOf('element(__LIST__,')) >= 0) {
    const a0 = i + 'element(__LIST__,'.length;
    const sel = s.indexOf(')__SEL__(', a0);
    const idx = s.slice(a0, sel);
    const p = sel + ')__SEL__('.length; let depth = 1, j = p;
    for (; j < s.length && depth; j++) { if ('([{'.includes(s[j])) depth++; else if (')]}'.includes(s[j])) depth--; }
    s = s.slice(0, i) + `element(${s.slice(p, j - 1)}, ${idx})` + s.slice(j);
  }
  return s;
}
const walk = v => typeof v === 'string' ? fixSelect(rw(v)) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v;
for (const [type, byName] of Object.entries(t.resource)) {
  for (const [name, body0] of Object.entries(byName)) {
    if (R[name]) throw new Error('name clash ' + name);
    const { '//': _c, lifecycle, depends_on, provider, for_each, count, ...props } = body0;
    if (type === 'terraform_data') { R[name] = walk({ ...props, ...(lifecycle ? { lifecycle } : {}) }); if (lifecycle?.replace_triggered_by) R[name].lifecycle.replace_triggered_by = lifecycle.replace_triggered_by.map(rw); continue; }
    const r = {};
    if (for_each !== undefined) r.for_each = walk(for_each);
    let input = walk(props);
    if (type === 'cfncompat_custom_resource') { input = { gen: '${var.cr_gen}', value: 'same' }; }
    if (type === 'awscc_ecs_service') { input.desired_count = '${var.svc_count}'; }
    let tr;
    if (CREATE_ONLY_ASG[type]) { tr = [input[CREATE_ONLY_ASG[type]]]; }
    if (type === 'awscc_ecs_capacity_provider') { tr = [input.auto_scaling_group_provider?.auto_scaling_group_arn]; }
    if (type === 'awscc_autoscaling_launch_configuration') { tr = [JSON.stringify(input)]; }
    if (type === 'awscc_ec2_launch_template' && input.launch_template_name) { tr = [input.launch_template_name]; }
    if (type === 'awscc_ec2_security_group') { tr = ['${var.sg_gen}']; }
    r.input = input;
    if (tr) r.triggers_replace = tr;
    const lc = lifecycle ? { ...lifecycle } : undefined;
    if (lc?.replace_triggered_by) lc.replace_triggered_by = lc.replace_triggered_by.map(x => rw(x));
    if (lc?.ignore_changes) lc.ignore_changes = ['input'];
    if (lc) r.lifecycle = lc;
    if (depends_on) r.depends_on = depends_on.map(x => rw(x));
    R[name] = r;
  }
}
fs.writeFileSync(dst, JSON.stringify(out, null, 1));
