#!/usr/bin/env node
/**
 * Reproducible app lists (sorted, every Nth; no randomness):
 *   lists/all.txt           every integ.*.ts under framework-integ/test (sorted)
 *   lists/ecs-patterns.txt  all aws-ecs-patterns apps
 *   lists/sample.txt        stratified sample of the rest: per module quota = round(n * r * w), w = 1.5 for priority
 *                           modules else 0.5 (modules with < 5 apps get none); r found by bisection so the quotas sum
 *                           to ~105; within a module, every ceil(n/quota)-th app starting at the middle of the stride.
 */
const fs = require('fs');
const path = require('path');
if (!process.env.COV_FORK) { console.error('set COV_FORK to the aws-cdk fork checkout'); process.exit(2); }
const ROOT = path.join(process.env.COV_FORK, 'packages/@aws-cdk-testing/framework-integ/test');
const TARGET = Number(process.argv[2] || 105);
const PRIORITY = new Set(['aws-ec2', 'aws-lambda', 'aws-s3', 'aws-iam', 'aws-sqs', 'aws-sns', 'aws-dynamodb', 'aws-stepfunctions', 'aws-stepfunctions-tasks',
  'aws-events', 'aws-events-targets', 'aws-ecs', 'aws-elasticloadbalancingv2', 'aws-apigateway', 'aws-apigatewayv2', 'aws-apigatewayv2-integrations', 'aws-rds',
  'aws-cloudfront', 'aws-kms', 'aws-logs', 'aws-ssm', 'custom-resources', 'core']);

function walk(d, out) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/^integ\..*\.ts$/.test(e.name) && !e.name.endsWith('.d.ts')) out.push(path.relative(ROOT, p));
  }
}
const all = []; walk(ROOT, all); all.sort();
const mod = f => f.split('/')[0];
const byMod = {}; for (const f of all) (byMod[mod(f)] ||= []).push(f);

const ecs = byMod['aws-ecs-patterns'] || [];
const pool = Object.entries(byMod).filter(([m]) => m !== 'aws-ecs-patterns');
const quota = (r) => Object.fromEntries(pool.map(([m, fs_]) => [m, fs_.length < 5 ? 0 : Math.max(1, Math.round(fs_.length * r * (PRIORITY.has(m) ? 1.5 : 0.5)))]));
let lo = 0, hi = 1;
for (let i = 0; i < 60; i++) { const r = (lo + hi) / 2; const s = Object.values(quota(r)).reduce((a, b) => a + b, 0); if (s < TARGET) lo = r; else hi = r; }
const q = quota(hi);
const sample = [];
for (const [m, files] of pool) {
  const k = q[m]; if (!k) continue;
  const stride = files.length / k;
  for (let i = 0; i < k; i++) sample.push(files[Math.min(files.length - 1, Math.floor(stride * i + stride / 2))]);
}
sample.sort();
fs.mkdirSync(path.join(__dirname, 'lists'), { recursive: true });
const w = (n, a) => fs.writeFileSync(path.join(__dirname, 'lists', n), a.join('\n') + '\n');
w('all.txt', all); w('ecs-patterns.txt', ecs); w('sample.txt', sample);
console.log(`all=${all.length} ecs-patterns=${ecs.length} sample=${sample.length} modules-in-sample=${new Set(sample.map(mod)).size}`);
