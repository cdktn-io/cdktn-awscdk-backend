/**
 * App E: core CustomResourceProvider (Node handler shipped as a FILE ASSET with the __entrypoint__ wrapper),
 * through route53.CrossAccountZoneDelegationRecord + grantDelegation in a single account (single-account
 * port of aws-cdk's integ.zone-delegation-iam-stack, as TerraConstructs PR 177 does).
 * Zone names come from env BRIDGE3_PARENT_ZONE (placeholder under example.com for plan).
 */
import * as cdk from 'aws-cdk-lib';
import * as iam from 'aws-cdk-lib/aws-iam';
import * as route53 from 'aws-cdk-lib/aws-route53';

export function build(app: cdk.App, _variant: string, _tf: boolean) {
  const stack = new cdk.Stack(app, 'ZoneApp', { tags: { Project: 'bridge2' } });
  const parentName = process.env.BRIDGE3_PARENT_ZONE ?? 'bridge3-parent.example.com';
  const childName = `sub1.${parentName}`;
  const parent = new route53.PublicHostedZone(stack, 'ParentZone', { zoneName: parentName });
  const delegationRole = new iam.Role(stack, 'DelegationRole', { assumedBy: new iam.AccountRootPrincipal() });
  const grant = parent.grantDelegation(delegationRole, { delegatedZoneNames: [childName] });
  const child = new route53.PublicHostedZone(stack, 'ChildZone', { zoneName: childName });
  new route53.CrossAccountZoneDelegationRecord(stack, 'Delegate', {
    delegatedZone: child,
    parentHostedZoneId: parent.hostedZoneId,
    delegationRole,
    ttl: cdk.Duration.seconds(60),
  }).node.addDependency(grant);
  new cdk.CfnOutput(stack, 'ChildNameServers', { value: cdk.Fn.join(',', child.hostedZoneNameServers!) });
  return stack;
}
