const mathJaxUrl = "https://cdn.jsdelivr.net/npm/mathjax@3.2.2/es5/tex-chtml-full.js";
const wrappedDollar = "$" + String.fromCharCode(96);
const closeWrappedDollar = String.fromCharCode(96) + "$";
const mathEnvironments = new Set([
  "align", "align*", "aligned", "alignedat", "alignat", "alignat*",
  "array", "Bmatrix", "bmatrix", "cases", "CD", "dcases", "dcases*",
  "empheq", "eqnarray", "eqnarray*", "equation", "equation*",
  "flalign", "flalign*", "gather", "gather*", "gathered", "matrix",
  "multline", "multline*", "pmatrix", "rcases", "rcases*", "smallmatrix",
  "split", "subarray", "Vmatrix", "vmatrix",
]);

const markdown = window.markdownit({ html: false, linkify: true });
let mathJaxReady;
let mathRenderQueue = Promise.resolve();

function isEscaped(text, index) {
  let slashCount = 0;
  while (index > 0 && text[--index] === "\\") slashCount++;
  return slashCount % 2 === 1;
}

function matchInlineMath(src, pos, posMax) {
  const opening = src.startsWith("\\(", pos) ? "\\(" :
    src.startsWith("\\[", pos) ? "\\[" :
    src.startsWith("$$", pos) ? "$$" :
    src.startsWith(wrappedDollar, pos) ? wrappedDollar :
    src[pos] === "$" ? "$" : "";
  if (!opening || (opening[0] === "$" && src[pos - 1] === "$")) return null;

  const closing = { "\\(": "\\)", "\\[": "\\]" }[opening] ||
    (opening === wrappedDollar ? closeWrappedDollar : opening);
  const contentStart = pos + opening.length;
  const inlineDollar = opening === "$";
  if (inlineDollar && /\s/.test(src[contentStart] || " ")) return null;

  const newline = src.indexOf("\n", contentStart);
  const limit = inlineDollar && newline !== -1 ? Math.min(newline, posMax) : posMax;
  let contentEnd = src.indexOf(closing, contentStart);

  while (contentEnd >= 0 && contentEnd + closing.length <= limit) {
    if (!isEscaped(src, contentEnd)) {
      const end = contentEnd + closing.length;
      const content = src.slice(contentStart, contentEnd);
      if (!content.trim() || (opening === "\\[" && isProseBracketLabel(content))) return null;
      if (inlineDollar && (
        /\s/.test(src[contentEnd - 1]) || /[\d$]/.test(src[end] || "") ||
        (/\d/.test(src[contentStart]) && /^[\d.,]+(?:\s|$)/.test(content) && /^[\p{L}]/u.test(src[end] || ""))
      )) return null;

      return {
        start: pos,
        end,
        contentStart,
        contentEnd,
        content,
        display: opening === "$$" || opening === "\\[",
        original: src.slice(pos, end),
      };
    }
    contentEnd = src.indexOf(closing, contentEnd + closing.length);
  }
  return null;
}

function inlineMath(state, silent) {
  const match = matchInlineMath(state.src, state.pos, state.posMax);
  if (!match) return false;

  if (!silent) {
    const token = state.push("math_inline", "", 0);
    token.content = match.content;
    token.meta = { display: match.display, original: match.original };
  }
  state.pos = match.end;
  return true;
}

