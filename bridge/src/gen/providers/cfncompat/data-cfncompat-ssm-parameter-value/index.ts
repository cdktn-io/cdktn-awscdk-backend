// https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_value
// generated from terraform resource schema

import { Construct } from 'constructs';
import * as cdktn from 'cdktn';

// Configuration

export interface DataCfncompatSsmParameterValueConfig extends cdktn.TerraformMetaArguments {
  /**
  * A regular expression the resolved value must match **in full** (the expression is anchored at both ends).
  * 
  * ~> This is a **cfncompat extension, not a polyfill.** Live testing (T2) showed that `AllowedPattern` on an `AWS::SSM::Parameter::Value<...>` template `Parameter` validates the raw parameter **name** you pass in, never the resolved value: a pattern of `^hello-.*$` against a parameter whose value is `hello-v2` is *rejected*, while `^/cfncompat.*$` -- which matches the name -- is accepted. CloudFormation therefore has no custom-regex validation of resolved SSM values at all. A synthesis backend must **not** map a `CfnParameter`'s `AllowedPattern` onto this argument; there it constrains the literal name, which the backend holds at synth time and can check itself.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_value#allowed_pattern DataCfncompatSsmParameterValue#allowed_pattern}
  */
  readonly allowedPattern?: string;
  /**
  * The exact set of values the resolved value may take.
  * 
  * ~> A **cfncompat extension, not a polyfill**, for the same reason as `allowed_pattern`: CloudFormation's `AllowedValues` on an SSM-typed `Parameter` is checked against the parameter name, not the resolved value (T2c).
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_value#allowed_values DataCfncompatSsmParameterValue#allowed_values}
  */
  readonly allowedValues?: string[];
  /**
  * Pin the read to a [parameter label](https://docs.aws.amazon.com/systems-manager/latest/userguide/sysman-paramstore-labels.html). Mutually exclusive with `version`.
  * 
  * ~> This is a **cfncompat extension, not a polyfill**: CloudFormation supports labels nowhere. A label in a dynamic reference is rejected with *"Incorrect format is used in the following SSM reference"* (T6d), and a `name:label` value behind an `AWS::SSM::Parameter::Value<...>` parameter produces an opaque `InternalFailure` (T1c). It exists here because `GetParameter` supports it; a synthesis backend translating CloudFormation input must never emit it.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_value#label DataCfncompatSsmParameterValue#label}
  */
  readonly label?: string;
  /**
  * The Systems Manager parameter name (for example `/aws/service/ami-amazon-linux-latest/al2023-ami-kernel-default-x86_64`), or its full ARN. A parameter shared from another AWS account must be given as its full ARN -- which CloudFormation supports for the `AWS::SSM::Parameter::Value<...>` parameter type but not for `{{resolve:ssm:...}}` dynamic references, so this data source is a superset there. Names are case-sensitive.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_value#name DataCfncompatSsmParameterValue#name}
  */
  readonly name: string;
  /**
  * Whether an AWS-specific `value_type` also checks that the resolved value **exists** in this account and region -- the check CloudFormation performs when it validates a typed parameter. Defaults to `true`.
  * 
  * Each check costs one extra API call per plan and needs its own IAM permission (for example `ec2:DescribeImages` for `AWS::EC2::Image::Id`). `validate = false` keeps only the always-on syntactic check and makes no extra call. It has no effect when `value_type` is `String`, which has no existence check.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_value#validate DataCfncompatSsmParameterValue#validate}
  */
  readonly validate?: boolean | cdktn.IResolvable;
  /**
  * The CloudFormation **inner type** of `AWS::SSM::Parameter::Value<...>`. It has **no default**, because unset and set are two different CloudFormation resolution paths:
  * 
  * * **Unset** -- dynamic-reference semantics. A `String` or a `StringList` parameter is accepted and `value` is the raw stored string, untrimmed. This is the mode a synthesis backend uses for a `{{resolve:ssm:...}}` reference.
  * * **Set** -- typed template-parameter semantics. The parameter's Systems Manager type must be `String`; a `StringList` fails with CloudFormation's own *"Types for SSM parameters [...] defined in CFN template and SSM are incompatible"*. This is the mode a backend uses for a `CfnParameter` whose type is `AWS::SSM::Parameter::Value<T>`, with `T` here.
  * 
  * `String` applies no value validation (CloudFormation does not validate a plain `String` either); it only switches on the strict type check. Every other value is one of CloudFormation's AWS-specific parameter types, checked both syntactically and -- unless `validate = false` -- for existence in this account and region, as CloudFormation checks them (T3). Valid values:
  * 
  * - `AWS::EC2::AvailabilityZone::Name`
  * - `AWS::EC2::Image::Id`
  * - `AWS::EC2::Instance::Id`
  * - `AWS::EC2::KeyPair::KeyName`
  * - `AWS::EC2::SecurityGroup::GroupName`
  * - `AWS::EC2::SecurityGroup::Id`
  * - `AWS::EC2::Subnet::Id`
  * - `AWS::EC2::VPC::Id`
  * - `AWS::EC2::Volume::Id`
  * - `AWS::Route53::HostedZone::Id`
  * - `String`
  * 
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_value#value_type DataCfncompatSsmParameterValue#value_type}
  */
  readonly valueType?: string;
  /**
  * Pin the read to a specific parameter version, as the `version` segment of `{{resolve:ssm:name:version}}` does -- and, verified live (T1), as a `name:version` value behind an `AWS::SSM::Parameter::Value<...>` parameter does too, including in its `Default`. Mutually exclusive with `label`. Unset means the latest version **at read time**, which Terraform repeats on every plan.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_value#version DataCfncompatSsmParameterValue#version}
  */
  readonly version?: number;
}

