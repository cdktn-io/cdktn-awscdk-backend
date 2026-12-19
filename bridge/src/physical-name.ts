import * as crypto from 'crypto';

/**
 * A name CloudFormation would generate for a resource of a stack, without its random suffix: `<stack name>-<logical
 * id>`. Longer than `max`: cut, ending in a short hash of the whole name, so two long names stay distinct and the name
 * stays deterministic. Stack names (`[A-Za-z][-A-Za-z0-9]*`) and logical ids (alphanumeric) only use characters every
 * consumer of this function accepts.
 */
export function cfnPhysicalName(stackName: string, logicalId: string, max: number): string {
  const name = `${stackName}-${logicalId}`;
  if (name.length <= max) { return name; }
  const hash = crypto.createHash('sha256').update(name).digest('hex').slice(0, 8);
  return `${name.slice(0, max - hash.length - 1)}-${hash}`;
}