function blockMath(state, start, end, silent) {
  if (state.sCount[start] - state.blkIndent >= 4) return false;

  const firstLine = state.src.slice(state.bMarks[start] + state.tShift[start], state.eMarks[start]);
  const environment = /^\\begin\{([A-Za-z]+\*?)\}/.exec(firstLine);
  let opening = "";
  let closing = "";
  if (firstLine.startsWith("$$")) {
    opening = closing = "$$";
  } else if (firstLine.startsWith("\\[")) {
    opening = "\\[";
    closing = "\\]";
  } else if (environment && mathEnvironments.has(environment[1])) {
    opening = environment[0];
    closing = "\\end{" + environment[1] + "}";
  } else {
    return false;
  }

  const lines = [];
  for (let line = start; line < end; line++) {
    if (line > start && state.sCount[line] < state.blkIndent && !state.isEmpty(line)) break;
    const text = line === start ? firstLine.slice(opening.length) : state.getLines(line, line + 1, state.blkIndent, false);
    const last = text.trimEnd();
    const closeAt = last.length - closing.length;
    if (last.endsWith(closing) && !isEscaped(last, closeAt)) {
      lines.push(last.slice(0, closeAt));
      const body = lines.join("\n");
      if (!body.trim() && !environment) return false;
      if (opening === "\\[" && isProseBracketLabel(body)) return false;
      if (silent) return true;

      const token = state.push("math_block", "", 0);
      token.block = true;
      token.map = [start, line + 1];
      token.content = environment ? opening + body + closing : body.trim();
      token.meta = { display: true, original: opening + body + closing };
      state.line = line + 1;
      return true;
    }
    lines.push(text);
  }
  return false;
}

function mathPlaceholder(token, env, block = false) {
  const index = env.formulas.push(token) - 1;
  const tag = block ? "div" : "span";
  const cssClass = block ? "math-block" : token.meta.display ? "math-inline math-display" : "math-inline";
  const original = markdown.utils.escapeHtml(token.meta.original);
  return '<' + tag + ' class="' + cssClass + '" data-formula="' + index +
    '"><span class="math-source">' + original + '</span></' + tag + '>';
}

markdown.inline.ruler.before("escape", "math_inline", inlineMath);
markdown.block.ruler.before("fence", "math_block", blockMath, {
  alt: ["paragraph", "reference", "blockquote", "list"],
});
markdown.renderer.rules.math_inline = (tokens, index, options, env) => mathPlaceholder(tokens[index], env);
markdown.renderer.rules.math_block = (tokens, index, options, env) => mathPlaceholder(tokens[index], env, true) + "\n";

const renderFence = markdown.renderer.rules.fence;
markdown.renderer.rules.fence = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  if (/^(?:math|latex|tex)$/i.test(token.info.trim())) {
    return mathPlaceholder({
      content: token.content,
      meta: { display: true, original: token.content },
    }, env, true) + "\n";
  }
  return renderFence(tokens, index, options, env, renderer);
};

markdown.core.ruler.after("text_join", "task_lists", (state) => {
  for (let i = 2; i < state.tokens.length; i++) {
    const item = state.tokens[i - 2];
    const paragraph = state.tokens[i - 1];
    const inline = state.tokens[i];
    if (item.type !== "list_item_open" || paragraph.type !== "paragraph_open" || inline.type !== "inline") continue;

    const mark = /^\[([ xX])\][ \t]+/.exec(inline.content);
    const text = inline.children[0];
    if (!mark || text?.type !== "text" || !text.content.startsWith(mark[0])) continue;

    const check = new state.Token("task_checkbox", "", 0);
    check.meta = { checked: mark[1] !== " " };
    text.content = text.content.slice(mark[0].length);
    inline.children.unshift(check);
    item.attrJoin("class", "task-list-item");
  }
});

markdown.renderer.rules.task_checkbox = (tokens, index) => {
  const { checked } = tokens[index].meta;
  return '<input type="checkbox" disabled' + (checked ? ' checked' : '') +
    ' aria-label="' + (checked ? 'Completed task' : 'Incomplete task') + '"> ';
};

const validateLink = markdown.validateLink;
markdown.validateLink = (url) => {
  const scheme = /^[a-z][a-z\d+.-]*:/i.exec(url.trim())?.[0];
  return validateLink(url) && (!scheme || /^(?:https?|mailto|tel):$/i.test(scheme) ||
    /^data:image\/(?:gif|jpe?g|png|webp);base64,/i.test(url));
};

const renderImage = markdown.renderer.rules.image;
markdown.renderer.rules.image = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  token.attrSet("loading", "lazy");
  token.attrSet("decoding", "async");
  token.attrSet("referrerpolicy", "no-referrer");
  return renderImage(tokens, index, options, env, renderer);
};

