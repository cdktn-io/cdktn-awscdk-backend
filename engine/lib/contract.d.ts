/**
 * The deployment engine contract of the CDK CLI fork (toolkit-lib `api/deployment-engine`), restated structurally:
 * the plugin imports nothing from the CLI.
 */
export type EnginePermissionChange = 'none' | 'non-broadening' | 'broadening';

export interface EngineStack {
  readonly id: string;
  readonly hierarchicalId: string;
  readonly displayName: string;
  readonly stackName: string;
  readonly engine: string;
  readonly entry: string;
  readonly entryPath: string;
  readonly assemblyDirectory: string;
  readonly engineProperties: Record<string, unknown>;
  readonly environment: { readonly account: string; readonly region: string; readonly name: string };
  readonly tags: Record<string, string>;
}

export interface EngineCapabilities {
  readonly rollback: boolean;
  readonly parameters: boolean;
  readonly tags: boolean;
}

export interface EngineProgressEvent {
  readonly message: string;
  readonly status?: 'start' | 'progress' | 'complete' | 'errored' | 'info' | 'lock-wait';
  readonly resource?: string;
}

export interface EngineContext {
  readonly projectDirectory: string;
  readonly workspaceDirectory: string;
  readonly engineConfig: Record<string, unknown>;
  readonly abortSignal?: AbortSignal;
  progress(event: EngineProgressEvent): Promise<void>;
}

export interface EnginePrepareOptions {
  readonly parameters?: Record<string, string | undefined>;
  readonly usePreviousParameters?: boolean;
  readonly tags?: Record<string, string>;
}

export interface EngineDestructiveChange {
  readonly address: string;
  readonly action: 'delete' | 'replace' | 'forget';
  readonly resourceType?: string;
}

export interface EnginePreparedChange {
  readonly noOp: boolean;
  readonly destructiveChanges: EngineDestructiveChange[];
  readonly permissionChange: EnginePermissionChange;
  readonly pendingChangeRef?: string;
  render(): string;
}

export type EngineResult =
  | { readonly type: 'success'; readonly outputs?: Record<string, string>; readonly physicalId?: string; readonly existed?: boolean }
  | { readonly type: 'partial-apply' | 'locked' | 'failed'; readonly message: string };

export interface IDeploymentEngine {
  readonly engineIds: string[];
  capabilities(stack: EngineStack): EngineCapabilities;
  prepare(stack: EngineStack, options: EnginePrepareOptions, context: EngineContext): Promise<EnginePreparedChange>;
  execute(stack: EngineStack, prepared: EnginePreparedChange, context: EngineContext): Promise<EngineResult>;
  discard?(stack: EngineStack, prepared: EnginePreparedChange, context: EngineContext): Promise<void>;
  destroy(stack: EngineStack, context: EngineContext): Promise<EngineResult>;
  outputs(stack: EngineStack, context: EngineContext): Promise<Record<string, string>>;
}
