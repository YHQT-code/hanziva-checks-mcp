import { Buffer } from 'node:buffer';
import { compareManifests, parseManifest } from 'hanziva-bundlediff/src/compare.mjs';
import { inspectStory } from 'hanziva-storygraph-check/workbench/checker.mjs';
import { parseTwee, tweePassageName } from 'hanziva-storygraph-check/workbench/twee.mjs';

export const MAX_INPUT_BYTES = 256 * 1024;
export const DEFAULT_ROW_LIMIT = 25;
export const MAX_ROW_LIMIT = 100;

const MAX_DIAGNOSTICS = 100;
const MAX_DIAGNOSTIC_LENGTH = 1024;
const MAX_PATH_BYTES = 4096;
const MAX_PATH_COMPONENTS = 64;

export class CheckInputError extends Error {}

function checkText(text, label) {
  if (typeof text !== 'string' || !text.isWellFormed()) {
    throw new CheckInputError(`${label} must be well-formed Unicode text.`);
  }
  if (Buffer.byteLength(text, 'utf8') > MAX_INPUT_BYTES) {
    throw new CheckInputError(`${label} must be at most 256 KiB of UTF-8 text.`);
  }
}

function inspectTwee(source) {
  let story;
  try {
    story = parseTwee(source);
  } catch (error) {
    return {
      valid: false,
      diagnostics: [{ code: 'format', message: error.message, scene: null, choice: null, target: null }],
    };
  }
  return inspectStory(JSON.stringify(story));
}

export function storygraphCheck({ source, format = 'json' }) {
  checkText(source, 'source');
  if (format !== 'json' && format !== 'twee') {
    throw new CheckInputError('format must be json or twee.');
  }

  const { valid, diagnostics } = format === 'twee' ? inspectTwee(source) : inspectStory(source);
  let truncated = diagnostics.length > MAX_DIAGNOSTICS;
  function abbreviate(text) {
    if (text === null || text.length <= MAX_DIAGNOSTIC_LENGTH) return text;
    truncated = true;
    return `${text.slice(0, MAX_DIAGNOSTIC_LENGTH - 1).toWellFormed()}…`;
  }

  const report = diagnostics.slice(0, MAX_DIAGNOSTICS).map((issue) => {
    const usePassageNames = format === 'twee' && issue.code !== 'format';
    const message = usePassageNames
      ? issue.message.replace(/'([^']+)'/g, (_, id) => JSON.stringify(tweePassageName(id)))
      : issue.message;
    return {
      ...issue,
      message: abbreviate(message),
      scene: abbreviate(usePassageNames ? tweePassageName(issue.scene) : issue.scene),
      target: abbreviate(usePassageNames ? tweePassageName(issue.target) : issue.target),
    };
  });

  return { valid, diagnostics: report, totalDiagnostics: diagnostics.length, truncated };
}

function readManifest(source, label) {
  checkText(source, label);
  const invalid = () => new CheckInputError(`${label} must be a valid FileLedger manifest.`);
  let value;
  try {
    value = JSON.parse(source.replace(/^\uFEFF/, ''));
  } catch {
    throw invalid();
  }

  // BundleDiff indexes every directory prefix. Bound path size and depth first.
  if (Array.isArray(value?.files)) {
    for (const entry of value.files) {
      const path = entry?.path;
      if (typeof path === 'string'
          && (Buffer.byteLength(path, 'utf8') > MAX_PATH_BYTES || path.split('/').length > MAX_PATH_COMPONENTS)) {
        throw new CheckInputError(`${label} paths may contain at most 4,096 UTF-8 bytes and 64 components.`);
      }
    }
  }

  try {
    return parseManifest(source);
  } catch {
    throw invalid();
  }
}

function evidence(file) {
  if (file === null) return null;
  return { size: file.size, sha256: file.sha256 };
}

export function bundleDiff({ before, after, includePaths = false, limit = DEFAULT_ROW_LIMIT }) {
  if (typeof includePaths !== 'boolean') {
    throw new CheckInputError('includePaths must be true or false.');
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ROW_LIMIT) {
    throw new CheckInputError(`limit must be an integer from 1 to ${MAX_ROW_LIMIT}.`);
  }

  const { counts, rows } = compareManifests(readManifest(before, 'before'), readManifest(after, 'after'));
  if (!includePaths) return { counts };

  return {
    counts,
    rows: rows.slice(0, limit).map((row) => ({
      path: row.path,
      status: row.status,
      before: evidence(row.before),
      after: evidence(row.after),
    })),
    totalRows: rows.length,
    truncated: rows.length > limit,
  };
}
