/**
 * cfncompat_autoscaling_update_policy (cfncompat RFC 009) as a plain TerraformResource: bridge/gen has no binding for the
 * resource (released in cfncompat 0.4.0); the attributes below are the provider schema's, in Terraform names.
 * Emission and wiring live in materialize.ts (StackBridge.updatePolicy).
 */
import { Construct } from 'constructs';
import { TerraformResource } from 'cdktn';
import { UPDATE_POLICY_RESOURCE } from './policies';

export interface UpdatePolicyConfig {
  readonly autoScalingGroupName: string;
  readonly launchTemplate?: { launch_template_id?: string; launch_template_name?: string; version?: string };
  readonly mixedInstancesPolicyJson?: string;
  readonly triggers: Record<string, string>;
  readonly rollingUpdate?: { max_batch_size?: number; min_instances_in_service?: number; pause_time?: string; suspend_processes?: string[] };
  readonly instanceRefresh?: { strategy?: string; preferences?: Record<string, any> };
}

/** drop undefined members (Terraform JSON has no undefined; an omitted optional attribute is null) */
function defined(x: any): any {
  if (Array.isArray(x)) { return x.map(defined); }
  if (x && typeof x === 'object' && Object.getPrototypeOf(x) === Object.prototype) {
    return Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).map(([k, v]) => [k, defined(v)]));
  }
  return x;
}

export class CfncompatAutoscalingUpdatePolicy extends TerraformResource {
  constructor(scope: Construct, id: string, private readonly config: UpdatePolicyConfig) {
    super(scope, id, { terraformResourceType: UPDATE_POLICY_RESOURCE, terraformGeneratorMetadata: { providerName: 'cfncompat' } });
  }

  protected synthesizeAttributes(): { [name: string]: any } {
    const c = this.config;
    return defined({
      auto_scaling_group_name: c.autoScalingGroupName,
      launch_template: c.launchTemplate,
      mixed_instances_policy_json: c.mixedInstancesPolicyJson,
      triggers: c.triggers,
      rolling_update: c.rollingUpdate,
      instance_refresh: c.instanceRefresh,
    });
  }
}
