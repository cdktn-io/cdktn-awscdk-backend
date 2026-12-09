// https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_secure_parameter_value
// generated from terraform resource schema

import { Construct } from 'constructs';
import * as cdktn from 'cdktn';

// Configuration

export interface DataCfncompatSsmSecureParameterValueConfig extends cdktn.TerraformMetaArguments {
  /**
  * Pin the read to a [parameter label](https://docs.aws.amazon.com/systems-manager/latest/userguide/sysman-paramstore-labels.html). Mutually exclusive with `version`.
  * 
  * ~> A **cfncompat extension, not a polyfill**: a label in an `ssm-secure` reference is rejected by CloudFormation with *"Incorrect format is used in the following SSM reference"* (T8e). A synthesis backend must never emit it.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_secure_parameter_value#label DataCfncompatSsmSecureParameterValue#label}
  */
  readonly label?: string;
  /**
  * The Systems Manager parameter name, or its full ARN. Names are case-sensitive. CloudFormation cannot read a secure string from another account or a public parameter; this data source is a superset there, because `GetParameter` is.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_secure_parameter_value#name DataCfncompatSsmSecureParameterValue#name}
  */
  readonly name: string;
  /**
  * Suppress the per-read warning that the decrypted value is stored in Terraform state. Defaults to `false`. Set it to `true` once the state-exposure trade-off has been consciously accepted (for example under OpenTofu state encryption), so the warning does not drown out real diagnostics on every plan.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_secure_parameter_value#suppress_state_warning DataCfncompatSsmSecureParameterValue#suppress_state_warning}
  */
  readonly suppressStateWarning?: boolean | cdktn.IResolvable;
  /**
  * Pin the read to a specific parameter version, as the `version` segment of `{{resolve:ssm-secure:name:version}}` does. Mutually exclusive with `label`. Unset means the latest version at read time.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_secure_parameter_value#version DataCfncompatSsmSecureParameterValue#version}
  */
  readonly version?: number;
}

/**
* Represents a {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_secure_parameter_value cfncompat_ssm_secure_parameter_value}
*/
export class DataCfncompatSsmSecureParameterValue extends cdktn.TerraformDataSource {

  // =================
  // STATIC PROPERTIES
  // =================
  public static readonly tfResourceType = "cfncompat_ssm_secure_parameter_value";

  // ==============
  // STATIC Methods
  // ==============
  /**
  * Generates CDKTN code for importing a DataCfncompatSsmSecureParameterValue resource upon running "cdktn plan <stack-name>"
  * @param scope The scope in which to define this construct
  * @param importToId The construct id used in the generated config for the DataCfncompatSsmSecureParameterValue to import
  * @param importFromId The id of the existing DataCfncompatSsmSecureParameterValue that should be imported. Refer to the {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_secure_parameter_value#import import section} in the documentation of this resource for the id to use
  * @param provider? Optional instance of the provider where the DataCfncompatSsmSecureParameterValue to import is found
  */
  public static generateConfigForImport(scope: Construct, importToId: string, importFromId: string, provider?: cdktn.TerraformProvider) {
        return new cdktn.ImportableResource(scope, importToId, { terraformResourceType: "cfncompat_ssm_secure_parameter_value", importId: importFromId, provider });
      }

  // ===========
  // INITIALIZER
  // ===========

  /**
  * Create a new {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_secure_parameter_value cfncompat_ssm_secure_parameter_value} Data Source
  *
  * @param scope The scope in which to define this construct
  * @param id The scoped construct ID. Must be unique amongst siblings in the same scope
  * @param options DataCfncompatSsmSecureParameterValueConfig
  */
  public constructor(scope: Construct, id: string, config: DataCfncompatSsmSecureParameterValueConfig) {
    super(scope, id, {
      terraformResourceType: 'cfncompat_ssm_secure_parameter_value',
      terraformGeneratorMetadata: {
        providerName: 'cfncompat',
        providerVersionConstraint: '~> 0.1'
      },
      provider: config.provider,
      dependsOn: config.dependsOn,
      count: config.count,
      lifecycle: config.lifecycle,
      provisioners: config.provisioners,
      connection: config.connection,
      forEach: config.forEach
    });
    this._label = config.label;
    this._name = config.name;
    this._suppressStateWarning = config.suppressStateWarning;
    this._version = config.version;
  }

