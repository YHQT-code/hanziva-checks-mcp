import assert from 'node:assert/strict';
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

test('checks both tools and the evidence boundary over MCP stdio', { timeout: 15_000 }, async (t) => {
  const transport = new StdioClientTransport(installedCommand
    ? { command: installedCommand }
    : { command: process.execPath, args: [sourcePath] });
  const client = new Client({ name: 'hanziva-checks-integration', version: '0.1.0' });
  t.after(() => client.close());
  await client.connect(transport);

  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(({ name }) => name).sort(), ['bundlediff_compare', 'storygraph_check']);
  for (const tool of tools) {
    assert.equal(tool.annotations?.readOnlyHint, true, tool.name);
  }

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
