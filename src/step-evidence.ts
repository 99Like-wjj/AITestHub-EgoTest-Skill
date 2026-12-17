import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, lstat, realpath } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import {
  assertNoSecrets,
  bytesHash,
  canonical,
  digest,
  parseJson,
} from './canonical.js';
import type { EvidenceFileClient } from './client.js';
import type { ResultItem } from './contracts.js';
import type { UiStep, EvidenceAction } from './step-ownership.js';
import { itemSteps, viewport } from './step-ownership.js';
import {
  segment,
  assembleConversations,
  type Segment,
} from './conversation.js';
import { checkViewportPng } from './viewport.js';
import type { LocalResult, ExecutionStore, View } from './store.js';
import type { EgoEvidencePort } from './ports.js';
import { invariant } from './errors.js';

export class StepEvidence {
  constructor(
    readonly store: ExecutionStore,
    readonly files: EvidenceFileClient,
    readonly session?: EgoEvidencePort,
  ) {}
  ego() {
    invariant(
      this.session && this.session.runId === this.store.runId,
      'EGO_SESSION_REQUIRED',
      'Bind the authorized Ego page to this run.',
    );
    return this.session;
  }
  private async active(stepId: string) {
    const view = await this.store.read(),
      step = view.steps.get(stepId);
    invariant(
      step && !step.closedAt && !view.results.has(step.runItemId),
      'STEP_NOT_ACTIVE',
      'Read the active step before capture. Do not repeat a business action.',
    );
    return step;
  }
  private async writeJson(key: string, body: unknown) {
    assertNoSecrets(body);
    this.files.ports.result.assertSafe(body);
    const text = canonical(body);
    const existing = await this.store.workspace.readText(key);
    invariant(
      existing === null || existing === text,
      'CAPTURE_FILE_CHANGED',
      'Captured JSON differs from the retained local file.',
    );
    if (existing === null)
      await this.store.workspace.writeTextAtomic(key, text);
  }
  private async checkImage(image: NonNullable<UiStep['viewport']>, view: View) {
    const original = view.evidence.get(image.evidenceRef);
    invariant(
      original &&
        original.type === 'screenshot' &&
        original.captureCompleteness === 'viewport' &&
        original.source === 'original' &&
        original.capturedAt === image.capturedAt,
      'NO_CAPTURE_PROOF',
      'Missing independent capture record.',
    );
    const path = this.files.evidencePath(original.relativePath);
    const inspected = await this.files.ports.files.inspectFile(path);
    invariant(
      inspected.sha256 === original.sha256 &&
        inspected.bytes === original.bytes &&
        BigInt(inspected.bytes) <= 104857600n,
      'LOCAL_EVIDENCE_CHANGED',
      'The original viewport bytes changed.',
    );
    const data = await readFile(path);
    const pixels = checkViewportPng(data, image);
    invariant(
      bytesHash(data) === original.sha256 &&
        pixels.pixelWidth === image.pixelWidth &&
        pixels.pixelHeight === image.pixelHeight,
      'LOCAL_EVIDENCE_CHANGED',
      'The image no longer matches its live capture.',
    );
  }
  private async saveImage(step: UiStep) {
    const ego = this.ego();
    const { bytes, metadata } = await ego.viewport();
    const data = Buffer.from(bytes);
    const captureId = randomUUID();
    const evidenceRef = 'viewport-' + captureId;
    const image = viewport.parse({ ...metadata, evidenceRef, captureId });
    const actual = checkViewportPng(data, image);
    invariant(
      actual.pixelHeight === image.pixelHeight &&
        actual.pixelWidth === image.pixelWidth,
      'VIEWPORT_SIZE_MISMATCH',
      'The viewport pixels differ from capture metadata.',
    );
    const relativePath = 'evidence/' + evidenceRef + '.png',
      path = this.files.evidencePath(relativePath);
    const base = resolve(this.files.ports.privateRoot);
    const expected = resolve(
      await realpath(base),
      this.store.prefix,
      'evidence',
    );
    const parent = dirname(path);
    invariant(
      (await realpath(dirname(parent))) === dirname(expected),
      'UNSAFE_PATH',
      'Only the owned run directory may contain evidence.',
    );
    await mkdir(parent, { recursive: true, mode: 0o700 });
    invariant(
      !(await lstat(parent)).isSymbolicLink() &&
        (await realpath(parent)) === expected,
      'UNSAFE_PATH',
      'Capture storage is not the owned evidence folder.',
    );
    await ego.check();
    await writeFile(path, data, { flag: 'wx', mode: 0o600 });
    const indexed = await this.files.indexEvidence({
      localEvidenceId: evidenceRef,
      relativePath,
      originalName: 'step-' + step.actionOrdinal + '-viewport.png',
      mediaType: 'image/png',
      type: 'screenshot',
      captureCompleteness: 'viewport',
      source: 'original',
      capturedAt: image.capturedAt,
    });
    invariant(
      indexed.sha256 === bytesHash(data),
      'LOCAL_EVIDENCE_CHANGED',
      'Disk bytes differ from the live capture.',
    );
    return this.store.updateStep(step, {
      segments: step.segments,
      gaps: step.gaps,
      viewport: image,
    });
  }
  async dialog(stepId: string) {
    const step = await this.active(stepId);
    invariant(
      step.kind === 'conversation',
      'CONVERSATION_SCOPE_REQUIRED',
      'Open this action as a conversation step.',
    );
    const ego = this.ego();
    const part = segment.parse({
      stepId,
      capturedAt: new Date().toISOString(),
      snapshots: await ego.conversations({
        runItemId: step.runItemId,
        actionOrdinal: step.actionOrdinal,
      }),
    });
    const sha = digest(part);
    await ego.check();
    await this.writeJson(this.store.prefix + '/dialog/' + sha + '.json', part);
    const next = await this.store.updateStep(step, {
      segments: [...step.segments, sha],
      gaps: step.gaps,
    });
    return {
      segments: next.segments.length,
      events: part.snapshots.reduce((n, x) => n + x.events.length, 0),
      partial: part.snapshots.some((s) => s.coverage !== 'complete'),
    };
  }
  async close(
    stepId: string,
    options: {
      viewportGap?: string | undefined;
      conversationGap?: string | undefined;
      useSavedDialog?: boolean | undefined;
    },
  ) {
    let step = await this.active(stepId);
    invariant(
      !options.viewportGap || !step.viewport,
      'CAPTURE_ALREADY_SAVED',
      'Do not hide a retained screenshot with a gap.',
    );
    invariant(
      step.kind === 'conversation' ||
        (!options.conversationGap && !options.useSavedDialog),
      'CONVERSATION_SCOPE_REQUIRED',
      'This is a regular UI action.',
    );
    if (!step.viewport && !options.viewportGap)
      step = await this.saveImage(step);
    if (
      step.kind === 'conversation' &&
      !options.conversationGap &&
      !options.useSavedDialog
    ) {
      await this.dialog(stepId);
      step = await this.active(stepId);
    }
    const gaps: UiStep['gaps'] = [];
    if (options.viewportGap)
      gaps.push({
        kind: 'viewport',
        state: 'notCaptured',
        reason: options.viewportGap,
      });
    if (options.conversationGap)
      gaps.push({
        kind: 'conversation',
        state: step.segments.length ? 'incomplete' : 'notCaptured',
        reason: options.conversationGap,
      });
    if (step.viewport)
      await this.checkImage(step.viewport, await this.store.read());
    const closed = await this.store.updateStep(step, {
      segments: step.segments,
      gaps,
      closedAt: new Date().toISOString(),
    });
    return {
      stepId,
      actionOrdinal: closed.actionOrdinal,
      viewport: closed.viewport?.evidenceRef ?? null,
      dialogSegments: closed.segments.length,
      gaps,
    };
  }
  async selectNetwork(requestKey: string) {
    const ego = this.ego();
    const body = await ego.select(requestKey);
    const localEvidenceId = 'exchange-' + randomUUID(),
      relativePath = 'evidence/' + localEvidenceId + '.json';
    await ego.check();
    await this.writeJson(this.store.prefix + '/' + relativePath, body);
    return this.files.indexEvidence({
      localEvidenceId,
      relativePath,
      originalName: 'request-response.json',
      type: 'requestResponse',
      mediaType: 'application/json',
      captureCompleteness: 'partial',
      source: 'derived',
      capturedAt: new Date().toISOString(),
    });
  }
  async collect(runItemId: string) {
    const view = await this.store.read();
    invariant(
      view.scope.items.some((s) => s.runItemId === runItemId),
      'OUTSIDE_SCOPE',
      'Unknown item.',
    );
    const steps = itemSteps(view, runItemId);
    const parts: Segment[] = [];
    for (const step of steps) {
      invariant(
        step.closedAt,
        'STEP_NOT_CLOSED',
        'Check the step before leaving the authorized UI. Missing material must be declared explicitly.',
      );
      if (step.viewport) await this.checkImage(step.viewport, view);
      for (const sha of step.segments) {
        const raw = await this.store.workspace.readText(
          this.store.prefix + '/dialog/' + sha + '.json',
        );
        invariant(
          raw && bytesHash(Buffer.from(raw)) === sha,
          'LOCAL_EVIDENCE_CHANGED',
          'The original transcript segment is missing or changed.',
        );
        const part = segment.parse(parseJson(raw));
        invariant(
          part.stepId === step.actionId,
          'CONVERSATION_SOURCE_MISMATCH',
          'Wrong transcript step.',
        );
        parts.push(part);
      }
    }
    const dialogues = assembleConversations(steps, parts);
    const actions: EvidenceAction[] = steps.map((s) => ({
      actionOrdinal: s.actionOrdinal,
      actionId: s.actionId,
      evidenceRefs: s.viewport ? [s.viewport.evidenceRef] : [],
      ...(s.viewport ? { viewport: s.viewport } : {}),
      gaps: [...s.gaps],
    }));
    for (const [i, dialog] of dialogues.entries()) {
      const attachments = dialog.body.events.flatMap((e) =>
        e.data.evidenceRef ? [e.data.evidenceRef] : [],
      );
      invariant(
        attachments.every((k) => view.evidence.get(k)?.type === 'attachment'),
        'CONVERSATION_ATTACHMENT_MISSING',
        'Index the actual attachment or specify the missing material in the source.',
      );
      const evidenceRef = 'dialog-' + digest({ runItemId, body: dialog.body });
      const relativePath = 'evidence/' + evidenceRef + '.json';
      await this.writeJson(this.store.prefix + '/' + relativePath, dialog.body);
      const original = await this.files.indexEvidence({
        localEvidenceId: evidenceRef,
        relativePath,
        originalName: 'conversation-' + (i + 1) + '.json',
        type: 'conversation',
        mediaType: 'application/json',
        captureCompleteness: dialog.complete ? 'full' : 'partial',
        source: 'original',
        capturedAt: dialog.capturedAt,
      });
      invariant(
        original.sha256 === digest(dialog.body),
        'LOCAL_EVIDENCE_CHANGED',
        'Dialog bytes changed after capture.',
      );
      const associated = new Set(
        [...dialog.focus.values()].flatMap((ids) => [...ids]),
      );
      invariant(
        dialog.body.events.every(
          (e) => !e.data.evidenceRef || associated.has(e.eventId),
        ),
        'ATTACHMENT_ACTION_REQUIRED',
        'An attachment must identify its actual action.',
      );
      for (const a of actions) {
        const focus = dialog.focus.get(a.actionId);
        if (!focus) continue;
        a.evidenceRefs.push(evidenceRef);
        for (const event of dialog.body.events) {
          const ref = event.data.evidenceRef;
          if (ref && focus.has(event.eventId) && !a.evidenceRefs.includes(ref))
            a.evidenceRefs.push(ref);
        }
        (a.conversations ??= []).push({ evidenceRef, eventIds: [...focus] });
        if (dialog.reason)
          (a.gaps ??= []).push({
            kind: 'conversation',
            state: 'incomplete',
            reason: dialog.reason,
          });
      }
    }
    return actions;
  }
  async bind(input: LocalResult): Promise<LocalResult> {
    const { item } = input;
    const actions = await this.collect(item.runItemId);
    if (!actions.length) return input;
    const refs = new Set(item.evidenceRefs);
    for (const action of actions) {
      for (const obs of item.observations ?? []) {
        if (obs.actionOrdinals?.includes(action.actionOrdinal))
          for (const ref of obs.evidenceRefs ?? []) {
            if (!action.evidenceRefs.includes(ref))
              action.evidenceRefs.push(ref);
          }
      }
      for (const ref of action.evidenceRefs) refs.add(ref);
    }
    const actionEvidence = { version: 1 as const, actions };
    invariant(
      !item.actionEvidence ||
        digest(item.actionEvidence) === digest(actionEvidence),
      'STEP_CAPTURE_MISMATCH',
      'The submitted step mapping differs from the retained captures.',
    );
    return {
      ...input,
      item: { ...item, evidenceRefs: [...refs], actionEvidence },
    };
  }
  async verify(view: View, items: ResultItem[]) {
    const seen = new Set<string>();
    for (const item of items) {
      for (const action of item.actionEvidence?.actions ?? []) {
        if (action.viewport) {
          await this.checkImage(action.viewport, view);
          const file = view.evidence.get(action.viewport.evidenceRef);
          if (file?.fileId) {
            invariant(
              !seen.has(file.fileId),
              'SHARED_VIEWPORT',
              'A registered main image cannot be reused between steps.',
            );
            seen.add(file.fileId);
          }
        }
        for (const link of action.conversations ?? []) {
          if (seen.has(link.evidenceRef)) continue;
          seen.add(link.evidenceRef);
          const file = view.evidence.get(link.evidenceRef);
          invariant(
            file?.type === 'conversation',
            'NO_CONVERSATION_PROOF',
            'The original transcript is missing.',
          );
          const actual = await this.files.ports.files.inspectFile(
            this.files.evidencePath(file.relativePath),
          );
          invariant(
            actual.sha256 === file.sha256 && actual.bytes === file.bytes,
            'LOCAL_EVIDENCE_CHANGED',
            'The original transcript changed.',
          );
        }
      }
    }
  }
}
