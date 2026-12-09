// https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_list_value
// generated from terraform resource schema

import { Construct } from 'constructs';
import * as cdktn from 'cdktn';

// Configuration

export interface DataCfncompatSsmParameterListValueConfig extends cdktn.TerraformMetaArguments {
  /**
  * A regular expression **every element** must match in full.
  * 
  * ~> A **cfncompat extension, not a polyfill.** CloudFormation's `AllowedPattern` on an SSM-typed `Parameter` validates the parameter **name**, not the resolved value (T2); it has no custom-regex validation of resolved SSM values at all. A synthesis backend must not map a `CfnParameter`'s constraints onto this argument.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_list_value#allowed_pattern DataCfncompatSsmParameterListValue#allowed_pattern}
  */
  readonly allowedPattern?: string;
  /**
  * The exact set of values **every element** may take.
  * 
  * ~> A **cfncompat extension, not a polyfill**, for the same reason as `allowed_pattern` (T2).
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_list_value#allowed_values DataCfncompatSsmParameterListValue#allowed_values}
  */
  readonly allowedValues?: string[];
  /**
  * Pin the read to a [parameter label](https://docs.aws.amazon.com/systems-manager/latest/userguide/sysman-paramstore-labels.html). Mutually exclusive with `version`.
  * 
  * ~> A **cfncompat extension, not a polyfill**: CloudFormation supports Systems Manager labels nowhere -- neither in a dynamic reference (T6d) nor behind a typed parameter (T1c). A synthesis backend translating CloudFormation input must never emit it.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_list_value#label DataCfncompatSsmParameterListValue#label}
  */
  readonly label?: string;
  /**
  * The Systems Manager parameter name, or its full ARN. A parameter shared from another AWS account must be given as its full ARN. Names are case-sensitive.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_list_value#name DataCfncompatSsmParameterListValue#name}
  */
  readonly name: string;
  /**
  * Whether an AWS-specific `value_type` also checks that every element **exists** in this account and region, as CloudFormation does. Defaults to `true`. The check is one batched API call for the whole list (`route53:GetHostedZone` excepted -- Route 53 has no batch read, so that one costs a call per distinct id).
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_list_value#validate DataCfncompatSsmParameterListValue#validate}
  */
  readonly validate?: boolean | cdktn.IResolvable;
  /**
  * The CloudFormation **inner type** of `AWS::SSM::Parameter::Value<...>`, which decides how each element of the resolved list is validated. Defaults to `List<String>`.
  * 
  * `List<String>` and `CommaDelimitedList` apply no per-element type validation. Every `List<AWS::...>` value checks each element both syntactically and -- unless `validate = false` -- for existence, in one batched API call. CloudFormation has no `List<AWS::EC2::KeyPair::KeyName>`, so neither does this data source. Valid values:
  * 
  * - `CommaDelimitedList`
  * - `List<AWS::EC2::AvailabilityZone::Name>`
  * - `List<AWS::EC2::Image::Id>`
  * - `List<AWS::EC2::Instance::Id>`
  * - `List<AWS::EC2::SecurityGroup::GroupName>`
  * - `List<AWS::EC2::SecurityGroup::Id>`
  * - `List<AWS::EC2::Subnet::Id>`
  * - `List<AWS::EC2::VPC::Id>`
  * - `List<AWS::EC2::Volume::Id>`
  * - `List<AWS::Route53::HostedZone::Id>`
  * - `List<String>`
  * 
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_list_value#value_type DataCfncompatSsmParameterListValue#value_type}
  */
  readonly valueType?: string;
  /**
  * Pin the read to a specific parameter version. Mutually exclusive with `label`. Unset means the latest version at read time.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_list_value#version DataCfncompatSsmParameterListValue#version}
  */
  readonly version?: number;
}

/**
* Represents a {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_list_value cfncompat_ssm_parameter_list_value}
*/
export class DataCfncompatSsmParameterListValue extends cdktn.TerraformDataSource {

  // =================
  // STATIC PROPERTIES
  // =================
  public static readonly tfResourceType = "cfncompat_ssm_parameter_list_value";

  // ==============
  // STATIC Methods
  // ==============
  /**
  * Generates CDKTN code for importing a DataCfncompatSsmParameterListValue resource upon running "cdktn plan <stack-name>"
  * @param scope The scope in which to define this construct
  * @param importToId The construct id used in the generated config for the DataCfncompatSsmParameterListValue to import
  * @param importFromId The id of the existing DataCfncompatSsmParameterListValue that should be imported. Refer to the {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_list_value#import import section} in the documentation of this resource for the id to use
  * @param provider? Optional instance of the provider where the DataCfncompatSsmParameterListValue to import is found
  */
  public static generateConfigForImport(scope: Construct, importToId: string, importFromId: string, provider?: cdktn.TerraformProvider) {
        return new cdktn.ImportableResource(scope, importToId, { terraformResourceType: "cfncompat_ssm_parameter_list_value", importId: importFromId, provider });
      }

