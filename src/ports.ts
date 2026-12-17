/** Structural copy of the coordinated local-client ABI v0.1; no transport implementation. */
export interface ToolPort {
  callTool(name: string, args: Record<string, unknown>): Promise<unknown>;
}
export interface ResultPort {
  read(raw: unknown): unknown;
  assertSafe(value: unknown): void;
}
export interface WorkspacePort {
  readText(key: string): Promise<string | null>;
  writeTextAtomic(key: string, text: string): Promise<void>;
  withExclusive<T>(key: string, work: () => Promise<T>): Promise<T>;
}
export interface FileDigest {
  bytes: string;
  sha256: string;
}
export interface RegisteredFile extends FileDigest {
  fileId: string;
  localFileId: string;
}
export interface VerifiedUpload extends RegisteredFile {
  status: 'verified';
}
export interface FileChannelPort {
  inspectFile(absolutePath: string): Promise<FileDigest>;
  uploadFile(input: {
    projectId: string;
    runId?: string;
    absolutePath: string;
    localFileId: string;
    originalName: string;
    mediaType: string;
    expected?: FileDigest;
    onRegistered: (file: RegisteredFile) => Promise<void>;
  }): Promise<VerifiedUpload>;
  downloadToFile(input: {
    projectId: string;
    sourcePath: string;
    destinationPath: string;
    expected?: FileDigest;
  }): Promise<
    FileDigest & {
      absolutePath: string;
      expectedIntegrityMatched: boolean | null;
    }
  >;
}
export interface ClientFailure extends Error {
  code: string;
  certainty: 'notDispatched' | 'knownFailed' | 'unknown';
  fileId?: string;
  localFileId?: string;
}

/** A current Page from the authorized Ego round. Never supplied by a JSON request. */
export interface EgoPage {
  evaluate(fn: () => unknown): Promise<unknown>;
  evaluate<T>(fn: (arg: T) => unknown, arg: T): Promise<unknown>;
  cdp(method: string, params?: Record<string, unknown>): Promise<unknown>;
  events(): Promise<unknown>;
  url(): Promise<string>;
}
export interface ObservedRoute {
  origin: string;
  path: string;
  method: string;
  requestFields: string[];
  responseFields: string[];
}
export interface ConversationEvent {
  eventId: string;
  event:
    | 'input.message'
    | 'ai.text'
    | 'message.delta'
    | 'ai.tool'
    | 'tool.start'
    | 'tool.result'
    | 'task.finished'
    | 'done'
    | 'confirmation.card'
    | 'confirmation.choice'
    | 'attachment'
    | 'interrupted'
    | 'unknown';
  timestamp?: string;
  sourceOrdinal?: number;
  data: {
    text?: string;
    delta?: string;
    messageId?: string;
    format?: 'markdown' | 'text' | 'json';
    label?: string;
    options?: string[];
    choice?: string;
    fileName?: string;
    evidenceRef?: string;
    sourceRef?: string;
    status?: string;
  };
}
export interface ConversationSnapshot {
  session: string;
  source: 'visibleDom' | 'visibleStream' | 'authorizedTranscript';
  coverage: 'complete' | 'partial' | 'unknown';
  state:
    | 'generating'
    | 'waiting'
    | 'finished'
    | 'cancelled'
    | 'interrupted'
    | 'unknown';
  basis?: string;
  missing?: string[];
  events: ConversationEvent[];
  focusEventIds: string[];
}
export interface VisibleConversation {
  session: string;
  root: string;
  idAttribute: string;
  rows: {
    selector: string;
    event: ConversationEvent['event'];
    textSelector?: string;
    format?: 'markdown' | 'text' | 'json';
    timestampAttribute?: string;
  }[];
  focusIds: string[];
  state: ConversationSnapshot['state'];
  basis: string;
  coverage: ConversationSnapshot['coverage'];
  missing?: string[];
}
export interface EgoEvidenceOptions {
  runId: string;
  origin: string;
  authorized: () => boolean | Promise<boolean>;
  interfaces?: ObservedRoute[];
  readConversations?: (context: {
    runItemId: string;
    actionOrdinal: number;
  }) => Promise<ConversationSnapshot[]>;
}
export interface EgoEvidencePort {
  readonly runId: string;
  check(): Promise<void>;
  viewport(): Promise<{
    bytes: Uint8Array;
    metadata: {
      width: number;
      height: number;
      pixelWidth: number;
      pixelHeight: number;
      deviceScaleFactor: number;
      capturedAt: string;
    };
  }>;
  conversations(context: {
    runItemId: string;
    actionOrdinal: number;
  }): Promise<ConversationSnapshot[]>;
  start(): Promise<void>;
  candidates(limit: number): Promise<unknown>;
  select(requestKey: string): Promise<unknown>;
  stop(): Promise<void>;
}