const asciiPunctuation = /[!-/:-@[-`{-~]/;
const unicodePunctuation = /\p{P}/u;
const whitespace = /\s/u;
const proseEntities = { "&amp;": "&", "&quot;": '"', "&apos;": "'", "&#39;": "'" };
const mathEntities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };
// Inside these macros \_ is a literal underscore, so leave escaped subscripts alone.
const textModeMacro = /\\(?:text\w*|mbox|hbox|verb|mathrm|operatorname)\b/;
const proseBracketLabel = /^[\p{L}\p{M}]{2,}(?:[ \t]+[\p{L}\p{M}]+)+:[ \t].*\p{L}[\p{M}]*\p{L}/u;
const maskChar = "\u0000";
const blockMarker = /[>#\-+*=~`|<_\d]/;

function isPunctuation(char) {
  return char !== undefined && (asciiPunctuation.test(char) || unicodePunctuation.test(char));
}

// markdown-it reads the edges of the text as a space.
function isWhitespace(char) {
  return char === undefined || whitespace.test(char);
}

function findCodeSpanEnd(text, start) {
  let openerLength = 0;
  while (text[start + openerLength] === "`") openerLength++;

  for (let index = start + openerLength; index < text.length;) {
    if (text[index] !== "`") {
      index++;
      continue;
    }
    let length = 0;
    while (text[index + length] === "`") length++;
    if (length === openerLength) return index + length;
    index += length;
  }
  return -1;
}

function findAutolinkEnd(text, start) {
  const match = /^<(?:[a-zA-Z][a-zA-Z\d+.-]{1,31}:[^\s<>]*|[^\s<>@]+@[^\s<>@]+(?:\.[^\s<>@]+)+)>/.exec(text.slice(start));
  return match ? start + match[0].length : -1;
}

function findLinkDestinationEnd(text, start) {
  let depth = 0;
  for (let index = start; index < text.length; index++) {
    const char = text[index];
    if (char === "\\") {
      index++;
    } else if (char === "(") {
      depth++;
    } else if (char === ")" && --depth === 0) {
      return index + 1;
    }
  }
  return -1;
}

function isBracketProse(content) {
  const text = content.replace(/&amp;/g, " & ");
  return Boolean(text.trim()) && !/[\\[\]]|[\^_{}$=<>+~|`]|&\S|\S&/.test(text);
}

// A label such as "Status Update: Ready" uses Markdown escapes for literal brackets.
function isProseBracketLabel(content) {
  return !content.includes("\n") && proseBracketLabel.test(content.trim()) && isBracketProse(content);
}

// Finds the closing delimiter of a double-escaped bracket pair that contains prose.
function findEscapedBracketEnd(text, start) {
  const close = text.indexOf("\\\\\\]", start);
  if (close === -1 || !isBracketProse(text.slice(start, close))) return -1;
  return close + 4;
}

// Lists the parts of a line that are not prose: code, links, math, and bracket labels to repair.
function scanInline(text) {
  const regions = [];
  let index = 0;

  while (index < text.length) {
    const char = text[index];

    if (char === "\\") {
      if (text[index + 1] === "\\" && text[index + 2] === "\\" && text[index + 3] === "[") {
        const end = findEscapedBracketEnd(text, index + 4);
        if (end !== -1) {
          regions.push({ kind: "brackets", start: index, end });
          index = end;
          continue;
        }
      }
      if (text[index + 1] === "(" || text[index + 1] === "[") {
        const math = matchInlineMath(text, index, text.length);
        if (math) {
          regions.push({ kind: "math", ...math });
          index = math.end;
          continue;
        }
      }
      index += 2;
      continue;
    }

    if (char === "$") {
      const math = matchInlineMath(text, index, text.length);
      if (math) {
        regions.push({ kind: "math", ...math });
        index = math.end;
        continue;
      }
    } else if (char === "`") {
      const end = findCodeSpanEnd(text, index);
      if (end !== -1) {
        regions.push({ kind: "code", start: index, end });
        index = end;
        continue;
      }
      while (text[index] === "`") index++;
      continue;
    } else if (char === "<") {
      const end = findAutolinkEnd(text, index);
      if (end !== -1) {
        regions.push({ kind: "link", start: index, end });
        index = end;
        continue;
      }
    } else if (char === "]" && text[index + 1] === "(") {
      const end = findLinkDestinationEnd(text, index + 1);
      if (end !== -1) {
        regions.push({ kind: "link", start: index, end });
        index = end;
        continue;
      }
    }

    index++;
  }

  return regions;
}