  // ===========
  // INITIALIZER
  // ===========

  /**
  * Create a new {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_list_value cfncompat_ssm_parameter_list_value} Data Source
  *
  * @param scope The scope in which to define this construct
  * @param id The scoped construct ID. Must be unique amongst siblings in the same scope
  * @param options DataCfncompatSsmParameterListValueConfig
  */
  public constructor(scope: Construct, id: string, config: DataCfncompatSsmParameterListValueConfig) {
    super(scope, id, {
      terraformResourceType: 'cfncompat_ssm_parameter_list_value',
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
    this._allowedPattern = config.allowedPattern;
    this._allowedValues = config.allowedValues;
    this._label = config.label;
    this._name = config.name;
    this._validate = config.validate;
    this._valueType = config.valueType;
    this._version = config.version;
  }

  // ==========
  // ATTRIBUTES
  // ==========

  // allowed_pattern - computed: false, optional: true, required: false
  private _allowedPattern?: string; 
  public get allowedPattern() {
    return this.getStringAttribute('allowed_pattern');
  }
  public set allowedPattern(value: string) {
    this._allowedPattern = value;
  }
  public resetAllowedPattern() {
    this._allowedPattern = undefined;
  }
  // Temporarily expose input value. Use with caution.
  public get allowedPatternInput() {
    return this._allowedPattern;
  }

  // allowed_values - computed: false, optional: true, required: false
  private _allowedValues?: string[]; 
  public get allowedValues() {
    return this.getListAttribute('allowed_values');
  }
  public set allowedValues(value: string[]) {
    this._allowedValues = value;
  }
  public resetAllowedValues() {
    this._allowedValues = undefined;
  }
  // Temporarily expose input value. Use with caution.
  public get allowedValuesInput() {
    return this._allowedValues;
  }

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

  // raw_value - computed: true, optional: false, required: false
  public get rawValue() {
    return this.getStringAttribute('raw_value');
  }

  // resolved_version - computed: true, optional: false, required: false
  public get resolvedVersion() {
    return this.getNumberAttribute('resolved_version');
  }

  // type - computed: true, optional: false, required: false
  public get type() {
    return this.getStringAttribute('type');
  }

  // validate - computed: true, optional: true, required: false
  private _validate?: boolean | cdktn.IResolvable; 
  public get validate() {
    return this.getBooleanAttribute('validate');
  }
  public set validate(value: boolean | cdktn.IResolvable) {
    this._validate = value;
  }
  public resetValidate() {
    this._validate = undefined;
  }
  // Temporarily expose input value. Use with caution.
  public get validateInput() {
    return this._validate;
  }

  // value_type - computed: true, optional: true, required: false
  private _valueType?: string; 
  public get valueType() {
    return this.getStringAttribute('value_type');
  }
  public set valueType(value: string) {
    this._valueType = value;
  }
  public resetValueType() {
    this._valueType = undefined;
  }
  // Temporarily expose input value. Use with caution.
  public get valueTypeInput() {
    return this._valueType;
  }

  // values - computed: true, optional: false, required: false
  public get values() {
    return this.getListAttribute('values');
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
      allowed_pattern: cdktn.stringToTerraform(this._allowedPattern),
      allowed_values: cdktn.listMapper(cdktn.stringToTerraform, false)(this._allowedValues),
      label: cdktn.stringToTerraform(this._label),
      name: cdktn.stringToTerraform(this._name),
      validate: cdktn.booleanToTerraform(this._validate),
      value_type: cdktn.stringToTerraform(this._valueType),
      version: cdktn.numberToTerraform(this._version),
    };
  }

  protected synthesizeHclAttributes(): { [name: string]: any } {
    const attrs = {
      allowed_pattern: {
        value: cdktn.stringToHclTerraform(this._allowedPattern),
        isBlock: false,
        type: "simple",
        storageClassType: "string",
      },
      allowed_values: {
        value: cdktn.listMapperHcl(cdktn.stringToHclTerraform, false)(this._allowedValues),
        isBlock: false,
        type: "list",
        storageClassType: "stringList",
      },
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
      validate: {
        value: cdktn.booleanToHclTerraform(this._validate),
        isBlock: false,
        type: "simple",
        storageClassType: "boolean",
      },
      value_type: {
        value: cdktn.stringToHclTerraform(this._valueType),
        isBlock: false,
        type: "simple",
        storageClassType: "string",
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
