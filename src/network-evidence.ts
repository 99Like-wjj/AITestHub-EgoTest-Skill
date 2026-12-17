import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { assertNoSecrets, parseJson } from './canonical.js';
import { invariant } from './errors.js';
import type { EgoPage, ObservedRoute } from './ports.js';

const sensitive =
  /token|password|passwd|cookie|api.?key|authorization|secret|credential|private.?key|session|signature|bearer|reasoning|thought|phone|mobile|email|identity|address|__proto__|prototype|constructor/i;
const names = z
  .array(
    z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,60}(?:\.[a-zA-Z0-9_-]{1,60}){0,5}$/)
      .refine((x) => !sensitive.test(x)),
  )
  .max(40);
export const origin = z
  .url()
  .refine((x) => new URL(x).origin === x && /^https?:\/\//.test(x));
const route = z.strictObject({
  origin,
  path: z
    .string()
    .regex(/^\/[^?#\s]*$/)
    .max(300),
  method: z.enum(['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'WS']),
  requestFields: names,
  responseFields: names,
});
type RecordData = Record<string, unknown>;
function object(x: unknown): RecordData {
  return x !== null && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x))
    : {};
}
function str(x: unknown) {
  return typeof x === 'string' ? x : '';
}
function selected(text: string, paths: string[]) {
  if (!paths.length) return { state: 'omitted' };
  if (!text) return { state: 'empty' };
  if (Buffer.byteLength(text, 'utf8') > 512 * 1024)
    return { state: 'tooLarge' };
  let body: unknown;
  try {
    body = parseJson(text);
  } catch {
    return { state: 'notCompleteJson' };
  }
  const fields: RecordData = {};
  const omitted: string[] = [];
  for (const name of paths) {
    let value: unknown = body;
    for (const part of name.split('.')) {
      if (
        value === null ||
        typeof value !== 'object' ||
        !Object.hasOwn(value, part)
      ) {
        value = undefined;
        break;
      }
      value = Reflect.get(value, part);
    }
    if (value === undefined) continue;
    if (
      !(
        ['string', 'boolean', 'number'].includes(typeof value) ||
        value === null ||
        (Array.isArray(value) && !value.length)
      ) ||
      (typeof value === 'string' &&
        (value.length > 1024 ||
          sensitive.test(value) ||
          /[\r\n]|https?:\/\/|\b\d{11}\b|@/.test(value)))
    ) {
      omitted.push(name);
      continue;
    }
    try {
      assertNoSecrets(value);
      fields[name] = value;
    } catch {
      omitted.push(name);
    }
  }
  return { state: 'selectedFields', fields, omitted };
}
type Candidate = {
  key: string;
  route: ObservedRoute;
  request: RecordData;
  response: RecordData;
  start?: number;
  streams: RecordData[];
  truncated?: boolean;
  closed?: boolean;
  redirectFrom?: string;
};
function observedTime(stamp: unknown) {
  return typeof stamp === 'number' && stamp > 0 && stamp < 8640000000000
    ? new Date(stamp * 1000).toISOString()
    : null;
}
function finish(item: Candidate, status: string, stamp: unknown) {
  item.closed = true;
  item.response.state = status;
  if (
    item.start !== undefined &&
    typeof stamp === 'number' &&
    stamp >= item.start
  )
    item.response.durationMs = Math.round((stamp - item.start) * 1000);
}
export class NetworkEvidence {
  private readonly routes;
  private readonly entries = new Map<string, Candidate>();
  private readonly pending = new Map<string, Candidate>();
  private active = false;
  private limited = false;
  private streamBytes = 0;
  constructor(
    readonly page: EgoPage,
    readonly check: () => Promise<void>,
    rules: ObservedRoute[],
  ) {
    this.routes = z.array(route).max(80).parse(rules);
    assertNoSecrets(this.routes);
  }
  async start() {
    invariant(
      !this.active && this.routes.length,
      'NETWORK_POLICY_REQUIRED',
      'Start once with explicit host-approved routes.',
    );
    await this.check();
    await this.page.events();
    await this.page.cdp('Network.enable', {
      maxPostDataSize: 524288,
      maxResourceBufferSize: 524288,
      maxTotalBufferSize: 8388608,
    });
    this.active = true;
  }
  clear() {
    this.active = false;
    this.entries.clear();
    this.pending.clear();
    this.limited = false;
    this.streamBytes = 0;
  }
  async stop() {
    if (!this.active) return;
    try {
      await this.check();
      await this.page.cdp('Network.disable');
      await this.page.events();
    } finally {
      this.clear();
    }
  }
  private open(params: RecordData, id: string, websocket: boolean) {
    const previous = this.pending.get(id);
    this.pending.delete(id);
    if (previous) {
      previous.response.status = object(params.redirectResponse).status ?? null;
      finish(
        previous,
        params.redirectResponse ? 'redirected' : 'incomplete',
        params.timestamp,
      );
    }
    if (this.entries.size >= 128) {
      this.limited = true;
      return;
    }
    const req = websocket ? params : object(params.request);
    const href = str(req.url);
    if (!/^https?:\/\/|^wss?:\/\//.test(href)) return;
    const url = new URL(href);
    const method = websocket ? 'WS' : req.method;
    const policy = this.routes.find(
      (r) =>
        url.origin.replace(/^ws/, 'http') === r.origin &&
        url.pathname === r.path &&
        r.method === method,
    );
    if (
      !policy ||
      (!websocket &&
        !['XHR', 'Fetch', 'EventSource'].includes(str(params.type)))
    )
      return;
    const query = Object.fromEntries(
      policy.requestFields.flatMap((k) => {
        const values = url.searchParams.getAll(k);
        return values.length === 1 ? [[k, values[0]]] : [];
      }),
    );
    const item: Candidate = {
      key: randomUUID(),
      route: policy,
      request: {
        method,
        path: policy.path,
        at: observedTime(params.wallTime),
        query: selected(JSON.stringify(query), policy.requestFields),
        body:
          req.hasPostData && !req.postData
            ? { state: 'unavailable' }
            : selected(str(req.postData), policy.requestFields),
      },
      response: { state: 'awaitingResponse' },
      streams: [],
      ...(typeof params.timestamp === 'number'
        ? { start: params.timestamp }
        : {}),
      ...(previous && params.redirectResponse
        ? { redirectFrom: previous.key }
        : {}),
    };
    this.entries.set(item.key, item);
    this.pending.set(id, item);
  }
  private async event(raw: unknown) {
    const event = object(raw),
      p = object(event.params),
      method = str(event.method),
      requestId = str(p.requestId);
    if (!requestId) return;
    const id = JSON.stringify([event.sessionId, requestId]);
    if (
      method === 'Network.requestWillBeSent' ||
      method === 'Network.webSocketCreated'
    ) {
      this.open(p, id, method === 'Network.webSocketCreated');
      return;
    }
    const current = this.pending.get(id);
    if (!current || current.closed) return;
    switch (method) {
      case 'Network.webSocketHandshakeResponseReceived':
      case 'Network.responseReceived': {
        const res = object(p.response);
        current.response.status =
          typeof res.status === 'number' ? res.status : null;
        current.response.state = 'responseStarted';
        break;
      }
      case 'Network.webSocketWillSendHandshakeRequest':
        current.request.at = observedTime(p.wallTime);
        if (typeof p.timestamp === 'number') current.start = p.timestamp;
        break;
      case 'Network.loadingFinished': {
        finish(current, 'finished', p.timestamp);
        if (!current.route.responseFields.length || current.streams.length)
          current.response.body = { state: 'omitted' };
        else {
          try {
            const result = object(
              await this.page.cdp('Network.getResponseBody', { requestId }),
            );
            current.response.body = result.base64Encoded
              ? { state: 'binaryOmitted' }
              : selected(str(result.body), current.route.responseFields);
          } catch {
            current.response.body = { state: 'unavailable' };
          }
        }
        break;
      }
      case 'Network.loadingFailed':
      case 'Network.webSocketFrameError':
      case 'Network.webSocketClosed': {
        finish(
          current,
          method === 'Network.webSocketClosed'
            ? 'closed'
            : p.canceled
              ? 'cancelled'
              : 'interrupted',
          p.timestamp,
        );
        if (/^net::ERR_[A-Z0-9_]{1,64}$/.test(str(p.errorText)))
          current.response.error = p.errorText;
        break;
      }
      case 'Network.eventSourceMessageReceived':
      case 'Network.webSocketFrameSent':
      case 'Network.webSocketFrameReceived': {
        const sse = method === 'Network.eventSourceMessageReceived',
          sent = method === 'Network.webSocketFrameSent';
        const message = object(p.response);
        const body = sse
          ? str(p.data)
          : message.opcode === 1
            ? str(message.payloadData)
            : '';
        const frame = {
          direction: sent ? 'sent' : 'received',
          transport: sse ? 'SSE' : 'WebSocket',
          monotonicSeconds:
            typeof p.timestamp === 'number' ? p.timestamp : null,
          body: body
            ? selected(
                body,
                sent
                  ? current.route.requestFields
                  : current.route.responseFields,
              )
            : { state: 'omitted' },
        };
        this.streamBytes += Buffer.byteLength(JSON.stringify(frame));
        if (current.streams.length < 1000 && this.streamBytes <= 2097152)
          current.streams.push(frame);
        else current.truncated = true;
      }
    }
    if (current.closed) this.pending.delete(id);
  }
  async poll(limit: number) {
    invariant(
      this.active,
      'NETWORK_NOT_ACTIVE',
      'No active authorized network observation.',
    );
    try {
      await this.check();
      const events = z.array(z.unknown()).parse(await this.page.events());
      for (const event of events) await this.event(event);
      await this.check();
      return {
        limited: this.limited,
        total: this.entries.size,
        candidates: [...this.entries.values()].slice(-limit).map((x) => ({
          requestKey: x.key,
          method: x.route.method,
          path: x.route.path,
          status: x.response.status ?? null,
          state: x.response.state,
          frames: x.streams.length,
        })),
      };
    } catch (error) {
      this.clear();
      throw error;
    }
  }
  async select(key: string) {
    await this.poll(1);
    const hit = this.entries.get(key);
    invariant(
      hit,
      'NO_MATCHING_REQUEST',
      'Select the exact request key from this capture.',
    );
    const sanitized = {
      schemaVersion: 'ath.request-response.v1',
      requestKey: key,
      scope: 'filtered',
      request: hit.request,
      response: hit.response,
      ...(hit.redirectFrom ? { redirectFrom: hit.redirectFrom } : {}),
      streams: hit.streams,
      streamTruncated: !!hit.truncated,
      coverageLimited: this.limited,
      confirmedEnd: !!hit.closed,
    };
    assertNoSecrets(sanitized);
    return structuredClone(sanitized);
  }
}
