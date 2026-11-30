import { z } from 'zod';
import {
  id,
  evidenceSchema,
  resultSchema,
  type ExecutionScope,
  type ResultItem,
} from './contracts.js';
import { invariant } from './errors.js';
import {
  supportsFailedSource,
  type UiBlockageSource,
} from './ui-blockage-rules.js';

const sourceResult = z.object({
  result: z.object({
    id,
    runId: id,
    runItemId: id,
    revisionId: id,
    content: resultSchema,
    scopeItem: z
      .object({ assertions: z.array(z.object({ id: z.string() })).optional() })
      .optional(),
    evidence: z.array(
      z.object({
        fileId: id,
        manifest: evidenceSchema,
        source: z.enum(['original', 'manualAddition']),
      }),
    ),
  }),
});
const sourceFinding = z.object({
  problem: z.object({
    id,
    projectId: id,
    runId: id,
    source: z.literal('extraFinding'),
    state: z.enum(['pendingConfirmation', 'confirmed']),
    sourceResultId: id.nullable(),
  }),
  evidence: z.array(
    z.object({
      manifest: evidenceSchema,
      fileAvailable: z.boolean(),
      fileStatus: z.string(),
    }),
  ),
});
export async function verifyBlockageSource(
  scope: ExecutionScope,
  target: ResultItem,
  source: UiBlockageSource,
  read: (tool: string, args: Record<string, unknown>) => Promise<unknown>,
  verifiedFiles: () => Promise<ReadonlySet<string>>,
) {
  if (source.kind === 'sameResult') return;
  const getResult = async (resultId: string) =>
    sourceResult.parse(
      await read('ath_results', {
        op: 'get',
        projectId: scope.projectId,
        id: resultId,
      }),
    ).result;
  const message =
    'The upstream source must be an evidenced failure or independent finding of this run.';
  const adequate = (m: { source: string; captureCompleteness: string }) =>
    m.source === 'original' &&
    !['missing', 'summary'].includes(m.captureCompleteness);
  if (source.kind === 'finding') {
    const { problem, evidence } = sourceFinding.parse(
      await read('ath_problems', {
        op: 'get',
        projectId: scope.projectId,
        id: source.problemId,
      }),
    );
    invariant(
      problem.id === source.problemId &&
        problem.projectId === scope.projectId &&
        problem.runId === scope.runId,
      'BLOCKAGE_SOURCE_SCOPE',
      message,
    );
    if (problem.sourceResultId)
      invariant(
        (await getResult(problem.sourceResultId)).runItemId !==
          target.runItemId,
        'BLOCKAGE_SELF_REFERENCE',
        message,
      );
    invariant(
      source.evidenceRefs.every((ref) =>
        evidence.some(
          (e) =>
            e.manifest.localEvidenceId === ref &&
            e.fileAvailable &&
            e.fileStatus === 'verified' &&
            adequate(e.manifest),
        ),
      ),
      'BLOCKAGE_EVIDENCE_REQUIRED',
      message,
    );
    return;
  }
  const result = await getResult(source.resultId);
  invariant(
    result.id === source.resultId &&
      result.revisionId === source.revisionId &&
      result.runId === scope.runId &&
      result.runItemId !== target.runItemId,
    'BLOCKAGE_SOURCE_SCOPE',
    message,
  );
  invariant(
    (!!source.assertionId || !result.scopeItem?.assertions?.length) &&
      supportsFailedSource(
        result.content,
        source.assertionId,
        source.evidenceRefs,
      ),
    'BLOCKAGE_SOURCE_NOT_FAILED',
    message,
  );
  const files = await verifiedFiles();
  invariant(
    source.evidenceRefs.every((ref) =>
      result.evidence.some(
        (e) =>
          e.manifest.localEvidenceId === ref &&
          e.source === 'original' &&
          adequate(e.manifest) &&
          files.has(e.fileId),
      ),
    ),
    'BLOCKAGE_EVIDENCE_REQUIRED',
    message,
  );
}
