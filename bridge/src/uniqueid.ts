/**
 * aws-cdk's id hashing, `makeUniqueId` of aws-cdk-lib `core/lib/private/uniqueid.ts` (v2.278.0), which aws-cdk-lib
 * does not export (`Names.uniqueId` hashes a construct's own path only). Copied from aws-cdk, Copyright Amazon.com, Inc.
 * or its affiliates, Apache-2.0 (https://github.com/aws/aws-cdk). Changes: plain `Error`s, `Token.isUnresolved`,
 * `crypto` md5 only (aws-cdk falls back to a JS md5 where `crypto` has none; the digest is the same).
 */
import * as crypto from 'crypto';
import { Token } from 'aws-cdk-lib';

/** in the hash, not in the human-readable part */
const HIDDEN_FROM_HUMAN_ID = 'Resource';
/** in neither */
const HIDDEN_ID = 'Default';
const PATH_SEP = '/';
const HASH_LEN = 8;
const MAX_HUMAN_LEN = 240; // max ID len is 255
const MAX_ID_LEN = 255;

/** a unique alphanumeric identifier of at most 255 characters for the path components */
export function makeUniqueId(components: string[]): string {
  components = components.filter(x => x !== HIDDEN_ID);
  if (components.length === 0) { throw new Error('Unable to calculate a unique id for an empty set of components'); }
  const unresolvedTokens = components.filter(c => Token.isUnresolved(c));
  if (unresolvedTokens.length > 0) { throw new Error(`ID components may not include unresolved tokens: ${unresolvedTokens.join(',')}`); }
  // a top-level id is used as is (alphanumerics only) when short enough
  if (components.length === 1) {
    const candidate = removeNonAlphanumeric(components[0]);
    if (candidate.length <= MAX_ID_LEN) { return candidate; }
  }
  const hash = crypto.createHash('md5').update(components.join(PATH_SEP)).digest('hex').slice(0, HASH_LEN).toUpperCase();
  const human = removeDupes(components)
    .filter(x => x !== HIDDEN_FROM_HUMAN_ID)
    .map(removeNonAlphanumeric)
    .join('')
    .slice(0, MAX_HUMAN_LEN);
  return human + hash;
}

function removeNonAlphanumeric(s: string) { return s.replace(/[^A-Za-z0-9]/g, ''); }

/** skips a component the previous one ends with */
function removeDupes(path: string[]): string[] {
  const ret = new Array<string>();
  for (const component of path) {
    if (ret.length === 0 || !ret[ret.length - 1].endsWith(component)) { ret.push(component); }
  }
  return ret;
}
