import { Buffer } from 'node:buffer';
import { compareManifests, parseManifest } from 'hanziva-bundlediff/src/compare.mjs';
import { inspectStory } from 'hanziva-storygraph-check/workbench/checker.mjs';
import { parseTwee, tweePassageName } from 'hanziva-storygraph-check/workbench/twee.mjs';
import { auditCSVJoin } from './vendor/csv-join-audit.mjs';
import { parseCSV } from './vendor/csv-parse.mjs';

export const MAX_INPUT_BYTES = 256 * 1024;
export const DEFAULT_ROW_LIMIT = 25;
export const MAX_ROW_LIMIT = 100;

const MAX_DIAGNOSTICS = 100;
const MAX_DIAGNOSTIC_LENGTH = 1024;
const MAX_PATH_BYTES = 4096;
const MAX_PATH_COMPONENTS = 64;
const MAX_CSV_HEADER_LENGTH = 4096;
const MAX_DISPLAYED_KEY_LENGTH = 160;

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

function readCSV(text, label) {
  checkText(text, label);
  try {
    return parseCSV(text);
  } catch {
    throw new CheckInputError(`${label} must be valid CSV text with a header row.`);
  }
}

export function csvJoinAudit({ left, right, keyPairs, includeKeys = false, limit = DEFAULT_ROW_LIMIT }) {
  if (typeof includeKeys !== 'boolean') {
    throw new CheckInputError('includeKeys must be true or false.');
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_ROW_LIMIT) {
    throw new CheckInputError(`limit must be an integer from 1 to ${MAX_ROW_LIMIT}.`);
  }
  if (!Array.isArray(keyPairs) || keyPairs.length < 1 || keyPairs.length > 3) {
    throw new CheckInputError('Choose one to three join key pairs.');
  }
  for (const pair of keyPairs) {
    const names = [pair?.left, pair?.right];
    if (names.some((name) => typeof name !== 'string' || name.length > MAX_CSV_HEADER_LENGTH
        || !name.isWellFormed() || !name.trim())) {
      throw new CheckInputError('Each key pair needs a left and right CSV header of at most 4,096 characters.');
    }
  }

  const leftTable = readCSV(left, 'left');
  const rightTable = readCSV(right, 'right');
  let audit;
  try {
    audit = auditCSVJoin(leftTable, rightTable, keyPairs);
  } catch {
    throw new CheckInputError('Choose distinct key columns present in their respective CSV files.');
  }

  const { rows, keys, projected, groups } = audit;
  const result = { format: 'hanziva-csv-join-audit/v1', rows, keys, projected };
  if (!includeKeys) return result;

  let shortenedKeys = false;
  const displayedGroups = groups.sort((first, second) => second.matchedRows - first.matchedRows)
    .slice(0, limit)
    .map(({ values, leftRows, rightRows, matchedRows }) => {
      const displayedValues = values.map((value) => {
        const codePoints = Array.from(value);
        if (codePoints.length <= MAX_DISPLAYED_KEY_LENGTH) return value;
        shortenedKeys = true;
        return `${codePoints.slice(0, MAX_DISPLAYED_KEY_LENGTH - 1).join('')}…`;
      });
      return { values: displayedValues, leftRows, rightRows, matchedRows };
    });

  return {
    ...result,
    groups: displayedGroups,
    totalGroups: groups.length,
    truncated: groups.length > limit,
    shortenedKeys,
  };
}
