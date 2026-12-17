import { z } from 'zod';
import { captureViewport } from './viewport.js';
import { invariant } from './errors.js';
import { NetworkEvidence, origin } from './network-evidence.js';
import type { EgoPage, EgoEvidenceOptions, EgoEvidencePort } from './ports.js';

/** One live authorized Ego page. JSON callers cannot provide selectors, URLs or code. */
export function createEgoEvidenceSession(
  page: EgoPage,
  options: EgoEvidenceOptions,
): EgoEvidencePort {
  const runId = z.uuid().parse(options.runId),
    source = origin.parse(options.origin);
  const { authorized, readConversations } = options;
  let revoked = false;
  const check = async () => {
    try {
      invariant(
        !revoked &&
          (await authorized()) &&
          new URL(await page.url()).origin === source,
        'EGO_SCOPE_REVOKED',
        'The authorized browser context is no longer available.',
      );
    } catch (error) {
      revoked = true;
      network.clear();
      throw error;
    }
  };
  const network = new NetworkEvidence(page, check, options.interfaces ?? []);
  return Object.freeze({
    runId,
    check,
    viewport: () => captureViewport(page, source, check),
    conversations: async (context: {
      runItemId: string;
      actionOrdinal: number;
    }) => {
      await check();
      invariant(
        readConversations,
        'CONVERSATION_SOURCE_REQUIRED',
        'Bind the authorized transcript or visible message reader before capturing a conversation.',
      );
      const snapshots = await readConversations(context);
      await check();
      return snapshots;
    },
    start: () => network.start(),
    candidates: (limit: number) =>
      network.poll(z.number().int().min(1).max(128).parse(limit)),
    select: (key: string) => network.select(key),
    stop: () => network.stop(),
  });
}
