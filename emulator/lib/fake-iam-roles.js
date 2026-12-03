/**
 * The evaluation's test-only mask M1 (aws-emulator-bridge-adoption.md §2, mask.js), as a declared fake:
 * IAM Role is a Cloud Control blob in the emulator (null Arn, nothing in IAM). So each awscc_iam_role gets a
 * role_name (its logical id), every `${awscc_iam_role.X.arn}` becomes the literal ARN, and the role is pre-created
 * through the IAM API with AdministratorAccess. The blob awscc_iam_role and awscc_iam_role_policy entries stay in
 * state and are declared as fakes (the admin policy stands in for the RolePolicy grants), so the guard accepts them
 * and only them. Edits the work copy, never the synth output.
 */
const TRUST = JSON.stringify({
  Version: '2012-10-17',
  Statement: [{ Effect: 'Allow', Principal: { Service: ['lambda.amazonaws.com', 'states.amazonaws.com'] }, Action: 'sts:AssumeRole' }],
});

function fakeIamRoles(ctx, stack) {
  const edits = []; const roles = [];
  ctx.editStack(stack, j => {
    for (const [lid, r] of Object.entries((j.resource || {}).awscc_iam_role || {})) {
      if (!r.role_name) { r.role_name = lid.slice(0, 64); edits.push(`role_name ${lid}`); }
      roles.push({ lid, name: r.role_name });
    }
    let s = JSON.stringify(j);
    for (const r of roles) {
      const re = new RegExp(`\\$\\{awscc_iam_role\\.${r.lid}\\.arn\\}`, 'g');
      const n = (s.match(re) || []).length;
      s = s.replace(re, `arn:aws:iam::000000000000:role/${r.name}`);
      edits.push(`${n} arn ref(s) ${r.lid}`);
    }
    const k = JSON.parse(s);
    for (const key of Object.keys(j)) delete j[key];
    Object.assign(j, k);
  });
  for (const r of roles) {
    const c = ctx.aws(['iam', 'create-role', '--role-name', r.name, '--assume-role-policy-document', TRUST]);
    const a = ctx.aws(['iam', 'attach-role-policy', '--role-name', r.name, '--policy-arn', 'arn:aws:iam::aws:policy/AdministratorAccess']);
    if (c.code || a.code) throw new Error(`pre-creating IAM role ${r.name} failed: ${(c.out + a.out).trim().slice(0, 300)}`);
  }
  ctx.fakes.push(
    { address: 'awscc_iam_role.*', reason: 'IAM Role is a Cloud Control blob in the emulator; the role is pre-created through the IAM API and its ARN inlined (evaluation mask M1)' },
    { address: 'awscc_iam_role_policy.*', reason: 'IAM RolePolicy is a Cloud Control blob; the pre-created role carries AdministratorAccess instead (evaluation mask M1)' },
  );
  return `${edits.join(', ')}; pre-created ${roles.map(r => r.name).join(', ')}`;
}

module.exports = { fakeIamRoles };
