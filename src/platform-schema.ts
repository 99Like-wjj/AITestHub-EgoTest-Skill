import { z } from 'zod';
import artifact from '../contracts/workbench-v2.json' with { type: 'json' };
import { invariant } from './errors.js';

const schemas: Record<string, unknown> = artifact.schemas;
const operations: Record<string, Record<string, unknown>> = artifact.tools;
const cache = new Map<string, z.ZodType>();

function compiled(key: string, raw: unknown) {
  const previous = cache.get(key);
  if (previous) return previous;
  invariant(
    raw !== null && typeof raw === 'object' && !Array.isArray(raw),
    'CONTRACT_NOT_AVAILABLE',
    'The selected operation or component is not included in this package.',
  );
  const schema = z.fromJSONSchema({
    ...raw,
    $defs: artifact.$defs,
  } as Parameters<typeof z.fromJSONSchema>[0]);
  cache.set(key, schema);
  return schema;
}
export function platformSchema(name: string) {
  return compiled(
    'schema/' + name,
    Object.hasOwn(schemas, name) ? schemas[name] : undefined,
  );
}
export function validateToolInput(name: string, input: unknown): void {
  if (name === 'ath_business_numbers') {
    compiled(
      'tool/ath_business_numbers/$query',
      operations[name]?.$query,
    ).parse(input);
    return;
  }
  invariant(
    input !== null &&
      typeof input === 'object' &&
      'op' in input &&
      typeof input.op === 'string',
    'INVALID_TOOL_INPUT',
    'An explicit tool operation is required.',
  );
  const group = Object.hasOwn(operations, name) ? operations[name] : undefined;
  invariant(
    group && Object.hasOwn(group, input.op),
    'INVALID_TOOL_OP',
    'Tool operation is outside the installed contract.',
  );
  compiled('tool/' + name + '/' + input.op, group[input.op]).parse(input);
}
