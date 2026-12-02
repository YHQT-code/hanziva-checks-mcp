// A static passage-link subset of Twee 3. This reads text without running a Twine story format.
const tagBlock = /^\[((?:\\.|[^\\[\]{}])*)\]/u;
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const encodedPrefix = 'twee-';
const runtimeTags = new Set([
  'debug-footer', 'debug-header', 'footer', 'header', 'init', 'nobr', 'script',
  'startup', 'stylesheet', 'twine.image', 'twine.private', 'widget',
]);
const runtimePassages = new Set([
  'PassageDone', 'PassageFooter', 'PassageHeader', 'PassageReady', 'Story JavaScript',
  'Story Stylesheet', 'StoryAuthor', 'StoryBanner', 'StoryCaption', 'StoryDisplayTitle',
  'StoryInit', 'StoryInterface', 'StoryMenu', 'StorySettings', 'StoryShare', 'StorySubtitle',
]);
const runtimeMarkup = /<<|>>|<!--|<%|<\/?[A-Za-z][^<>]*>|\/[*%]|"""|`|@@|\\\[|\|[\p{L}\p{N}_-]+[>)]/u;
const dynamicText = /\(\s*[\p{L}\p{N}_-]+\s*:|(?<![\p{L}\p{N}_])[$_][\p{L}_]|\?\p{L}/u;
const dynamicLink = /^(?:['"`(]|(?:settings|setup|State|Math|Date|SugarCube|window|document)\.)|[\w$]\(|\s(?:===?|[+*?])\s/u;
const externalLink = /^(?:[A-Za-z][A-Za-z\d+.-]*:\/\/|mailto:|tel:|data:|javascript:|file:|blob:|\/|\.\.?\/|#)/i;
const controls = /[\p{Cc}\p{Cs}]/u;

function error(line, message) {
  return new Error(`Twee line ${line}: ${message}`);
}

function decode(text) {
  return text.replace(/\\(.)/gu, '$1');
}

function jsonObject(text, line, label) {
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw error(line, `${label} must be valid JSON.`);
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw error(line, `${label} must be a JSON object.`);
  }
  return value;
}

function readHeader(line, number) {
  const header = line.slice(2).trimStart();
  let bodyStart = header.length;
  for (const marker of header.matchAll(/\\.|[\[\]{}\\]/gu)) {
    if (marker[0].length !== 1) continue;
    bodyStart = marker.index;
    break;
  }
  const rawName = header.slice(0, bodyStart);
  let nameEnd = 0;
  for (const part of rawName.matchAll(/\\.|[^\\\p{White_Space}]/gu)) nameEnd = part.index + part[0].length;
  const name = decode(rawName.slice(0, nameEnd));
  if (!name.trim() || controls.test(name)) throw error(number, 'Expected a plain passage name.');
  if (name !== name.trim()) throw error(number, 'Passage names with leading or trailing whitespace cannot be imported.');
  let remainder = header.slice(bodyStart);
  let tags = [];
  if (remainder.startsWith('[')) {
    const block = remainder.match(tagBlock);
    if (!block) throw error(number, 'Expected a complete passage tag block.');
    tags = block[1].trim().split(/\s+/u).map(decode);
    remainder = remainder.slice(block[0].length).trim();
  }
  const runtimeTag = tags.find((tag) => runtimeTags.has(tag.toLowerCase()));
  if (runtimeTag || runtimePassages.has(name)) {
    throw error(number, `Passage ${JSON.stringify(name)} uses unsupported Twine runtime behavior.`);
  }
  if (remainder) {
    if (!remainder.startsWith('{')) throw error(number, 'Expected JSON metadata after the passage name or tags.');
    jsonObject(remainder, number, 'Passage metadata');
  }
  return { name, line: number, body: [] };
}

function sceneId(name) {
  if (idPattern.test(name) && !name.startsWith(encodedPrefix)) return name;
  const units = Array.from(name, (character) => character.codePointAt(0).toString(16));
  return encodedPrefix + units.join('-');
}

export function tweePassageName(id) {
  if (typeof id !== 'string' || !id.startsWith(encodedPrefix)) return id;
  const units = id.slice(encodedPrefix.length).split('-');
  if (units.some((unit) => !/^[a-f\d]{1,6}$/.test(unit))) return id;
  const points = units.map((unit) => Number.parseInt(unit, 16));
  if (points.some((point) => point > 0x10ffff)) return id;
  return points.map((point) => String.fromCodePoint(point)).join('');
}

function readChoice(body, line) {
  const separators = [...body.matchAll(/->|<-|\|/g)];
  if (separators.length > 1) throw error(line, 'A passage link needs at most one arrow or pipe.');
  const [separator] = separators;
  let label = body.trim();
  let target = label;
  if (separator) {
    const left = body.slice(0, separator.index).trim();
    const right = body.slice(separator.index + separator[0].length).trim();
    [label, target] = separator[0] === '<-' ? [right, left] : [left, right];
  }

  if (!label || !target) throw error(line, 'A passage link needs a label and a target.');
  if (dynamicLink.test(label) || dynamicLink.test(target) || externalLink.test(target)) {
    throw error(line, 'Use a plain label and passage name in links. Expressions and external links cannot be imported.');
  }
  return { text: label, target: sceneId(target) };
}

function readScene(passage) {
  const narrative = [];
  const choices = [];
  for (const [index, content] of passage.body.entries()) {
    const line = passage.line + index + 1;
    if (controls.test(content.replaceAll('\t', ''))) {
      throw error(line, `Passage ${JSON.stringify(passage.name)} contains an unsupported control character.`);
    }
    if (runtimeMarkup.test(content) || dynamicText.test(content)) {
      throw error(line, `Passage ${JSON.stringify(passage.name)} contains markup, a macro, or a variable outside the static subset.`);
    }
    const outside = [];
    const prose = [];
    let cursor = 0;
    for (const match of content.matchAll(/\[\[([^\[\]]*)\]\]/g)) {
      const preceding = content.slice(cursor, match.index);
      const choice = readChoice(match[1], line);
      outside.push(preceding);
      prose.push(preceding, choice.text);
      choices.push(choice);
      cursor = match.index + match[0].length;
    }
    outside.push(content.slice(cursor));
    if (outside.some((part) => /\[|\]/.test(part))) {
      throw error(line, 'Square brackets must form a complete static passage link on one line. Hooks and setters are unsupported.');
    }
    if (cursor === 0) {
      narrative.push(content);
    } else if (outside.some((part) => part.trim())) {
      narrative.push(prose.join('') + outside.at(-1));
    }
  }
  const text = narrative.join('\n').trim() || passage.name;
  return { id: sceneId(passage.name), text, ending: choices.length === 0, choices };
}

export function parseTwee(source) {
  if (typeof source !== 'string') throw new Error('Twee input must be text.');
  const passages = [];
  const special = new Map();
  let passage;
  for (const [index, content] of source.replace(/^\uFEFF/, '').split(/\r\n?|\n/).entries()) {
    const line = index + 1;
    if (content.startsWith('::')) {
      passage = readHeader(content, line);
      if (passage.name === 'StoryTitle' || passage.name === 'StoryData') {
        if (special.has(passage.name)) throw error(line, `${passage.name} appears more than once.`);
        special.set(passage.name, passage);
      } else {
        passages.push(passage);
      }
    } else if (passage) {
      // Twine escapes literal header markers emitted in passage text.
      passage.body.push(content.replace(/^\\::/, '::'));
    } else if (content.trim()) {
      throw error(line, 'Expected a passage header starting with ::.');
    }
  }
  if (!passages.length) throw new Error('Twee input needs at least one story passage.');

  const storyTitle = special.get('StoryTitle');
  const title = storyTitle ? storyTitle.body.join('\n').trim() : 'Untitled Twee story';
  if (!title || controls.test(title.replaceAll('\n', '').replaceAll('\t', ''))) {
    throw error(storyTitle.line, 'StoryTitle must be nonempty plain text.');
  }

  const storyData = special.get('StoryData');
  const settings = storyData ? jsonObject(storyData.body.join('\n'), storyData.line, 'StoryData') : {};
  if ('format' in settings && (typeof settings.format !== 'string' || !/^(?:Harlowe|SugarCube)$/i.test(settings.format))) {
    throw error(storyData.line, 'The static import supports passages from Harlowe or SugarCube.');
  }
  const start = 'start' in settings ? settings.start : 'Start';
  if (typeof start !== 'string' || !start.trim() || controls.test(start)) {
    throw error(storyData.line, 'StoryData.start must be a plain passage name.');
  }

  return { version: 1, title, start: sceneId(start), scenes: passages.map(readScene) };
}
