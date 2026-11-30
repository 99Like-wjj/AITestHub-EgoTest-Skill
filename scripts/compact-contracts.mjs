import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

// Only schema-valued keywords may contain a reference. Never rewrite examples,
// defaults, property names, or other annotation data that happens to look like a schema.
function children(schema, visit) {
  if (typeof schema === 'boolean') return schema;
  const copy = { ...schema };
  for (const key of ['properties', 'patternProperties', 'dependentSchemas']) {
    if (copy[key])
      copy[key] = Object.fromEntries(
        Object.entries(copy[key]).map(([name, value]) => [
          name,
          visit(value, name),
        ]),
      );
  }
  for (const key of [
    'items',
    'additionalProperties',
    'propertyNames',
    'not',
    'if',
    'then',
    'else',
    'contains',
  ]) {
    if (typeof copy[key] === 'object') copy[key] = visit(copy[key], key);
  }
  for (const key of ['anyOf', 'oneOf', 'allOf', 'prefixItems']) {
    if (Array.isArray(copy[key]))
      copy[key] = copy[key].map((value) => visit(value, key));
  }
  return copy;
}

export function compactContracts(components, operations) {
  const counts = new Map(),
    names = new Map(),
    definitions = {};
  function normalize(schema, hint) {
    if (typeof schema === 'boolean') return schema;
    assert(
      !schema.$ref && !schema.$defs && !schema.$id,
      'Expected resolved, inline source schemas.',
    );
    const { $schema: dialect, ...rest } = schema;
    assert(
      !dialect || dialect === 'https://json-schema.org/draft/2020-12/schema',
    );
    const node = children(rest, normalize);
    const key = JSON.stringify(node);
    if (key.length >= 96) {
      counts.set(key, (counts.get(key) ?? 0) + 1);
      if (!names.has(key))
        names.set(
          key,
          (hint.replace(/[^a-zA-Z0-9_-]/g, '_') || 'schema') +
            '_' +
            createHash('sha256').update(key).digest('hex').slice(0, 12),
        );
    }
    return node;
  }
  function mapRoots(schemas, tools, visit) {
    const map = (obj, fn) =>
      Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, fn(v, k)]));
    return {
      schemas: map(schemas, visit),
      tools: map(tools, (ops) => map(ops, visit)),
    };
  }
  const original = mapRoots(components, operations, normalize);
  function compact(node) {
    const key = JSON.stringify(node),
      name = names.get(key);
    if ((counts.get(key) ?? 0) < 2) return children(node, compact);
    if (!Object.hasOwn(definitions, name))
      definitions[name] = children(node, compact);
    return { $ref: '#/$defs/' + name };
  }
  const roots = mapRoots(original.schemas, original.tools, compact);
  const uses = new Map();
  function count(node) {
    if (node.$ref) {
      const name = node.$ref.slice(8);
      uses.set(name, (uses.get(name) ?? 0) + 1);
    } else children(node, count);
    return node;
  }
  mapRoots(roots.schemas, roots.tools, count);
  Object.values(definitions).forEach(count);
  const inline = (node) =>
    node.$ref && uses.get(node.$ref.slice(8)) === 1
      ? inline(definitions[node.$ref.slice(8)])
      : children(node, inline);
  const packed = mapRoots(roots.schemas, roots.tools, inline);
  packed.$defs = Object.fromEntries(
    Object.entries(definitions)
      .filter(([name]) => uses.get(name) > 1)
      .map(([name, node]) => [name, inline(node)]),
  );
  const used = new Set();
  function expand(node) {
    if (node.$ref) {
      const name = node.$ref.slice(8);
      assert(Object.hasOwn(packed.$defs, name));
      used.add(name);
      return expand(packed.$defs[name]);
    }
    return children(node, expand);
  }
  assert.deepEqual(
    mapRoots(packed.schemas, packed.tools, expand),
    original,
    'Packed schemas must preserve every original structural constraint.',
  );
  assert.equal(
    used.size,
    Object.keys(packed.$defs).length,
    'Unused definitions in the offline artifact.',
  );
  return packed;
}
