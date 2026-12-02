// Mirror the version 1 story rules in src/storygraph/story.py.
const idPattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const tokens = /"(?:\\[\s\S]|[^"\\])*"([ \t\r\n]*:)?|[{}\[\]]|-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/g;

function preflightJson(source) {
  // JSON.parse validates the syntax. This pass retains repeated fields and
  // distinguishes an integer version literal from 1.0 and 1e0.
  const containers = [];
  let versionIsIntegerOne = false;
  let nextIsVersion = false;
  for (const [token, keySuffix] of source.matchAll(tokens)) {
    if (nextIsVersion) {
      versionIsIntegerOne = token === '1';
      nextIsVersion = false;
    }
    if (token === '{' || token === '[') {
      containers.push(token === '{' ? new Set() : null);
    } else if (token === '}' || token === ']') {
      containers.pop();
    } else if (keySuffix) {
      const key = JSON.parse(token.slice(0, -keySuffix.length));
      const keys = containers.at(-1);
      if (keys.has(key)) throw new Error('Duplicate JSON field ' + JSON.stringify(key) + '.');
      keys.add(key);
      nextIsVersion = containers.length === 1 && key === 'version';
    }
  }
  return versionIsIntegerOne;
}

function object(value, where, allowed) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(where + ' must be an object.');
  }
  const unknown = Object.keys(value).filter((key) => !allowed.includes(key)).sort();
  if (unknown.length) {
    throw new Error(where + ' has unknown fields: ' + unknown.map((key) => JSON.stringify(key)).join(', ') + '.');
  }
  return value;
}

function text(value, where) {
  if (typeof value !== 'string' || !/[^\p{White_Space}\u001c-\u001f]/u.test(value)) {
    throw new Error(where + ' must be nonempty text.');
  }
  if (/[\p{Cc}\p{Cs}]/u.test(value.replaceAll('\n', '').replaceAll('\t', ''))) {
    throw new Error(where + ' contains an unsupported control character.');
  }
  return value;
}

function sceneId(value, where) {
  if (typeof value !== 'string' || !idPattern.test(value) || /\s/u.test(value)) {
    throw new Error(where + ' must begin with an ASCII letter or digit and contain only ASCII letters, digits, dots, underscores, or hyphens.');
  }
  return value;
}

function readScene(value, where) {
  const data = object(value, where, ['id', 'text', 'ending', 'choices']);
  const id = sceneId(data.id, where + '.id');
  const body = text(data.text, where + '.text');
  const ending = data.ending === undefined ? false : data.ending;
  const choices = data.choices === undefined ? [] : data.choices;
  if (typeof ending !== 'boolean') throw new Error(where + '.ending must be true or false.');
  if (!Array.isArray(choices)) throw new Error(where + '.choices must be an array.');
  if (ending && choices.length) throw new Error(where + ' is an ending and must have no choices.');
  if (!ending && !choices.length) throw new Error(where + ' needs a choice or ending: true.');
  return {
    id,
    text: body,
    ending,
    choices: choices.map((item, index) => {
      const at = where + '.choices[' + index + ']';
      const choice = object(item, at, ['text', 'target']);
      return { text: text(choice.text, at + '.text'), target: sceneId(choice.target, at + '.target') };
    }),
  };
}

function parse(source) {
  const content = source.replace(/^\uFEFF/, '');
  let json;
  try {
    json = JSON.parse(content);
  } catch {
    throw new Error('Invalid JSON. Check punctuation and quoting.');
  }
  const hasIntegerVersion = preflightJson(content);
  const data = object(json, 'Story', ['version', 'title', 'start', 'scenes']);
  if (!hasIntegerVersion) throw new Error('Story.version must be the integer 1.');
  const title = text(data.title, 'Story.title');
  const start = sceneId(data.start, 'Story.start');
  if (!Array.isArray(data.scenes) || !data.scenes.length) {
    throw new Error('Story.scenes must be a nonempty array.');
  }
  return { title, start, scenes: data.scenes.map((scene, index) => readScene(scene, 'Story.scenes[' + index + ']')) };
}

function diagnostic(code, message, scene = null, choice = null, target = null) {
  return { code, message, scene, choice, target };
}

function walk(starts, edges) {
  const visited = new Set(starts);
  const pending = [...visited];
  for (let index = 0; index < pending.length; index += 1) {
    for (const next of edges.get(pending[index])) {
      if (visited.has(next)) continue;
      visited.add(next);
      pending.push(next);
    }
  }
  return visited;
}

function check(story) {
  const diagnostics = [];
  const outgoing = new Map();
  const incoming = new Map();
  for (const { id } of story.scenes) {
    if (outgoing.has(id)) {
      diagnostics.push(diagnostic('duplicate-scene', "Scene '" + id + "' is repeated.", id));
    }
    outgoing.set(id, []);
    incoming.set(id, []);
  }
  const hasStart = outgoing.has(story.start);
  if (!hasStart) {
    diagnostics.push(diagnostic('missing-start', "Start scene '" + story.start + "' is missing.", null, null, story.start));
  }
  for (const scene of story.scenes) {
    for (const [index, { target }] of scene.choices.entries()) {
      if (!outgoing.has(target)) {
        const number = index + 1;
        const message = "Scene '" + scene.id + "' choice " + number + " points to missing scene '" + target + "'.";
        diagnostics.push(diagnostic('broken-target', message, scene.id, number, target));
        continue;
      }
      outgoing.get(scene.id).push(target);
      incoming.get(target).push(scene.id);
    }
  }
  if (outgoing.size !== story.scenes.length || !hasStart) return diagnostics;

  const reached = walk([story.start], outgoing);
  const hasEnding = walk(story.scenes.filter((scene) => scene.ending).map((scene) => scene.id), incoming);
  for (const { id } of story.scenes) {
    if (!reached.has(id)) {
      diagnostics.push(diagnostic('unreachable', "Scene '" + id + "' is unreachable from start.", id));
    } else if (!hasEnding.has(id)) {
      diagnostics.push(diagnostic('no-ending', "Scene '" + id + "' has no route to an ending.", id));
    }
  }
  return diagnostics;
}

export function inspectStory(source) {
  let story;
  try {
    story = parse(source);
  } catch (error) {
    return { story: null, valid: false, diagnostics: [diagnostic('format', error.message)] };
  }
  const diagnostics = check(story);
  return { story, valid: diagnostics.length === 0, diagnostics };
}
