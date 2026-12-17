import { z } from 'zod';
import { id, localId, time } from './contracts.js';
import { assertNoSecrets, digest, canonical } from './canonical.js';
import { invariant } from './errors.js';
import type {
  EgoPage,
  VisibleConversation,
  ConversationSnapshot,
} from './ports.js';
import type { UiStep } from './step-ownership.js';

const eventName = z.enum([
  'input.message',
  'ai.text',
  'message.delta',
  'ai.tool',
  'tool.start',
  'tool.result',
  'task.finished',
  'done',
  'confirmation.card',
  'confirmation.choice',
  'attachment',
  'interrupted',
  'unknown',
]);
const state = z.enum([
  'generating',
  'waiting',
  'finished',
  'cancelled',
  'interrupted',
  'unknown',
]);
const coverage = z.enum(['complete', 'partial', 'unknown']);
const note = z.string().trim().min(1).max(2000);
const data = z.strictObject({
  text: z.string().optional(),
  delta: z.string().optional(),
  messageId: localId.optional(),
  format: z.enum(['markdown', 'text', 'json']).optional(),
  label: z.string().optional(),
  options: z.array(z.string()).optional(),
  choice: z.string().optional(),
  fileName: z.string().optional(),
  evidenceRef: localId.optional(),
  sourceRef: localId.optional(),
  status: z.string().optional(),
});
const event = z.strictObject({
  eventId: localId,
  event: eventName,
  timestamp: time.optional(),
  sourceOrdinal: z.number().int().nonnegative().optional(),
  data,
});
export const snapshot = z
  .strictObject({
    session: localId,
    source: z.enum(['visibleDom', 'visibleStream', 'authorizedTranscript']),
    coverage,
    state,
    basis: note.optional(),
    missing: z.array(note).max(100).optional(),
    events: z.array(event).min(1).max(100000),
    focusEventIds: z.array(localId).min(1).max(10000),
  })
  .superRefine((x, ctx) => {
    const index = new Set(x.events.map((e) => e.eventId));
    if (
      index.size !== x.events.length ||
      new Set(x.focusEventIds).size !== x.focusEventIds.length ||
      !x.focusEventIds.every((e) => index.has(e))
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Events need unique source identifiers and exact focus links.',
      });
    if (
      x.coverage === 'complete' &&
      (!x.basis ||
        x.missing?.length ||
        x.events.some(
          (e) =>
            (['input.message', 'ai.text', 'confirmation.card'].includes(
              e.event,
            ) &&
              e.data.text === undefined) ||
            (e.event === 'message.delta' && e.data.delta === undefined) ||
            (e.event === 'confirmation.choice' &&
              !e.data.choice &&
              !e.data.text) ||
            (e.event === 'attachment' &&
              !e.data.evidenceRef &&
              !e.data.sourceRef),
        ))
    )
      ctx.addIssue({
        code: 'custom',
        message:
          'Complete coverage requires an observed source basis, text and attachment references.',
      });
  });
const visible = z.strictObject({
  session: localId,
  root: z.string().min(1),
  idAttribute: z.string().regex(/^[\w-]+$/),
  rows: z
    .array(
      z.strictObject({
        selector: z.string().min(1),
        event: eventName,
        textSelector: z.string().min(1).optional(),
        format: z.enum(['text', 'markdown', 'json']).optional(),
        timestampAttribute: z.string().min(1).optional(),
      }),
    )
    .min(1)
    .max(50),
  focusIds: z.array(localId).min(1).max(10000),
  coverage,
  state,
  basis: note,
  missing: z.array(note).optional(),
});

