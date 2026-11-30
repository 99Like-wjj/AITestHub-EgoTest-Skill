import provenance from '../contracts/v2-provenance.json' with { type: 'json' };
import { platformSchema, validateToolInput } from './platform-schema.js';
import {
  validateResultEvidence,
  type ManifestItem,
  type ResultItem,
} from './contracts.js';

export const v2Component = platformSchema;
export const validateV2Tool = validateToolInput;
export function readV2<T>(name: string, value: unknown): T {
  v2Component(`ui-delivery.${name}`).parse(value);
  if (name === 'uiResultBatchSchema')
    for (const item of (value as ResultBatch).items)
      validateResultEvidence(item);
  return structuredClone(value) as T;
}
export const v2ContractArtifactId = provenance.artifactId;
export interface Descriptor {
  descriptorId: string;
  core: Omit<ResultItem, 'evidenceRefs'>;
  expectedRefCount: number;
  segmentCount: number;
  fullRefsDigest: string;
  itemDigest: string;
}
export interface RefSegment {
  descriptorId: string;
  segmentIndex: number;
  startIndex: number;
  evidenceRefs: string[];
}
export interface ExplicitNotExecuted {
  runItemId: string;
  localResultId: string;
  reason: string;
  endedAt?: string | undefined;
}
export interface ResultBatch {
  schemaVersion: 'ath.result-batch.v2';
  runId: string;
  batchId: string;
  snapshotDigest: string;
  items: ResultItem[];
  evidenceManifest: ManifestItem[];
  explicitNotExecutedItems: ExplicitNotExecuted[];
  descriptors: Descriptor[];
  evidenceSegments: RefSegment[];
}
export interface BatchItemReceipt {
  objectId: string;
  kind: 'result' | 'notExecuted' | 'descriptor' | 'segment';
  runItemId: string | null;
  status: 'accepted' | 'skipped' | 'conflict' | 'rejected' | 'pendingAssembly';
  resultId: string | null;
  revisionId: string | null;
  descriptorId: string | null;
  code: string | null;
}
export interface BatchReceipt {
  batchId: string;
  runId: string;
  snapshotDigest: string;
  semanticDigest: string;
  resultsAccepted: number;
  ledgerVersion: string;
  ledgerDigest: string;
  deliveryStatus: string;
  missingFilesScope: 'batch';
  missingFileIds: string[];
  reportId: string | null;
  perItemResults: BatchItemReceipt[];
  executionStateChanged: false;
}
export interface ExecutionFact {
  id: string;
  runId: string;
  sequence: string;
  kind: 'end' | 'resume';
  commandId: string | null;
  previousFactId: string | null;
  endFactId: string | null;
  resumeFactId: string | null;
  endKind: 'normal' | 'terminated' | 'interrupted' | 'legacy' | null;
  endedAt: string | null;
  resumedAt: string | null;
  reason: string;
  provenance: string;
  legacyState: string | null;
  receivedAt: string;
}
export interface DeliveryStatus {
  protocolVersion: 'ath.ui-delivery.v2';
  runId: string;
  projectId: string;
  snapshotDigest: string;
  mode: 'nativeV2' | 'legacyDeliveryOnly' | 'legacyResumed' | null;
  rowVersion: number;
  headRowVersion: number | null;
  executionState: string;
  executionProvenance: string;
  endedAt: string | null;
  reportId: string | null;
  progressSequence: string;
  completedItems: number;
  progressClosedAt: string | null;
  lastProgressAt: string | null;
  ledgerVersion: string;
  ledgerDigest: string;
  batchCount: number;
  totalItems: number;
  reportedItems: number;
  notReportedItems: number;
  pendingDescriptors: number;
  missingFileCount: number;
  lastFact: ExecutionFact | null;
  lastEndFact: ExecutionFact | null;
  lastResumeFact: ExecutionFact | null;
  latestSeal: {
    id: string;
    runId: string;
    commandId: string;
    ledgerVersion: string;
    ledgerDigest: string;
    coverageDigest: string;
    coverageCount: number;
    endFactId: string;
    createdAt: string;
  } | null;
  deliveryStatus: string;
  page: {
    kind: 'items' | 'files' | 'batches' | 'descriptors' | 'facts';
    items: Record<string, unknown>[];
    hasMore: boolean;
    nextCursor: string | null;
  };
}
