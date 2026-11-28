import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { z } from 'zod';

const [platform] = process.argv.slice(2);
assert(
  platform && isAbsolute(platform),
  'Pass the absolute AITestHub build root.',
);
const hash = (value) => createHash('sha256').update(value).digest('hex');
const fromPlatform = (name) =>
  import(
    pathToFileURL(
      resolve(platform, 'dist/packages/contracts/src', name + '.js'),
    ).href
  );
const sdk = await readFile(
  resolve(platform, 'tooling/local-client/dist/contracts/current.json'),
);
const catalog = JSON.parse(sdk);
assert.equal(catalog.schemaVersion, 'ath.local-sdk-contract.v1');
const [domain, delivery] = await Promise.all([
  fromPlatform('domain'),
  fromPlatform('ui-delivery'),
]);
const options = {
  target: 'draft-2020-12',
  io: 'input',
  unrepresentable: 'throw',
};
const components = {
  'domain.executionScopeSchema': domain.executionScopeSchema.safeExtend({
    kind: z.literal('UI'),
    items: z
      .array(
        domain.scopeItemSchema.extend({
          content: domain.uiCaseContentSchema,
          scenario: domain.scenarioContentSchema.nullable(),
        }),
      )
      .max(10000),
  }),
  'domain.resultItemSchema': domain.resultItemSchema,
  'domain.evidenceManifestItemSchema': domain.evidenceManifestItemSchema,
  'ui-archives.archiveLocalResultSchema': domain.resultItemSchema
    .omit({ runItemId: true, localResultId: true })
    .extend({ localItemId: domain.localIdSchema }),
};
for (const name of [
  'uiResultBatchSchema',
  'uiBatchReceiptSchema',
  'uiBatchPreparationSchema',
  'uiExecutionFactReceiptSchema',
  'uiDeliverySealReceiptSchema',
  'uiDeliveryStatusSchema',
])
  components['ui-delivery.' + name] = delivery[name];
function branches(schema) {
  const union = schema.anyOf ?? schema.oneOf;
  return union ? union.flatMap(branches) : [schema];
}
const operations = {
  ath_results: [
    'prepare-ui-batch',
    'receive-ui-batch',
    'receive-ui-batch-file',
    'ui-batch-receipt',
    'ui-delivery-status',
    'seal-ui-delivery',
  ],
  ath_ui_executions: ['progress', 'declare-end', 'declare-resume'],
  ath_operation_status: ['get'],
};
const tools = Object.fromEntries(
  Object.entries(operations).map(([name, ops]) => {
    const input = catalog.tools.find((item) => item.name === name)?.inputSchema;
    assert(
      input && !input.$defs,
      'Official tool leaves must be inline: ' + name,
    );
    const leaves = branches(input);
    const matches = (leaf, op) =>
      leaf.properties?.op?.const === op ||
      leaf.properties?.op?.enum?.includes(op);
    for (const op of ops)
      assert(
        leaves.some((leaf) => matches(leaf, op)),
        'Missing ' + name + '/' + op,
      );
    return [
      name,
      { anyOf: leaves.filter((leaf) => ops.some((op) => matches(leaf, op))) },
    ];
  }),
);
const schemas = Object.fromEntries(
  Object.entries(components).map(([name, value]) => {
    assert(value?.safeParse, 'Missing platform component ' + name);
    return [name, z.toJSONSchema(value, options)];
  }),
);
const path = 'workbench-v1.json';
const bytes = JSON.stringify({ schemas, tools }, null, 2) + '\n';
const sha256 = hash(bytes);
const sourceFiles = ['domain', 'base', 'ui-delivery', 'ui-archives'];
const sourceHashes = Object.fromEntries(
  await Promise.all(
    sourceFiles.map(async (name) => {
      const pathname = 'packages/contracts/src/' + name + '.ts';
      return [pathname, hash(await readFile(resolve(platform, pathname)))];
    }),
  ),
);
const provenance = {
  artifactId: 'sha256:' + sha256,
  protocolVersion: catalog.protocolVersion,
  sourceHashes,
  catalogSha256: hash(sdk),
  operations,
  derivative: { path, sha256 },
  structuralOnly: true,
  serverBusinessAuthority: true,
};
const contracts = new URL('../contracts/', import.meta.url);
const manifestPath = new URL(
  '../skills/ath-web-execute/manifest.json',
  import.meta.url,
);
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
manifest.contractArtifactId = provenance.artifactId;
await Promise.all([
  writeFile(new URL(path, contracts), bytes),
  writeFile(
    new URL('v2-provenance.json', contracts),
    JSON.stringify(provenance, null, 2) + '\n',
  ),
  writeFile(manifestPath, JSON.stringify(manifest, null, 2) + '\n'),
]);
console.log(
  JSON.stringify({
    artifactId: provenance.artifactId,
    components: Object.keys(schemas).length,
    bytes: Buffer.byteLength(bytes),
  }),
);
