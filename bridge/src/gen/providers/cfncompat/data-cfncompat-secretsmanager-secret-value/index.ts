// https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/secretsmanager_secret_value
// generated from terraform resource schema

import { Construct } from 'constructs';
import * as cdktn from 'cdktn';

// Configuration

export interface DataCfncompatSecretsmanagerSecretValueConfig extends cdktn.TerraformMetaArguments {
  /**
  * The key of the key/value pair inside the JSON `SecretString` whose value to return -- the `json-key` segment. Unset returns the entire `SecretString`.
  * 
  * The secret must then parse as a JSON **object** and contain the key; either failure is an error, as it is in CloudFormation. The key's value may be a JSON string, number or boolean (rendered as written); an object, array or `null` is an error, since there is no single string to substitute.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/secretsmanager_secret_value#json_key DataCfncompatSecretsmanagerSecretValue#json_key}
  */
  readonly jsonKey?: string;
  /**
  * The name or ARN of the secret -- the `secret-id` segment of the dynamic reference. A secret in **another AWS account** must be given as its full ARN, exactly as CloudFormation requires.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/secretsmanager_secret_value#secret_id DataCfncompatSecretsmanagerSecretValue#secret_id}
  */
  readonly secretId: string;
  /**
  * Suppress the per-read warning that the resolved secret is stored in Terraform state. Defaults to `false`.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/secretsmanager_secret_value#suppress_state_warning DataCfncompatSecretsmanagerSecretValue#suppress_state_warning}
  */
  readonly suppressStateWarning?: boolean | cdktn.IResolvable;
  /**
  * The unique identifier of the secret version to read -- the `version-id` segment. See `version_stage` for how the two interact.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/secretsmanager_secret_value#version_id DataCfncompatSecretsmanagerSecretValue#version_id}
  */
  readonly versionId?: string;
  /**
  * The staging label of the secret version to read -- the `version-stage` segment. When neither `version_stage` nor `version_id` is set, Secrets Manager returns the `AWSCURRENT` version, which is also CloudFormation's default.
  * 
  * Both `version_stage` and `version_id` may be set: `GetSecretValue` then requires that the stage actually be attached to that version and errors if it is not. That is the API's own rule and this data source passes both through unchanged. Prefer setting neither, so secret rotation works without a configuration change.
  *
  * Docs at Terraform Registry: {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/secretsmanager_secret_value#version_stage DataCfncompatSecretsmanagerSecretValue#version_stage}
  */
  readonly versionStage?: string;
}

/**
* Represents a {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/secretsmanager_secret_value cfncompat_secretsmanager_secret_value}
*/
export class DataCfncompatSecretsmanagerSecretValue extends cdktn.TerraformDataSource {

  // =================
  // STATIC PROPERTIES
  // =================
  public static readonly tfResourceType = "cfncompat_secretsmanager_secret_value";

  // ==============
  // STATIC Methods
  // ==============
  /**
  * Generates CDKTN code for importing a DataCfncompatSecretsmanagerSecretValue resource upon running "cdktn plan <stack-name>"
  * @param scope The scope in which to define this construct
  * @param importToId The construct id used in the generated config for the DataCfncompatSecretsmanagerSecretValue to import
  * @param importFromId The id of the existing DataCfncompatSecretsmanagerSecretValue that should be imported. Refer to the {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/secretsmanager_secret_value#import import section} in the documentation of this resource for the id to use
  * @param provider? Optional instance of the provider where the DataCfncompatSecretsmanagerSecretValue to import is found
  */
  public static generateConfigForImport(scope: Construct, importToId: string, importFromId: string, provider?: cdktn.TerraformProvider) {
        return new cdktn.ImportableResource(scope, importToId, { terraformResourceType: "cfncompat_secretsmanager_secret_value", importId: importFromId, provider });
      }

  // ===========
  // INITIALIZER
  // ===========

