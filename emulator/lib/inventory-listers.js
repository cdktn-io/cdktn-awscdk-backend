/**
 * Inventories that no single service list call answers (real-types `inventory: { "lister": <name> }`): sub-resources
 * read through their parent, still through the owning service's own API (never Cloud Control).
 * Each lister: (env, regionArgs) → { items: [string] } or { error }.
 */
const { aws } = require('./sh');

function json(env, args) {
  const r = aws(env, [...args, '--output', 'json']);
  if (r.code !== 0) throw new Error(r.out.trim().split('\n').slice(-1)[0]);
  return JSON.parse(r.stdout || 'null');
}

const LISTERS = {
  /** inline policies of every role: AWS::IAM::RolePolicy and AWS::IAM::Policy both land here */
  'iam-role-inline-policies': (env, ra) => json(env, ['iam', 'list-roles', '--query', 'Roles[].RoleName', ...ra])
    .flatMap(role => json(env, ['iam', 'list-role-policies', '--role-name', role, '--query', 'PolicyNames', ...ra]).map(p => `${role}/${p}`)),
  /** resource-policy statements of every function */
  'lambda-permissions': (env, ra) => json(env, ['lambda', 'list-functions', '--query', 'Functions[].FunctionName', ...ra]).flatMap(fn => {
    const r = aws(env, ['lambda', 'get-policy', '--function-name', fn, '--output', 'json', ...ra]);
    if (r.code !== 0) { if (/ResourceNotFoundException/.test(r.out)) return []; throw new Error(r.out.trim().split('\n').slice(-1)[0]); }
    return JSON.parse(JSON.parse(r.stdout).Policy).Statement.map(s => `${fn}/${s.Sid}`);
  }),
  /** non-local routes of every route table */
  'ec2-routes': (env, ra) => json(env, ['ec2', 'describe-route-tables', ...ra]).RouteTables.flatMap(t => (t.Routes || [])
    .filter(r => r.GatewayId !== 'local')
    .map(r => `${t.RouteTableId}/${r.DestinationCidrBlock || r.DestinationIpv6CidrBlock || r.DestinationPrefixListId}`)),
  /** explicit (non-main) subnet associations of every route table */
  'ec2-route-table-associations': (env, ra) => json(env, ['ec2', 'describe-route-tables', ...ra]).RouteTables
    .flatMap(t => (t.Associations || []).filter(a => !a.Main).map(a => a.RouteTableAssociationId)),
  /** internet gateway attachments */
  'ec2-gateway-attachments': (env, ra) => json(env, ['ec2', 'describe-internet-gateways', ...ra]).InternetGateways
    .flatMap(g => (g.Attachments || []).map(a => `${g.InternetGatewayId}/${a.VpcId}`)),
  /** record sets of every hosted zone, without the SOA/NS records a zone is created with */
  'route53-record-sets': (env, ra) => json(env, ['route53', 'list-hosted-zones', ...ra]).HostedZones.flatMap(z =>
    json(env, ['route53', 'list-resource-record-sets', '--hosted-zone-id', z.Id, ...ra]).ResourceRecordSets
      .filter(r => !((r.Type === 'SOA' || r.Type === 'NS') && r.Name === z.Name))
      .map(r => `${z.Id}/${r.Name}/${r.Type}`)),
};

function runLister(name, env, regionArgs = []) {
  const f = LISTERS[name];
  if (!f) return { error: `unknown inventory lister ${name}` };
  try { return { items: f(env, regionArgs).filter(x => typeof x === 'string').sort() }; } catch (e) { return { error: e.message }; }
}

module.exports = { runLister, LISTERS };