function maskRegions(text, regions) {
  const ranges = [];
  for (const { kind, start, end } of regions) {
    if (kind === "brackets") ranges.push([start, start + 4], [end - 4, end]);
    else ranges.push([start, end]);
  }
  if (!ranges.length) return text;

  ranges.sort((a, b) => a[0] - b[0]);
  let masked = "";
  let cursor = 0;
  for (const [start, end] of ranges) {
    masked += text.slice(cursor, start) + maskChar.repeat(end - start);
    cursor = end;
  }
  return masked + text.slice(cursor);
}

function applyEdits(text, edits) {
  if (!edits.length) return text;

  let result = "";
  let cursor = 0;
  for (const { start, end, replacement } of [...edits].sort((a, b) => a.start - b.start)) {
    if (start < cursor) continue;
    result += text.slice(cursor, start) + replacement;
    cursor = end;
  }
  return result + text.slice(cursor);
}

// Tells whether the character at offset begins a line, ignoring indentation.
function beginsLine(content, offset, atLineStart) {
  let index = offset - 1;
  while (index >= 0 && content[index] === " ") index--;
  return index < 0 ? atLineStart : content[index] === "\n";
}

// Repairs LaTeX that was damaged in transit: HTML entities and over-escaped subscripts.
// An entity is kept when decoding it would start a line with a block marker such as a
// blockquote, because that would break the math apart.
function repairMathContent(content, atLineStart = false) {
  const decoded = content.replace(/&(?:amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-fA-F]{1,6});/g, (entity, offset, text) => {
    const name = entity.slice(1, -1);
    let decoded = mathEntities[name];
    if (name[0] === "#") {
      const hex = name[1] === "x";
      const code = Number.parseInt(hex ? name.slice(2) : name.slice(1), hex ? 16 : 10);
      if (code < 0x20 || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) return entity;
      decoded = String.fromCodePoint(code);
    }
    if (blockMarker.test(decoded) && beginsLine(text, offset, atLineStart)) return entity;
    return decoded;
  });

  if (textModeMacro.test(decoded)) return decoded;
  return decoded.replace(/\\+_/g, (match, offset, text) => {
    const slashes = match.length - 1;
    const next = text[offset + match.length];
    if (slashes % 2 === 0 || !/[A-Za-z0-9{\\]/.test(next ?? "")) return match;
    return match.slice(0, -2) + "_";
  });
}

function collectAsteriskRuns(text) {
  const runs = [];
  let index = 0;

  while (index < text.length) {
    const char = text[index];
    if (char === "\\") {
      if (text[index + 1] !== "*") {
        index += 2;
        continue;
      }
      const start = index;
      let count = 0;
      while (text[index] === "\\" && text[index + 1] === "*") {
        count++;
        index += 2;
      }
      runs.push({ start, end: index, count, escaped: true });
      continue;
    }
    if (char === "*") {
      const start = index;
      while (text[index] === "*") index++;
      runs.push({ start, end: index, count: index - start, escaped: false });
      continue;
    }
    index++;
  }

  return runs;
}

