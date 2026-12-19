/**
 * List-valued SSM parameter probes. Usage: tsx probes-ssm-lists.ts <src|copy-of-src> <outdir>
 * An `AWS::SSM::Parameter::Value<T>` parameter whose inner type T is a list (List<String>, CommaDelimitedList,
 * List<AWS::...>) reads cfncompat_ssm_parameter_list_value and resolves to its `values`; any other T reads the scalar
 * cfncompat_ssm_parameter_value. Each case prints OK/ERROR, the SSM data sources and where the value lands.
 * `validate-ssm-lists.sh` runs terraform/tofu validate on every case that synthesizes.
 */
import * as fs from 'fs';
import * as path from 'path';
import * as cdk from 'aws-cdk-lib';
import * as ec2 from 'aws-cdk-lib/aws-ec2';
import * as rds from 'aws-cdk-lib/aws-rds';
import * as ssm from 'aws-cdk-lib/aws-ssm';
const [srcDir, outRoot] = process.argv.slice(2);
const bridge = require(`./${srcDir}`);
const PINS = '@cdktn/bridge:parameterValues';

function run(name: string, f: (s: cdk.Stack) => any, show: (t: any, s: cdk.Stack) => any, context: Record<string, any> = {}) {
  const outdir = path.join(outRoot, name);
  fs.rmSync(outdir, { recursive: true, force: true });
  const app = new cdk.App({ outdir, synthesisBackendBeta1: new bridge.CdktnSynthesisBackend({ region: 'us-east-1' }), context: { targetVersions: { terraform: '>=1.8.0', opentofu: '>=1.7.0' }, ...context } });
  try {
    const s = new cdk.Stack(app, 'P');
    f(s);
    app.synth();
    const t = JSON.parse(fs.readFileSync(path.join(outdir, 'terraform', 'stacks', 'P', 'cdk.tf.json'), 'utf8'));
    console.log(name, 'OK', JSON.stringify(show(t, s)));
  } catch (e: any) { console.log(name, 'ERROR', String(e.message).split('\n')[0].slice(0, 300)); }
}
/** the SSM data sources, without metadata */
const ssmData = (t: any) => Object.fromEntries(Object.entries<any>(t.data ?? {}).filter(([k]) => k.startsWith('cfncompat_ssm_'))
  .map(([k, v]) => [k, Object.fromEntries(Object.entries<any>(v).map(([n, d]) => { const { '//': _, ...rest } = d; return [n, rest]; }))]));
const firstOf = (t: any, type: string) => Object.values<any>(t.resource[type])[0];
const outputs = (t: any) => Object.fromEntries(Object.entries<any>(t.output ?? {}).map(([k, v]) => [k, v.value]));
const parameters = (s: cdk.Stack) => bridge.reportFor(s).parameters;
const subnetGroup = (s: cdk.Stack, subnetIds: string[]) => new rds.CfnDBSubnetGroup(s, 'Sg', { dbSubnetGroupDescription: 'd', subnetIds });

// 1. StringListParameter.valueForTypedListParameter with an AWS-specific type: as a list prop, through Fn.select and Fn.join
run('typed-list-subnets', s => {
  const ids = ssm.StringListParameter.valueForTypedListParameter(s, '/net/private-subnet-ids', ssm.ParameterValueType.AWS_EC2_SUBNET_ID);
  subnetGroup(s, ids);
  new ec2.CfnNetworkInterface(s, 'Eni', { subnetId: cdk.Fn.select(0, ids) });
  new cdk.CfnOutput(s, 'Joined', { value: cdk.Fn.join(',', ids) });
}, (t, s) => ({ data: ssmData(t), subnetIds: firstOf(t, 'awscc_rds_db_subnet_group').subnet_ids, eniSubnet: firstOf(t, 'awscc_ec2_network_interface').subnet_id, outputs: outputs(t), parameters: parameters(s) }));

// 2. the default type (List<String>) through Fn.select into an output
run('typed-list-string', s => {
  const xs = ssm.StringListParameter.valueForTypedListParameter(s, '/app/origins');
  new cdk.CfnOutput(s, 'First', { value: cdk.Fn.select(1, xs) });
}, t => ({ data: ssmData(t), outputs: outputs(t) }));

// 3. a CfnParameter of type AWS::SSM::Parameter::Value<List<AWS::EC2::Subnet::Id>>
run('cfnparam-subnet-list', s => {
  const p = new cdk.CfnParameter(s, 'Subnets', { type: 'AWS::SSM::Parameter::Value<List<AWS::EC2::Subnet::Id>>', default: '/net/subnets' });
  subnetGroup(s, p.valueAsList);
}, (t, s) => ({ data: ssmData(t), subnetIds: firstOf(t, 'awscc_rds_db_subnet_group').subnet_ids, parameters: parameters(s) }));

// 4. AWS::SSM::Parameter::Value<CommaDelimitedList>
run('cfnparam-commadelimited', s => {
  const p = new cdk.CfnParameter(s, 'Names', { type: 'AWS::SSM::Parameter::Value<CommaDelimitedList>', default: '/app/names' });
  new cdk.CfnOutput(s, 'Joined', { value: cdk.Fn.join('+', p.valueAsList) });
}, t => ({ data: ssmData(t), outputs: outputs(t) }));

// 5. a scalar SSM type still reads the scalar data source
run('scalar-image-id', s => {
  const ami = ssm.StringParameter.valueForTypedStringParameterV2(s, '/ami/al2023', ssm.ParameterValueType.AWS_EC2_IMAGE_ID);
  new cdk.CfnOutput(s, 'Ami', { value: ami });
}, (t, s) => ({ data: ssmData(t), outputs: outputs(t), parameters: parameters(s) }));

// 6. a list SSM parameter pinned at synth as CloudFormation text "a,b" is the list
run('pinned-list', s => {
  const p = new cdk.CfnParameter(s, 'Subnets', { type: 'AWS::SSM::Parameter::Value<List<AWS::EC2::Subnet::Id>>', default: '/net/subnets' });
  subnetGroup(s, p.valueAsList);
}, t => ({ data: ssmData(t), subnetIds: firstOf(t, 'awscc_rds_db_subnet_group').subnet_ids }), { [PINS]: { Subnets: 'subnet-1,subnet-2' } });

// 7. the SSM name is a variable defaulting to the template Default (a deploy can read another path, as in CloudFormation);
// without a Default the variable is required
run('name-variable', s => {
  const vpc = new cdk.CfnParameter(s, 'VpcId', { type: 'AWS::SSM::Parameter::Value<AWS::EC2::VPC::Id>', default: '/net/vpc/id', description: 'the VPC' });
  const sub = new cdk.CfnParameter(s, 'SubnetId', { type: 'AWS::SSM::Parameter::Value<String>' });
  new ec2.CfnNetworkInterface(s, 'Eni', { subnetId: sub.valueAsString, description: vpc.valueAsString });
}, (t, s) => ({ variables: t.variable, data: ssmData(t), parameters: parameters(s) }));