  /**
  * Create a new {@link https://registry.terraform.io/providers/cdktn-io/cfncompat/latest/docs/data-sources/secretsmanager_secret_value cfncompat_secretsmanager_secret_value} Data Source
  *
  * @param scope The scope in which to define this construct
  * @param id The scoped construct ID. Must be unique amongst siblings in the same scope
  * @param options DataCfncompatSecretsmanagerSecretValueConfig
  */
  public constructor(scope: Construct, id: string, config: DataCfncompatSecretsmanagerSecretValueConfig) {
    super(scope, id, {
      terraformResourceType: 'cfncompat_secretsmanager_secret_value',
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
    this._jsonKey = config.jsonKey;
    this._secretId = config.secretId;
    this._suppressStateWarning = config.suppressStateWarning;
    this._versionId = config.versionId;
    this._versionStage = config.versionStage;
  }

  // ==========
  // ATTRIBUTES
  // ==========

  // arn - computed: true, optional: false, required: false
  public get arn() {
    return this.getStringAttribute('arn');
  }

  // created_date - computed: true, optional: false, required: false
  public get createdDate() {
    return this.getStringAttribute('created_date');
  }

  // id - computed: true, optional: false, required: false
  public get id() {
    return this.getStringAttribute('id');
  }

  // json_key - computed: false, optional: true, required: false
  private _jsonKey?: string; 
  public get jsonKey() {
    return this.getStringAttribute('json_key');
  }
  public set jsonKey(value: string) {
    this._jsonKey = value;
  }
  public resetJsonKey() {
    this._jsonKey = undefined;
  }
  // Temporarily expose input value. Use with caution.
  public get jsonKeyInput() {
    return this._jsonKey;
  }

  // name - computed: true, optional: false, required: false
  public get name() {
    return this.getStringAttribute('name');
  }

  // resolved_version_id - computed: true, optional: false, required: false
  public get resolvedVersionId() {
    return this.getStringAttribute('resolved_version_id');
  }

  // secret_id - computed: false, optional: false, required: true
  private _secretId?: string; 
  public get secretId() {
    return this.getStringAttribute('secret_id');
  }
  public set secretId(value: string) {
    this._secretId = value;
  }
  // Temporarily expose input value. Use with caution.
  public get secretIdInput() {
    return this._secretId;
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

  // value - computed: true, optional: false, required: false
  public get value() {
    return this.getStringAttribute('value');
  }

  // version_id - computed: false, optional: true, required: false
  private _versionId?: string; 
  public get versionId() {
    return this.getStringAttribute('version_id');
  }
  public set versionId(value: string) {
    this._versionId = value;
  }
  public resetVersionId() {
    this._versionId = undefined;
  }
  // Temporarily expose input value. Use with caution.
  public get versionIdInput() {
    return this._versionId;
  }

  // version_stage - computed: false, optional: true, required: false
  private _versionStage?: string; 
  public get versionStage() {
    return this.getStringAttribute('version_stage');
  }
  public set versionStage(value: string) {
    this._versionStage = value;
  }
  public resetVersionStage() {
    this._versionStage = undefined;
  }
  // Temporarily expose input value. Use with caution.
  public get versionStageInput() {
    return this._versionStage;
  }

  // version_stages - computed: true, optional: false, required: false
  public get versionStages() {
    return this.getListAttribute('version_stages');
  }

  // =========
  // SYNTHESIS
  // =========

  protected synthesizeAttributes(): { [name: string]: any } {
    return {
      json_key: cdktn.stringToTerraform(this._jsonKey),
      secret_id: cdktn.stringToTerraform(this._secretId),
      suppress_state_warning: cdktn.booleanToTerraform(this._suppressStateWarning),
      version_id: cdktn.stringToTerraform(this._versionId),
      version_stage: cdktn.stringToTerraform(this._versionStage),
    };
  }

  protected synthesizeHclAttributes(): { [name: string]: any } {
    const attrs = {
      json_key: {
        value: cdktn.stringToHclTerraform(this._jsonKey),
        isBlock: false,
        type: "simple",
        storageClassType: "string",
      },
      secret_id: {
        value: cdktn.stringToHclTerraform(this._secretId),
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
      version_id: {
        value: cdktn.stringToHclTerraform(this._versionId),
        isBlock: false,
        type: "simple",
        storageClassType: "string",
      },
      version_stage: {
        value: cdktn.stringToHclTerraform(this._versionStage),
        isBlock: false,
        type: "simple",
        storageClassType: "string",
      },
    };

    // remove undefined attributes
    return Object.fromEntries(Object.entries(attrs).filter(([_, value]) => value !== undefined && value.value !== undefined ))
  }
}