// Pairs asterisks the way markdown-it does. Each run is expanded into one delimiter per
// asterisk, closers take the nearest opener they can, and everything between a matched
// pair is removed from consideration. Returns the matches grouped by the runs they join.
function matchDelimiterRuns(runs) {
  const delimiters = [];
  let token = 0;
  for (const [run, { count, canOpen, canClose }] of runs.entries()) {
    for (let i = 0; i < count; i++) {
      delimiters.push({ run, token: token++, length: count, open: canOpen, close: canClose, end: -1 });
    }
    token++;
  }

  const openersBottom = [-1, -1, -1, -1, -1, -1];
  const jumps = new Array(delimiters.length).fill(0);
  let headerIdx = 0;
  let lastToken = -2;

  for (let closerIdx = 0; closerIdx < delimiters.length; closerIdx++) {
    const closer = delimiters[closerIdx];
    if (delimiters[headerIdx].run !== closer.run || lastToken !== closer.token - 1) headerIdx = closerIdx;
    lastToken = closer.token;
    if (!closer.close) continue;

    const slot = (closer.open ? 3 : 0) + closer.length % 3;
    let openerIdx = headerIdx - jumps[headerIdx] - 1;
    let newBottom = openerIdx;

    while (openerIdx > openersBottom[slot]) {
      const opener = delimiters[openerIdx];
      if (opener.open && opener.end < 0) {
        // The rule of three: runs that can both open and close may not pair when their
        // combined length is a multiple of three, unless both lengths are multiples of three.
        const odd = (opener.close || closer.open) && (opener.length + closer.length) % 3 === 0 &&
          !(opener.length % 3 === 0 && closer.length % 3 === 0);
        if (!odd) {
          const jump = openerIdx > 0 && !delimiters[openerIdx - 1].open ? jumps[openerIdx - 1] + 1 : 0;
          jumps[closerIdx] = closerIdx - openerIdx + jump;
          jumps[openerIdx] = jump;
          closer.open = false;
          opener.end = closerIdx;
          opener.close = false;
          newBottom = -1;
          lastToken = -2;
          break;
        }
      }
      openerIdx -= jumps[openerIdx] + 1;
    }

    if (newBottom !== -1) openersBottom[slot] = newBottom;
  }

  const matched = new Map();
  for (const delimiter of delimiters) {
    if (delimiter.end === -1) continue;
    const key = delimiter.run + ":" + delimiters[delimiter.end].run;
    matched.set(key, (matched.get(key) ?? 0) + 1);
  }

  return [...matched].map(([key, count]) => {
    const [opener, closer] = key.split(":").map(Number);
    return { opener, closer, count };
  });
}

// Finds \* and \*\* runs that were escaped twice and turn them back into emphasis. Returns
// the edits for the runs that pair up, plus the text with every escaped run unescaped.
function emphasisRepairs(text) {
  const masked = maskRegions(text, scanInline(text));
  const runs = collectAsteriskRuns(masked);
  const unescape = (run) => ({ start: run.start, end: run.end, replacement: "*".repeat(run.count) });
  if (!runs.some((run) => run.escaped)) return { edits: [], full: text };
  const full = applyEdits(text, runs.filter((run) => run.escaped).map(unescape));

  // Unescaping joins runs that touch, so pair them as the single run they become.
  const groups = [];
  for (const run of runs) {
    const last = groups[groups.length - 1];
    if (last && last.end === run.start) {
      last.end = run.end;
      last.count += run.count;
      last.escaped ||= run.escaped;
      last.parts.push(run);
    } else {
      groups.push({ ...run, parts: [run] });
    }
  }

  for (const group of groups) {
    const before = text[group.start - 1];
    const after = text[group.end];
    group.canOpen = !isWhitespace(after) && (!isPunctuation(after) || isWhitespace(before) || isPunctuation(before));
    group.canClose = !isWhitespace(before) && (!isPunctuation(before) || isWhitespace(after) || isPunctuation(after));
  }

  const edits = [];
  for (const { opener, closer } of matchDelimiterRuns(groups)) {
    const open = groups[opener];
    const close = groups[closer];
    if (!open.escaped && !close.escaped) continue;
    for (const run of [...open.parts, ...close.parts]) {
      if (run.escaped) edits.push(unescape(run));
    }
  }

  return { edits, full };
}

function countEmphasis(text) {
  let count = 0;
  for (const token of markdown.parseInline(text, {})) {
    for (const child of token.children ?? []) {
      if (child.type === "em_open" || child.type === "strong_open") count++;
    }
  }
  return count;
}