/** Read only an explicitly scoped conversation. No inferred scroll positions or hidden history. */
export async function readVisibleConversation(
  page: EgoPage,
  input: VisibleConversation,
): Promise<ConversationSnapshot> {
  const options = visible.parse(input);
  const raw = await page.evaluate((spec) => {
    const roots = document.querySelectorAll(spec.root);
    if (roots.length !== 1) return [];
    const result = [];
    for (const el of roots[0]!.querySelectorAll(
      spec.rows.map((r) => r.selector).join(','),
    )) {
      if (
        !el.getClientRects().length ||
        el.closest('[hidden],[aria-hidden=true]')
      )
        continue;
      const row = spec.rows.find((r) => el.matches(r.selector));
      if (!row) continue;
      const textEl = row.textSelector ? el.querySelector(row.textSelector) : el;
      const text =
        textEl instanceof HTMLElement && textEl.getClientRects().length
          ? textEl.innerText
          : null;
      result.push({
        id: el.getAttribute(spec.idAttribute),
        name: row.event,
        text,
        format: row.format ?? 'text',
        timestamp: row.timestampAttribute
          ? el.getAttribute(row.timestampAttribute)
          : null,
      });
    }
    return result;
  }, options);
  const rows = z
    .array(
      z.strictObject({
        id: localId,
        name: eventName,
        text: z.string(),
        format: z.enum(['markdown', 'text', 'json']),
        timestamp: time.nullable(),
      }),
    )
    .min(1)
    .parse(raw);
  const events = rows.map((row) => ({
    eventId: 'dom-' + digest(row),
    event: row.name,
    data: {
      messageId: row.id,
      format: row.format,
      ...(row.name === 'message.delta'
        ? { delta: row.text }
        : { text: row.text }),
    },
    ...(row.timestamp ? { timestamp: row.timestamp } : {}),
  }));
  const missing = [...(options.missing ?? [])];
  if (!options.focusIds.every((k) => rows.some((r) => r.id === k)))
    missing.push('当前消息未全部挂载在可见对话中');
  const result: ConversationSnapshot = {
    session: options.session,
    source: 'visibleDom',
    coverage: missing.length ? 'partial' : options.coverage,
    state: options.state,
    basis: options.basis,
    ...(missing.length ? { missing } : {}),
    events,
    focusEventIds: events
      .filter((e) => options.focusIds.includes(e.data.messageId))
      .map((e) => e.eventId),
  };
  assertNoSecrets(result);
  snapshot.parse(result);
  return result;
}
export const segment = z.strictObject({
  stepId: id,
  capturedAt: time,
  snapshots: z.array(snapshot).min(1).max(100),
});
export type Segment = z.infer<typeof segment>;
export function assembleConversations(steps: UiStep[], segments: Segment[]) {
  const groups = new Map<
    string,
    {
      events: Map<string, z.infer<typeof event>>;
      sources: {
        source: string;
        capturedAt: string;
        actionOrdinal: number;
        coverage: string;
        state: string;
        basis: string | null;
        missing: string[];
        eventIds: string[];
      }[];
      focus: Map<string, Set<string>>;
    }
  >();
  for (const part of segments) {
    const step = steps.find((s) => s.actionId === part.stepId);
    invariant(
      step,
      'DIALOG_OUTSIDE_ACTION',
      'Stored transcript points to another action.',
    );
    for (const s of part.snapshots) {
      let group = groups.get(s.session);
      if (!group) {
        group = { events: new Map(), sources: [], focus: new Map() };
        groups.set(s.session, group);
      }
      for (const e of s.events) {
        const old = group.events.get(e.eventId);
        invariant(
          !old || canonical(old) === canonical(e),
          'EVENT_ID_CONFLICT',
          'Use separate source event ids for revisions, stream chunks and retries.',
        );
        group.events.set(e.eventId, e);
      }
      group.sources.push({
        source: s.source,
        capturedAt: part.capturedAt,
        actionOrdinal: step.actionOrdinal,
        coverage: s.coverage,
        state: s.state,
        basis: s.basis ?? null,
        missing: s.missing ?? [],
        eventIds: s.events.map((e) => e.eventId),
      });
      const focus = group.focus.get(step.actionId) ?? new Set<string>();
      s.focusEventIds.forEach((v) => focus.add(v));
      group.focus.set(step.actionId, focus);
    }
  }
  return [...groups].map(([session, group]) => {
    const events = [...group.events.values()];
    if (events.every((e) => e.sourceOrdinal !== undefined)) {
      invariant(
        new Set(events.map((e) => e.sourceOrdinal)).size === events.length,
        'EVENT_ORDER_CONFLICT',
        'A source position cannot refer to two events in one conversation.',
      );
      events.sort((a, b) => a.sourceOrdinal! - b.sourceOrdinal!);
    }
    const last = group.sources.at(-1)!;
    const complete =
      group.sources.every(
        (s) => s.coverage === 'complete' && !s.missing.length,
      ) &&
      events.some((e) => e.event === 'input.message') &&
      events.some((e) => e.event !== 'input.message') &&
      !['generating', 'unknown'].includes(last.state);
    const reason = !complete
      ? (group.sources.flatMap((x) => x.missing)[0] ??
        '本次对话未取得完整输入、回复或可靠结束依据')
      : null;
    const body = {
      schemaVersion: 'ath.conversation-evidence.v1',
      session,
      state: last.state,
      coverage: complete ? 'complete' : 'partial',
      reason,
      sources: group.sources,
      events: events.map((e, index) => ({
        ...e,
        sequence: index + 1,
        role:
          e.event === 'input.message' || e.event === 'confirmation.choice'
            ? 'user'
            : ['ai.text', 'message.delta', 'confirmation.card'].includes(
                  e.event,
                )
              ? 'assistant'
              : e.event.includes('tool')
                ? 'tool'
                : 'event',
      })),
    };
    return {
      body,
      complete,
      reason,
      focus: group.focus,
      capturedAt: last.capturedAt,
    };
  });
}
