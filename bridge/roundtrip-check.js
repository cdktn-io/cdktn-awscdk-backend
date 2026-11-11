// Builds validate/roundtrip/main.tf.json from the probe outputs (refs swapped for literals, the cfncompat
// base64 swapped for base64encode) and prints the expression whose console result must equal TRICKY.
const fs = require('fs');
const t = require('./out/probe-roundtrip/terraform/stacks/P/cdk.tf.json');
const sw = s => s
  .replace('${awscc_sqs_queue.Q63C6E3AB.queue_name}', 'QN')
  .replace('awscc_sqs_queue.Q63C6E3AB.queue_name', '"QN"') // the join() form (bridge on cfnText)
  .replace('awscc_sqs_queue.Q63C6E3AB.arn', '"ARN"')
  .replace('provider::cfncompat::base64', 'base64encode');
const locals = Object.fromEntries(Object.entries(t.output).map(([k, v]) => [k, sw(v.value)]));
fs.mkdirSync('validate/roundtrip', { recursive: true });
fs.writeFileSync('validate/roundtrip/main.tf.json', JSON.stringify({ locals }, null, 1));
fs.writeFileSync('validate/roundtrip/c.txt', 'jsonencode([local.Plain, local.InConcat, jsondecode(local.InJson).t, base64decode(local.InFn)])\n');
if (process.argv[2]) {
  const tricky = JSON.parse(fs.readFileSync('out/probe-roundtrip/tricky.json', 'utf8'));
  const got = JSON.parse(JSON.parse(fs.readFileSync(process.argv[2], 'utf8').trim()));
  const want = [tricky, tricky + '|QN', tricky, tricky];
  got.forEach((g, i) => console.log(['Plain', 'InConcat', 'InJson', 'InFn'][i], g === want[i] ? 'EXACT' : `DIFF ${JSON.stringify(g)} vs ${JSON.stringify(want[i])}`));
}