function repairInlineText(text) {
  // Every repair below needs an escape or an entity to act on.
  if (!/[\\&]/.test(text)) return text;

  const regions = scanInline(text);
  const edits = [];

  for (const region of regions) {
    if (region.kind === "math") {
      const content = text.slice(region.contentStart, region.contentEnd);
      const repaired = repairMathContent(content);
      if (repaired !== content) edits.push({ start: region.contentStart, end: region.contentEnd, replacement: repaired });
    } else if (region.kind === "brackets") {
      edits.push({ start: region.start, end: region.start + 4, replacement: "[" });
      edits.push({ start: region.end - 4, end: region.end, replacement: "]" });
    }
  }

  for (const match of maskRegions(text, regions).matchAll(/&(?:amp|quot|apos|#39);/g)) {
    edits.push({ start: match.index, end: match.index + match[0].length, replacement: proseEntities[match[0]] });
  }

  const base = applyEdits(text, edits);
  const { edits: emphasisEdits, full } = emphasisRepairs(base);
  if (!emphasisEdits.length) return base;

  // Keep the repair only when it adds emphasis, and gives at least as much of it as
  // unescaping every run would.
  const candidate = applyEdits(base, emphasisEdits);
  const gained = countEmphasis(candidate);
  if (gained <= countEmphasis(base)) return base;
  return candidate === full || gained >= countEmphasis(full) ? candidate : base;
}

function splitTableRow(line) {
  const cells = [];
  let start = 0;

  for (let index = 0; index < line.length; index++) {
    if (line[index] !== "|") continue;
    let slashes = 0;
    while (line[index - slashes - 1] === "\\") slashes++;
    if (slashes % 2 === 1) continue;
    cells.push(line.slice(start, index));
    start = index + 1;
  }

  cells.push(line.slice(start));
  return cells;
}

function analyzeBlocks(text) {
  const tokens = [];
  markdown.block.parse(text, markdown, {}, tokens);

  const analysis = { protectedLines: new Set(), mathLines: new Set(), tableLines: new Set(), units: [] };
  for (const token of tokens) {
    if (!token.map) continue;
    const [start, end] = token.map;
    if (token.type === "fence" || token.type === "code_block") {
      for (let line = start; line < end; line++) analysis.protectedLines.add(line);
    } else if (token.type === "math_block") {
      for (let line = start; line < end; line++) {
        analysis.protectedLines.add(line);
        analysis.mathLines.add(line);
      }
    } else if (token.type === "table_open") {
      for (let line = start; line < end; line++) analysis.tableLines.add(line);
    } else if (token.type === "paragraph_open" || token.type === "heading_open") {
      analysis.units.push([start, end]);
    }
  }
  return analysis;
}

function repairLines(lines) {
  const { protectedLines, mathLines, tableLines, units } = analyzeBlocks(lines.join("\n"));
  const covered = new Set([...protectedLines, ...tableLines]);
  const jobs = [];

  for (const line of mathLines) lines[line] = repairMathContent(lines[line], true);

  for (const [start, end] of units) {
    jobs.push({ start, end, table: false });
    for (let line = start; line < end; line++) covered.add(line);
  }
  for (const line of tableLines) jobs.push({ start: line, end: line + 1, table: true });
  for (let line = 0; line < lines.length; line++) {
    if (!covered.has(line)) jobs.push({ start: line, end: line + 1, table: false });
  }

  for (const { start, end, table } of jobs) {
    if (table) {
      lines[start] = splitTableRow(lines[start]).map(repairInlineText).join("|");
      continue;
    }

    const source = lines.slice(start, end).join("\n");
    const parts = repairInlineText(source).split("\n");
    if (parts.length !== end - start) continue;
    for (let line = start; line < end; line++) lines[line] = parts[line - start];
  }
}

// Use the parser to protect code and math, then repair block spacing and inline Markdown and LaTeX.
export function formatMarkdown(source) {
  const input = source.replace(/\r\n?/g, "\n");
  const { protectedLines } = analyzeBlocks(input);

  const lines = input.split("\n");
  const result = [];
  let protectedBlank = false;
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (protectedLines.has(i) || /^(?: {4}|\t)/.test(line)) {
      result.push(line);
      protectedBlank = line === "";
      continue;
    }
    if (!line.trim()) {
      if (result.length && result[result.length - 1] !== "") {
        result.push("");
        protectedBlank = false;
      }
      continue;
    }

    line = line.replace(/^( {0,3}#{1,6})[ \t]+(?=[^#\s])/, "$1 ")
      .replace(/^( {0,3}#{1,6})(?=[^#\s])/, "$1 ")
      .replace(/^( {0,3}(?:[-+*]|\d{1,9}[.)]))[ \t]*(\[[ xX]\])[ \t]*(?=\S)/, "$1 $2 ")
      .replace(/^( {0,3}>\s*)(?=\S)/, (prefix) => prefix.endsWith(" ") ? prefix : prefix + " ")
      .replace(/^ {0,3}(?:\\\*[ \t]*){3,}$/, (rule) => rule.replace(/\\\*/g, "*"));
    if (!/(?: {2,}|\t)$/.test(line)) line = line.replace(/ $/, "");
    result.push(line);
    protectedBlank = false;
  }
  // Drop the empty line a trailing newline leaves behind, unless a code block ends with one.
  if (result[result.length - 1] === "" && !protectedBlank) result.pop();

  repairLines(result);
  return result.length ? result.join("\n") + "\n" : "";
}

function loadMathJax() {
  if (mathJaxReady) return mathJaxReady;
  mathJaxReady = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.id = "MathJax-script";
    script.src = mathJaxUrl;
    script.async = true;
    const timeout = window.setTimeout(() => reject(new Error("MathJax timed out.")), 15000);
    function fail(error) {
      window.clearTimeout(timeout);
      reject(error);
    }

    window.MathJax = {
      loader: { load: ["ui/safe"], failed: fail },
      startup: { typeset: false },
      tex: {
        packages: { "[+]": ["physics"], "[-]": ["require", "noerrors", "noundefined"] },
        tags: "ams",
      },
      options: {
        enableMenu: false,
        safeOptions: { allow: { URLs: "none", classes: "none", cssIDs: "none", styles: "safe" } },
      },
    };
    script.addEventListener("error", () => fail(new Error("MathJax could not load.")), { once: true });
    script.addEventListener("load", () => {
      window.MathJax.startup.promise.then(() => {
        window.clearTimeout(timeout);
        resolve(window.MathJax);
      }, fail);
    }, { once: true });
    document.head.append(script);
  });
  return mathJaxReady;
}

function setHeadingLinks(fragment) {
  const used = new Set();
  for (const heading of fragment.querySelectorAll("h1,h2,h3,h4,h5,h6")) {
    const base = heading.textContent.toLowerCase().trim()
      .replace(/[^\p{L}\p{M}\p{N}_\s-]/gu, "").replace(/\s+/g, "-") || "heading";
    let slug = base;
    for (let count = 1; used.has(slug); count++) slug = base + "-" + count;
    used.add(slug);
    heading.id = "doc-" + slug;
  }
  for (const link of fragment.querySelectorAll('a[href^="#"]')) {
    const hash = link.getAttribute("href").slice(1);
    let slug;
    try {
      slug = decodeURIComponent(hash);
    } catch {
      continue;
    }
    if (used.has(slug)) link.setAttribute("href", "#doc-" + slug);
  }
}

async function typesetFormulas(fragment, formulas) {
  const placeholders = fragment.querySelectorAll("[data-formula]");
  try {
    const mathJax = await loadMathJax();
    mathJax.texReset();
    for (const placeholder of placeholders) {
      const { content, meta } = formulas[Number(placeholder.dataset.formula)];
      try {
        const rendered = await mathJax.tex2chtmlPromise(content, { display: meta.display });
        for (const link of rendered.querySelectorAll("[href]")) link.removeAttribute("href");
        placeholder.replaceChildren(rendered);
      } catch {
        placeholder.title = "This LaTeX expression could not be rendered.";
      }
    }
    const stylesheet = mathJax.chtmlStylesheet();
    if (!stylesheet.isConnected) document.head.append(stylesheet);
  } catch {
    for (const placeholder of placeholders) placeholder.title = "MathJax could not load.";
  }
}

export async function renderMarkdown(source) {
  const env = { formulas: [] };
  const template = document.createElement("template");
  template.innerHTML = markdown.render(formatMarkdown(source), env);
  setHeadingLinks(template.content);
  if (env.formulas.length) {
    const task = mathRenderQueue.then(() => typesetFormulas(template.content, env.formulas));
    mathRenderQueue = task.catch(() => {});
    await task;
  }
  return template.content;
}
