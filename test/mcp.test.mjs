import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const installedCommand = process.env.HANZIVA_CHECKS_MCP_SERVER;
const sourcePath = fileURLToPath(new URL('../src/server.mjs', import.meta.url));
const validStory = JSON.stringify({
  version: 1,
  title: 'Train Home',
  start: 'home',
  scenes: [{ id: 'home', text: 'The train reaches home.', ending: true }],
});
const brokenTwee = `:: StoryTitle
The Last Train

:: StoryData
{"ifid":"C5AB0CA0-9339-4600-9B28-58C16F7C6B1A","format":"Harlowe","start":"Platform"}

:: Platform
[[Look in the waiting room->Waiting room]]
[[Board the train->Home]]

:: Waiting room
[[Wait again->Waiting room]]

:: Home
The train reaches home.
`;

function manifest(files) {
  return JSON.stringify({ format: 'hanziva-fileledger/v1', files });
}

async function connectToServer(t) {
  const transport = new StdioClientTransport(installedCommand
    ? { command: installedCommand }
    : { command: process.execPath, args: [sourcePath] });
  const client = new Client({ name: 'hanziva-checks-integration', version: '0.1.0' });
  t.after(() => client.close());
  await client.connect(transport);
  return client;
}

test('lists MCP tools and checks story and delivery evidence over stdio', { timeout: 15_000 }, async (t) => {
  const client = await connectToServer(t);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), ['bundlediff_compare', 'csv_join_audit', 'storygraph_check']);
  for (const tool of tools) {
    assert.equal(tool.annotations?.readOnlyHint, true, tool.name);
  }
  const csvTool = tools.find(({ name }) => name === 'csv_join_audit');
  assert.equal(csvTool.annotations?.destructiveHint, false);
  assert.equal(csvTool.annotations?.idempotentHint, true);
  assert.equal(csvTool.annotations?.openWorldHint, false);

  const valid = await client.callTool({ name: 'storygraph_check', arguments: { source: validStory } });
  assert.equal(Boolean(valid.isError), false);
  assert.equal(valid.structuredContent.valid, true);
  assert.deepEqual(valid.structuredContent.diagnostics, []);

  const broken = await client.callTool({
    name: 'storygraph_check', arguments: { format: 'twee', source: brokenTwee },
  });
  assert.equal(Boolean(broken.isError), false);
  assert.equal(broken.structuredContent.valid, false);
  const issue = broken.structuredContent.diagnostics.find(({ code }) => code === 'no-ending');
  assert.equal(issue?.scene, 'Waiting room');
  assert.match(issue.message, /Waiting room/);

  const changedPath = 'a-revised.txt';
  const previousHash = 'a'.repeat(64);
  const revisedHash = 'b'.repeat(64);
  const before = manifest([
    { path: changedPath, size: 8, sha256: previousHash },
    { path: 'legacy/notes.txt', size: 16, sha256: 'c'.repeat(64) },
    { path: 'shared/unchanged.txt', size: 4, sha256: 'd'.repeat(64) },
  ]);
  const after = manifest([
    { path: changedPath, size: 8, sha256: revisedHash },
    { path: 'shared/unchanged.txt', size: 4, sha256: 'd'.repeat(64) },
    { path: 'new/notes.txt', size: 10, sha256: 'e'.repeat(64) },
  ]);
  const rejectedPath = '../fixture-private.txt';
  const rejected = await client.callTool({
    name: 'bundlediff_compare',
    arguments: { before: manifest([{ path: rejectedPath, size: 4, sha256: previousHash }]), after },
  });
  assert.equal(rejected.isError, true);
  assert.equal(JSON.stringify(rejected).includes(rejectedPath), false);

  const summary = await client.callTool({ name: 'bundlediff_compare', arguments: { before, after } });
  assert.equal(Boolean(summary.isError), false);
  assert.deepEqual(summary.structuredContent, { counts: { added: 1, removed: 1, modified: 1, unchanged: 1 } });
  const wireSummary = JSON.stringify(summary);
  for (const value of [changedPath, previousHash, revisedHash, 'legacy/notes.txt', 'shared/unchanged.txt', 'new/notes.txt']) {
    assert.equal(wireSummary.includes(value), false, `Unexpected disclosure in count-only result: ${value}`);
  }

  const evidence = await client.callTool({
    name: 'bundlediff_compare', arguments: { before, after, includePaths: true, limit: 1 },
  });
  assert.equal(Boolean(evidence.isError), false);
  assert.deepEqual(evidence.structuredContent, {
    counts: summary.structuredContent.counts,
    rows: [{
      path: changedPath,
      status: 'modified',
      before: { size: 8, sha256: previousHash },
      after: { size: 8, sha256: revisedHash },
    }],
    totalRows: 4,
    truncated: true,
  });
  assert.equal(evidence.content[0]?.type, 'text');
  assert.deepEqual(JSON.parse(evidence.content[0].text), evidence.structuredContent);
});


