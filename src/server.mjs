#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';
import packageMetadata from '../package.json' with { type: 'json' };
import {
  bundleDiff,
  CheckInputError,
  csvJoinAudit,
  DEFAULT_ROW_LIMIT,
  MAX_INPUT_BYTES,
  MAX_ROW_LIMIT,
  storygraphCheck,
} from './checks.mjs';

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

const count = z.int().nonnegative();
const evidence = z.object({
  size: count,
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
});
const sourceText = z.string().max(MAX_INPUT_BYTES);

function checkResult(check, input) {
  try {
    const result = check(input);
    return {
      structuredContent: result,
      content: [{ type: 'text', text: JSON.stringify(result) }],
    };
  } catch (error) {
    const message = error instanceof CheckInputError
      ? error.message
      : 'The check could not be completed.';
    return {
      isError: true,
      content: [{ type: 'text', text: message }],
    };
  }
}

function createServer() {
  const server = new McpServer({
    name: 'hanziva-checks-mcp',
    title: 'HANZIVA Checks',
    version: packageMetadata.version,
  });

  server.registerTool(
    'storygraph_check',
    {
      title: 'Check a branching story',
      description: 'Validate supplied StoryGraph JSON or static Twee text. Returns structural diagnostics such as broken choices and branches with no reachable ending.',
      annotations: readOnly,
      inputSchema: z.strictObject({
        source: sourceText.describe('Story document text, up to 256 KiB of UTF-8.'),
        format: z.enum(['json', 'twee']).default('json').describe('Source format.'),
      }),
      outputSchema: z.object({
        valid: z.boolean(),
        diagnostics: z.array(z.object({
          code: z.string(),
          message: z.string(),
          scene: z.string().nullable(),
          choice: count.nullable(),
          target: z.string().nullable(),
        })),
        totalDiagnostics: count,
        truncated: z.boolean(),
      }),
    },
    (input) => checkResult(storygraphCheck, input),
  );

  server.registerTool(
    'bundlediff_compare',
    {
      title: 'Compare delivery manifests',
      description: 'Compare two supplied FileLedger v1 JSON manifests using recorded sizes and SHA-256 hashes. Returns summary counts, with optional path-level evidence.',
      annotations: readOnly,
      inputSchema: z.strictObject({
        before: sourceText.describe('Earlier FileLedger manifest text, up to 256 KiB of UTF-8.'),
        after: sourceText.describe('Later FileLedger manifest text, up to 256 KiB of UTF-8.'),
        includePaths: z.boolean().default(false).describe('Include paths, sizes and hashes in evidence rows.'),
        limit: z.int().min(1).max(MAX_ROW_LIMIT).default(DEFAULT_ROW_LIMIT).describe('Maximum number of evidence rows.'),
      }),
      outputSchema: z.object({
        counts: z.object({ added: count, removed: count, modified: count, unchanged: count }),
        rows: z.array(z.object({
          path: z.string(),
          status: z.enum(['added', 'removed', 'modified', 'unchanged']),
          before: evidence.nullable(),
          after: evidence.nullable(),
        })).optional(),
        totalRows: count.optional(),
        truncated: z.boolean().optional(),
      }),
    },
    (input) => checkResult(bundleDiff, input),
  );

  server.registerTool(
    'csv_join_audit',
    {
      title: 'Audit CSV join keys',
      description: 'Estimate inner, left, right, and full outer join row counts for two supplied CSV texts. Report duplicate, blank, and unmatched keys. Compare values as exact text and treat blank or whitespace-only keys as unmatched. Group details expose key values only when requested.',
      annotations: readOnly,
      inputSchema: z.strictObject({
        left: sourceText.describe('Left CSV text with headers, up to 256 KiB of UTF-8.'),
        right: sourceText.describe('Right CSV text with headers, up to 256 KiB of UTF-8.'),
        keyPairs: z.array(z.strictObject({
          left: z.string().min(1).max(4096).describe('Exact left column header.'),
          right: z.string().min(1).max(4096).describe('Exact right column header.'),
        })).min(1).max(3).describe('Column pairs used together as the join key.'),
        includeKeys: z.boolean().default(false).describe('Include key values and counts in group details.'),
        limit: z.int().min(1).max(MAX_ROW_LIMIT).default(DEFAULT_ROW_LIMIT).describe('Maximum number of key groups when includeKeys is true.'),
      }),
      outputSchema: z.object({
        format: z.literal('hanziva-csv-join-audit/v1'),
        rows: z.object({ left: count, right: count, leftBlank: count, rightBlank: count, leftUnmatched: count, rightUnmatched: count }),
        keys: z.object({ matched: count, leftOnly: count, rightOnly: count, duplicateLeft: count, duplicateRight: count, manyToMany: count }),
        projected: z.object({ inner: count, left: count, right: count, full: count }),
        groups: z.array(z.object({
          values: z.array(z.string()).min(1).max(3),
          leftRows: count,
          rightRows: count,
          matchedRows: count,
        })).max(MAX_ROW_LIMIT).optional(),
        totalGroups: count.optional(),
        truncated: z.boolean().optional(),
        shortenedKeys: z.boolean().optional(),
      }),
    },
    (input) => checkResult(csvJoinAudit, input),
  );

  return server;
}

serveStdio(createServer);
