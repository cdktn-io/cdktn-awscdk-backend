/**
 * Points a synthesized stack at the emulator without changing the bridge output: writes
 * emulator_override.tf.json next to cdk.tf.json. Terraform/OpenTofu merge override files block by block, so each
 * provider configuration of the stack (by alias) gets an `endpoints` block and keeps its region and every other
 * argument. The backend is left alone: tests that want S3 state set it through the bridge's own `backend` option.
 */
const fs = require('fs');
const path = require('path');

const ENDPOINTS = {
  awscc: ['cloudcontrolapi', 'iam', 'sts'],
  cfncompat: ['ec2', 'lambda', 's3', 'secretsmanager', 'sns', 'ssm', 'sts'],
};

function writeOverride(stackDir, endpointUrl) {
  const tf = JSON.parse(fs.readFileSync(path.join(stackDir, 'cdk.tf.json'), 'utf8'));
  const provider = {};
  for (const [name, blocks] of Object.entries(tf.provider || {})) {
    if (!ENDPOINTS[name]) throw new Error(`${stackDir}: provider ${name} has no emulator endpoint mapping (lib/override.js)`);
    provider[name] = (Array.isArray(blocks) ? blocks : [blocks]).map(b => ({
      ...(b.alias ? { alias: b.alias } : {}),
      endpoints: Object.fromEntries(ENDPOINTS[name].map(s => [s, endpointUrl])),
    }));
  }
  const file = path.join(stackDir, 'emulator_override.tf.json');
  fs.writeFileSync(file, JSON.stringify({ provider }, null, 1) + '\n');
  return file;
}

module.exports = { writeOverride, ENDPOINTS };
