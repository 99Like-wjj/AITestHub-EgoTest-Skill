import { z } from 'zod';
import { digest } from './canonical.js';
import type { ResultItem } from './contracts.js';
import type { View } from './store.js';
import { invariant } from './errors.js';

const ref = z.string().min(1).max(200);
export const viewport = z.strictObject({
  evidenceRef: ref,
  captureId: ref,
  capturedAt: z.iso.datetime({ offset: true }),
  width: z.number().positive(),
  height: z.number().positive(),
  deviceScaleFactor: z.number().positive(),
  pixelWidth: z.number().int().positive(),
  pixelHeight: z.number().int().positive(),
});
const conversation = z.strictObject({
  evidenceRef: ref,
  eventIds: z.array(ref).min(1).max(10000),
});
const gap = z.strictObject({
  kind: z.enum(['viewport', 'conversation']),
  state: z.enum(['notCaptured', 'incomplete', 'pendingUpload', 'uploadFailed']),
  reason: z.string().trim().min(1).max(2000),
});
export const stepSchema = z.strictObject({
  runItemId: z.uuid(),
  actionOrdinal: z.number().int().min(1).max(1000),
  actionId: z.uuid(),
  kind: z.enum(['ui', 'conversation']),
  openedAt: z.iso.datetime(),
  closedAt: z.iso.datetime().optional(),
  viewport: viewport.optional(),
  segments: z.array(z.string().regex(/^[a-f0-9]{64}$/)),
  gaps: z.array(gap).max(100),
});
export type UiStep = z.infer<typeof stepSchema>;
export const actionSchema = z.strictObject({
  actionId: ref,
  actionOrdinal: z.number().int().min(1).max(1000),
  evidenceRefs: z.array(ref).max(1000),
  viewport: viewport.optional(),
  conversations: z.array(conversation).max(100).optional(),
  gaps: z.array(gap).max(100).optional(),
});
export type EvidenceAction = z.infer<typeof actionSchema>;
export interface ActionEvidence {
  version: 1;
  actions: EvidenceAction[];
}
export function itemSteps(view: View, runItemId: string) {
  return [...view.steps.values()].filter((s) => s.runItemId === runItemId);
}
export function verifyActionLinks(item: ResultItem) {
  if (!item.actionEvidence) return;
  const { actions } = item.actionEvidence;
  const unique = (values: string[]) => values.length === new Set(values).size;
  const images = actions.flatMap((a) => (a.viewport ? [a.viewport] : []));
  const all = new Set(item.evidenceRefs);
  invariant(
    item.actionEvidence.version === 1 &&
      actions.length === (item.actualActions?.length ?? 0) &&
      unique(actions.map((a) => a.actionId)) &&
      unique(images.map((x) => x.captureId)) &&
      unique(images.map((x) => x.evidenceRef)),
    'INVALID_ACTION_EVIDENCE',
    'Every actual action needs an independent record.',
  );
  for (const [index, a] of actions.entries()) {
    const refs = new Set(a.evidenceRefs);
    invariant(
      a.actionOrdinal === index + 1 &&
        refs.size === a.evidenceRefs.length &&
        a.evidenceRefs.every((e) => all.has(e)) &&
        (a.viewport
          ? refs.has(a.viewport.evidenceRef)
          : a.gaps?.some((g) => g.kind === 'viewport')) &&
        !images.some(
          (v) =>
            v.evidenceRef !== a.viewport?.evidenceRef &&
            refs.has(v.evidenceRef),
        ) &&
        a.conversations?.every(
          (c) => refs.has(c.evidenceRef) && unique(c.eventIds),
        ) !== false,
      'MISBOUND_STEP_EVIDENCE',
      'Each action must own its main image or document a gap. Check conversation and supporting links.',
    );
  }
}
export function validateLocalSteps(item: ResultItem, view: View) {
  const steps = itemSteps(view, item.runItemId);
  if (item.originalOutcome === 'notExecuted') {
    invariant(
      steps.length === 0 && !item.actualActions?.length && !item.actionEvidence,
      'NOT_EXECUTED_CONFLICT',
      'An item with UI steps cannot be marked unexecuted.',
    );
    return;
  }
  if (
    !steps.length &&
    !item.actualActions?.length &&
    item.originalOutcome === 'blocked'
  )
    return;
  invariant(
    steps.length > 0 &&
      steps.length === item.actualActions?.length &&
      item.actualActions.every((a) => a.trim()) &&
      item.actionEvidence,
    'STEP_CAPTURE_REQUIRED',
    'Open and close every actual UI step with an independent viewport or explicit gap.',
  );
  verifyActionLinks(item);
  const refs = new Set(item.evidenceRefs);
  const conversationRefs = new Set<string>();
  for (const [index, step] of steps.entries()) {
    const a = item.actionEvidence.actions[index];
    invariant(
      a &&
        a.actionId === step.actionId &&
        a.actionOrdinal === step.actionOrdinal &&
        step.closedAt &&
        digest(a.viewport ?? null) === digest(step.viewport ?? null) &&
        step.gaps.every((g) => a.gaps?.some((x) => digest(x) === digest(g))),
      'STEP_CAPTURE_MISMATCH',
      'The capture must come from this closed action in the original run.',
    );
    if (a.viewport) {
      const image = view.evidence.get(a.viewport.evidenceRef);
      invariant(
        image?.type === 'screenshot' &&
          image.source === 'original' &&
          image.captureCompleteness === 'viewport' &&
          image.capturedAt === a.viewport.capturedAt,
        'NO_CAPTURE_PROOF',
        'The original captured viewport is missing.',
      );
      for (const entry of item.observations ?? [])
        if (entry.evidenceRefs?.includes(a.viewport.evidenceRef))
          invariant(
            entry.actionOrdinals?.length === 1 &&
              entry.actionOrdinals[0] === a.actionOrdinal,
            'MISBOUND_STEP_EVIDENCE',
            'A main image may only accompany its own action.',
          );
    }
    invariant(
      a.evidenceRefs.every((ref) => {
        const f = view.evidence.get(ref);
        return (
          f?.type !== 'conversation' ||
          f.captureCompleteness !== 'full' ||
          a.conversations?.some((link) => link.evidenceRef === ref)
        );
      }),
      'CONVERSATION_SOURCE_MISMATCH',
      'A complete dialog requires message positions for the referenced step.',
    );
    if (step.kind === 'conversation')
      invariant(
        a.conversations?.length ||
          a.gaps?.some((g) => g.kind === 'conversation'),
        'CONVERSATION_REQUIRED',
        'The test conversation or its specific gap must be retained.',
      );
    for (const link of a.conversations ?? []) {
      invariant(
        view.evidence.get(link.evidenceRef)?.type === 'conversation' &&
          step.segments.length,
        'CONVERSATION_SOURCE_MISMATCH',
        'A conversation must be bound to an original capture.',
      );
      conversationRefs.add(link.evidenceRef);
    }
  }
  for (const key of refs) {
    const entry = view.evidence.get(key);
    if (
      entry?.type === 'screenshot' &&
      entry.captureCompleteness === 'viewport'
    )
      invariant(
        steps.some((s) => s.viewport?.evidenceRef === key),
        'NO_CAPTURE_PROOF',
        'A self-declared or borrowed image is not this step viewport.',
      );
    if (entry?.type === 'conversation' && entry.captureCompleteness === 'full')
      invariant(
        conversationRefs.has(key),
        'NO_CONVERSATION_PROOF',
        'Index full conversation files from the live reader.',
      );
  }
}