  // ==========
  // ATTRIBUTES
  // ==========

  // arn - computed: true, optional: false, required: false
  public get arn() {
    return this.getStringAttribute('arn');
  }

  // id - computed: true, optional: false, required: false
  public get id() {
    return this.getStringAttribute('id');
  }

  // label - computed: false, optional: true, required: false
  private _label?: string; 
  public get label() {
    return this.getStringAttribute('label');
  }
  public set label(value: string) {
    this._label = value;
  }
  public resetLabel() {
    this._label = undefined;
  }
  // Temporarily expose input value. Use with caution.
  public get labelInput() {
    return this._label;
  }

  // last_modified_date - computed: true, optional: false, required: false
  public get lastModifiedDate() {
    return this.getStringAttribute('last_modified_date');
  }

  // name - computed: false, optional: false, required: true
  private _name?: string; 
  public get name() {
    return this.getStringAttribute('name');
  }
  public set name(value: string) {
    this._name = value;
  }
  // Temporarily expose input value. Use with caution.
  public get nameInput() {
    return this._name;
  }

  // resolved_version - computed: true, optional: false, required: false
  public get resolvedVersion() {
    return this.getNumberAttribute('resolved_version');
  }

  // suppress_state_warning - computed: true, optional: true, required: false
  private _suppressStateWarning?: boolean | cdktn.IResolvable; 
  public get suppressStateWarning() {
    return this.getBooleanAttribute('suppress_state_warning');
  }
  public set suppressStateWarning(value: boolean | cdktn.IResolvable) {
    this._suppressStateWarning = value;
  }
  public resetSuppressStateWarning() {
    this._suppressStateWarning = undefined;
  }
  // Temporarily expose input value. Use with caution.
  public get suppressStateWarningInput() {
    return this._suppressStateWarning;
  }

  // type - computed: true, optional: false, required: false
  public get type() {
    return this.getStringAttribute('type');
  }

  // value - computed: true, optional: false, required: false
  public get value() {
    return this.getStringAttribute('value');
  }

  // version - computed: false, optional: true, required: false
  private _version?: number; 
  public get version() {
    return this.getNumberAttribute('version');
  }
  public set version(value: number) {
    this._version = value;
  }
  public resetVersion() {
    this._version = undefined;
  }
  // Temporarily expose input value. Use with caution.
  public get versionInput() {
    return this._version;
  }

  // =========
  // SYNTHESIS
  // =========

  protected synthesizeAttributes(): { [name: string]: any } {
    return {
      label: cdktn.stringToTerraform(this._label),
      name: cdktn.stringToTerraform(this._name),
      suppress_state_warning: cdktn.booleanToTerraform(this._suppressStateWarning),
      version: cdktn.numberToTerraform(this._version),
    };
  }

  protected synthesizeHclAttributes(): { [name: string]: any } {
    const attrs = {
      label: {
        value: cdktn.stringToHclTerraform(this._label),
        isBlock: false,
        type: "simple",
        storageClassType: "string",
      },
      name: {
        value: cdktn.stringToHclTerraform(this._name),
        isBlock: false,
        type: "simple",
        storageClassType: "string",
      },
      suppress_state_warning: {
        value: cdktn.booleanToHclTerraform(this._suppressStateWarning),
        isBlock: false,
        type: "simple",
        storageClassType: "boolean",
      },
      version: {
        value: cdktn.numberToHclTerraform(this._version),
        isBlock: false,
        type: "simple",
        storageClassType: "number",
      },
    };

    // remove undefined attributes
    return Object.fromEntries(Object.entries(attrs).filter(([_, value]) => value !== undefined && value.value !== undefined ))
  }
}
