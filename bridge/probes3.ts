/** Loudness probes for the custom-resource / asset additions (apps D-F). */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as ecrAssets from 'aws-cdk-lib/aws-ecr-assets';
import { CdktnSynthesisBackend } from '@cdktn/awscdk-backend';
import { probeSet } from './test/semantic/harness';

const { probe: caseOf, outRoot: dir } = probeSet('probes3', 'probes3');
function probe(name: string, fn: (s: cdk.Stack) => void) {
  caseOf(name, () => {
    const app = new cdk.App({ outdir: path.join(dir, name), synthesisBackendBeta1: new CdktnSynthesisBackend({ region: 'us-east-1' }), context: { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' } } });
    const s = new cdk.Stack(app, 'Probe');
    fn(s); app.synth();
    return 'synthesized';
  });
}
fs.mkdirSync(path.join(dir, 'docker'), { recursive: true });
fs.writeFileSync(path.join(dir, 'docker', 'Dockerfile'), 'FROM scratch\n'); // the asset must exist for the bridge to see it
probe('docker-asset', s => { new ecrAssets.DockerImageAsset(s, 'Img', { directory: path.join(dir, 'docker') }); });
probe('raw-getatt', s => { new cdk.CfnResource(s, 'Q', { type: 'AWS::SQS::Queue', properties: { QueueName: { 'Fn::GetAtt': ['X', 'Y'] } } }); });
probe('cr-no-token', s => { new cdk.CfnResource(s, 'C', { type: 'Custom::Thing', properties: { A: 1 } }); });
probe('cr-timeout-range', s => { new cdk.CfnResource(s, 'C', { type: 'Custom::Thing', properties: { ServiceToken: 'arn:aws:lambda:us-east-1:000000000000:function:x', ServiceTimeout: 7200 } }); });
