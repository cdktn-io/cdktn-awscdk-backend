/**
 * cfncompat pseudo parameters, AZs, SSM-typed parameter and provider functions, with no AWS resource: every value
 * is a stack output the test compares with what the emulator's services report.
 * Usage: tsx pseudo.ts <outdir>
 */
import * as cdk from 'aws-cdk-lib';
import { CdktnSynthesisBackend } from '@cdktn/awscdk-backend';

const [outdir] = process.argv.slice(2);
const app = new cdk.App({
  outdir,
  synthesisBackendBeta1: new CdktnSynthesisBackend({ region: 'us-east-1', retainPolicy: (process.env.BRIDGE_RETAIN_POLICY || undefined) as any }),
  context: { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' } },
});
const s = new cdk.Stack(app, 'Pseudo');
const p = new cdk.CfnParameter(s, 'FromSsm', { type: 'AWS::SSM::Parameter::Value<String>', default: '/t1/pseudo/value' });
const out = (id: string, value: string) => new cdk.CfnOutput(s, id, { value });
out('Account', s.account);
out('Region', s.region);
out('Partition', s.partition);
out('UrlSuffix', s.urlSuffix);
out('StackName', s.stackName);
out('StackId', s.stackId);
out('Azs', cdk.Fn.join(',', cdk.Fn.getAzs()));
out('Sub', cdk.Fn.sub('${AWS::Region}/${AWS::AccountId}/${AWS::Partition}'));
out('Base64', cdk.Fn.base64('hello'));
out('Cidr', cdk.Fn.select(1, cdk.Fn.cidr('10.0.0.0/16', 4, '8')));
out('SsmValue', p.valueAsString);
app.synth();