/**
* Represents a {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_value cfncompat_ssm_parameter_value}
*/
export class DataCfncompatSsmParameterValue extends cdktn.TerraformDataSource {

  // =================
  // STATIC PROPERTIES
  // =================
  public static readonly tfResourceType = "cfncompat_ssm_parameter_value";

  // ==============
  // STATIC Methods
  // ==============
  /**
  * Generates CDKTN code for importing a DataCfncompatSsmParameterValue resource upon running "cdktn plan <stack-name>"
  * @param scope The scope in which to define this construct
  * @param importToId The construct id used in the generated config for the DataCfncompatSsmParameterValue to import
  * @param importFromId The id of the existing DataCfncompatSsmParameterValue that should be imported. Refer to the {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_value#import import section} in the documentation of this resource for the id to use
  * @param provider? Optional instance of the provider where the DataCfncompatSsmParameterValue to import is found
  */
  public static generateConfigForImport(scope: Construct, importToId: string, importFromId: string, provider?: cdktn.TerraformProvider) {
        return new cdktn.ImportableResource(scope, importToId, { terraformResourceType: "cfncompat_ssm_parameter_value", importId: importFromId, provider });
      }

  // ===========
  // INITIALIZER
  // ===========

  /**
  * Create a new {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/ssm_parameter_value cfncompat_ssm_parameter_value} Data Source
  *
  * @param scope The scope in which to define this construct
  * @param id The scoped construct ID. Must be unique amongst siblings in the same scope
  * @param options DataCfncompatSsmParameterValueConfig
  */
  public constructor(scope: Construct, id: string, config: DataCfncompatSsmParameterValueConfig) {
    super(scope, id, {
      terraformResourceType: 'cfncompat_ssm_parameter_value',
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

  // data_type - computed: true, optional: false, required: false
  public get dataType() {
    return this.getStringAttribute('data_type');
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

  // value - computed: true, optional: false, required: false
  public get value() {
    return this.getStringAttribute('value');
  }

  // value_type - computed: false, optional: true, required: false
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