test('audits composite CSV joins with counts by default and bounded key details on request', { timeout: 15_000 }, async (t) => {
  const client = await connectToServer(t);
  const input = {
    left: `source_region,source_order,source_memo
west_fixture,001,left_only_marker
east_fixture,001,private_memo
east_fixture,001,private_memo
west_fixture,fixed_ticket,private_memo
east_fixture,,left_blank_marker
`,
    right: `target_region,target_order,target_memo
east_fixture,001,private_payment
east_fixture,001,private_payment
east_fixture,001,private_payment
west_fixture,fixed_ticket,private_payment
east_fixture,1,right_only_marker
east_fixture,"   ",right_blank_marker
`,
    keyPairs: [
      { left: 'source_region', right: 'target_region' },
      { left: 'source_order', right: 'target_order' },
    ],
  };
  const audit = (overrides = {}) => client.callTool({ name: 'csv_join_audit', arguments: { ...input, ...overrides } });
  const expected = {
    format: 'hanziva-csv-join-audit/v1',
    rows: { left: 5, right: 6, leftBlank: 1, rightBlank: 1, leftUnmatched: 2, rightUnmatched: 2 },
    keys: { matched: 2, leftOnly: 1, rightOnly: 1, duplicateLeft: 1, duplicateRight: 1, manyToMany: 1 },
    projected: { inner: 7, left: 9, right: 9, full: 11 },
  };

  const summary = await audit();
  assert.equal(Boolean(summary.isError), false);
  assert.deepEqual(summary.structuredContent, expected);
  assert.equal(summary.content[0]?.type, 'text');
  assert.deepEqual(JSON.parse(summary.content[0].text), expected);
  const summaryWire = JSON.stringify(summary);
  for (const value of ['source_region', 'target_order', 'target_memo', 'east_fixture', 'west_fixture',
    '001', 'fixed_ticket', 'private_memo', 'private_payment', 'right_only_marker']) {
    assert.equal(summaryWire.includes(value), false, `Unexpected disclosure in CSV summary: ${value}`);
  }

  const detail = await audit({ includeKeys: true, limit: 3 });
  assert.equal(Boolean(detail.isError), false);
  assert.deepEqual(detail.structuredContent, {
    ...expected,
    groups: [
      { values: ['east_fixture', '001'], leftRows: 2, rightRows: 3, matchedRows: 6 },
      { values: ['west_fixture', 'fixed_ticket'], leftRows: 1, rightRows: 1, matchedRows: 1 },
      { values: ['west_fixture', '001'], leftRows: 1, rightRows: 0, matchedRows: 0 },
    ],
    totalGroups: 4,
    truncated: true,
    shortenedKeys: false,
  });
  assert.equal(detail.content[0]?.type, 'text');
  assert.deepEqual(JSON.parse(detail.content[0].text), detail.structuredContent);
  assert.equal(JSON.stringify(detail).includes('private_memo'), false);

  const longKey = `${'🚀'.repeat(160)}private_key_suffix`;
  const abbreviated = await audit({
    left: `source_order\n${longKey}\n`,
    right: `target_order\n${longKey}\n`,
    keyPairs: [{ left: 'source_order', right: 'target_order' }],
    includeKeys: true,
  });
  assert.equal(Boolean(abbreviated.isError), false);
  assert.deepEqual(abbreviated.structuredContent.groups, [
    { values: [`${'🚀'.repeat(159)}…`], leftRows: 1, rightRows: 1, matchedRows: 1 },
  ]);
  assert.equal(abbreviated.structuredContent.shortenedKeys, true);
  assert.equal(abbreviated.structuredContent.truncated, false);
  assert.equal(JSON.stringify(abbreviated).includes('private_key_suffix'), false);
});

test('rejects invalid CSV or oversized UTF-8 input without disclosing supplied data', { timeout: 15_000 }, async (t) => {
  const client = await connectToServer(t);
  const audit = (left, keyPairs = [{ left: 'source_order', right: 'target_order' }]) => client.callTool({
    name: 'csv_join_audit',
    arguments: { left, right: 'target_order\n001\n', keyPairs },
  });

  const malformed = await audit('source_order\n"private_unterminated_value');
  assert.equal(malformed.isError, true);
  const invalidPairs = await audit('source_order\nprivate_left_value\n', [
    { left: 'private_missing_header', right: 'target_order' },
  ]);
  assert.equal(invalidPairs.isError, true);
  for (const [result, value] of [
    [malformed, 'private_unterminated_value'],
    [invalidPairs, 'private_left_value'],
    [invalidPairs, 'private_missing_header'],
  ]) {
    assert.equal(JSON.stringify(result).includes(value), false);
  }

  const oversized = `source_order\nprivate_oversized_value_${'界'.repeat(90_000)}\n`;
  const bound = 256 * 1024;
  assert.ok(oversized.length < bound);
  assert.ok(Buffer.byteLength(oversized, 'utf8') > bound);
  const tooLarge = await audit(oversized);
  assert.equal(tooLarge.isError, true);
  assert.match(tooLarge.content[0]?.text ?? '', /256 KiB/);
  assert.equal(JSON.stringify(tooLarge).includes('private_oversized_value'), false);
});
