#!/usr/bin/env node
import { McpServer } from '@modelcontextprotocol/server';
import { serveStdio } from '@modelcontextprotocol/server/stdio';
import * as z from 'zod/v4';
import packageMetadata from '../package.json' with { type: 'json' };
import {
  bundleDiff,
  CheckInputError,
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

  return server;
}

serveStdio(createServer);
