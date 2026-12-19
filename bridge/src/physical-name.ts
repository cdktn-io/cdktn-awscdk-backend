import * as crypto from 'crypto';

/**
 * CloudFormation's generated name without its random suffix: `<stack name>-<logical id>`. Longer than `max`: cut, ending
 * in a hash of the whole name (deterministic, distinct). Stack names and logical ids only use characters callers accept.
 */
export function cfnPhysicalName(stackName: string, logicalId: string, max: number): string {
  const name = `${stackName}-${logicalId}`;
  if (name.length <= max) { return name; }
  const hash = crypto.createHash('sha256').update(name).digest('hex').slice(0, 8);
  return `${name.slice(0, max - hash.length - 1)}-${hash}`;
}
