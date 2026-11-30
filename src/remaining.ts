import type { View } from './store.js';
import { invariant } from './errors.js';

export function remainingGoals(
  view: View,
  afterRunItemId?: string,
  limit = 20,
) {
  invariant(
    Number.isInteger(limit) && limit >= 1 && limit <= 100,
    'INVALID_PAGE_SIZE',
    'Remaining-work pages contain 1 to 100 items.',
  );
  const unresolvedItems = new Set(
    [...view.actions.values()]
      .filter((a) => ['intent', 'dispatched', 'unknown'].includes(a.status))
      .map((a) => a.runItemId),
  );
  const start = afterRunItemId
    ? view.scope.items.findIndex((item) => item.runItemId === afterRunItemId) +
      1
    : 0;
  invariant(
    !afterRunItemId || start > 0,
    'OUTSIDE_SCOPE',
    'Unknown remaining-work cursor.',
  );
  const pending = view.scope.items.slice(start).flatMap((item) => {
    const result = view.results.get(item.runItemId)?.item;
    const recorded = new Map(
      result?.assertionResults?.map((a) => [a.assertionId, a]),
    );
    const assertions = (item.content.assertions ?? [])
      .filter(
        (a) =>
          !['passed', 'failed'].includes(recorded.get(a.id)?.outcome ?? ''),
      )
      .map((a) => ({
        assertionId: a.id,
        expected: a.expected,
        outcome: recorded.get(a.id)?.outcome ?? null,
        reason: recorded.get(a.id)?.reason ?? null,
      }));
    if (
      !assertions.length &&
      !unresolvedItems.has(item.runItemId) &&
      result &&
      ['passed', 'failed'].includes(result.originalOutcome)
    )
      return [];
    return [{ item, result, assertions }];
  });
  const rows = pending.slice(0, limit).map(({ item, result, assertions }) => {
    const observations = [...view.observations.values()].filter(
      (o) => o.runItemId === item.runItemId,
    );
    const actions = [...view.actions.values()].filter(
      (a) => a.runItemId === item.runItemId,
    );
    return {
      runItemId: item.runItemId,
      title: item.content.title,
      assertions,
      reportedLocalOutcome: result?.originalOutcome ?? null,
      actions: actions.map(({ actionId, summary, status, attempted }) => ({
        actionId,
        summary,
        status,
        attempted,
      })),
      recordedActions: result?.actualActions ?? [],
      unresolvedActionIds: actions
        .filter((a) => ['intent', 'dispatched', 'unknown'].includes(a.status))
        .map((a) => a.actionId),
      notes: observations
        .filter((o) => o.remaining)
        .map((o) => ({
          observationId: o.observationId,
          observedAt: o.observedAt,
          summary: o.summary,
          ...o.remaining,
        })),
      reason: result?.reason ?? null,
      evidenceGaps: result?.evidenceGaps ?? [],
      blockages: result?.blockages ?? [],
    };
  });
  const hasMore = pending.length > limit;
  return {
    runId: view.scope.runId,
    snapshotDigest: view.scope.snapshotDigest,
    sequence: view.sequence,
    rows,
    hasMore,
    nextCursor: hasMore ? rows.at(-1)!.runItemId : null,
  };
}
