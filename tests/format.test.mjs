import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);
const markdownit = require('../vendor/markdown-it.min.js');

// markdown.js is a browser module that expects the vendored bundle on window.
// It is loaded from a data URL so the test does not depend on the package type.
globalThis.window = { markdownit };
const source = readFileSync(new URL('../markdown.js', import.meta.url), 'utf8');
const viewerSource = source + '\nexport { markdown };';
const { formatMarkdown, markdown } = await import(`data:text/javascript;base64,${Buffer.from(viewerSource).toString('base64')}`);
const renderer = markdownit({ html: false, linkify: true });

function format(source) {
  const formatted = formatMarkdown(source);
  assert.equal(formatMarkdown(formatted), formatted, 'formatting should be stable');
  return formatted;
}

test('tidies block spacing', () => {
  assert.equal(format('#Hello\n\n\n\ntext  \n\n\n\nmore'), '# Hello\n\ntext  \n\nmore\n');
  assert.equal(format('##   Spaced   out'), '## Spaced   out\n');
  assert.equal(format('>quoted'), '> quoted\n');
  assert.equal(format('- [x]done\n- [ ]todo'), '- [x] done\n- [ ] todo\n');
  assert.equal(format('a\r\nb\r\n'), 'a\nb\n');
});

test('adds a space after heading markers before punctuation', () => {
  assert.equal(format(String.raw`#\*Title\*`), '# *Title*\n');
  assert.equal(format('#42'), '# 42\n');
});

test('repairs over-escaped emphasis', () => {
  assert.equal(format(String.raw`a \*word\* here`), 'a *word* here\n');
  assert.equal(format(String.raw`a \*\*phrase\*\* here`), 'a **phrase** here\n');
  assert.equal(format(String.raw`\*\*opened escaped, closed plain**`), '**opened escaped, closed plain**\n');
  assert.equal(format(String.raw`\*weight\* and \*structure\*`), '*weight* and *structure*\n');
  assert.equal(format(String.raw`\*outer \*inner\* outer\*`), '*outer *inner* outer*\n');
  assert.equal(format('\\*line one\nline two\\*'), '*line one\nline two*\n');
  assert.equal(format(String.raw`\*Click.\*`), '*Click.*\n');
  assert.match(renderer.render(format(String.raw`\*Rechnerin\*`)), /<em>Rechnerin<\/em>/);
  assert.match(renderer.render(format(String.raw`\*\*Pocket Watch\*\*`)), /<strong>Pocket Watch<\/strong>/);
});

test('pairs touching escaped and plain stars as one run', () => {
  // The escaped \* and the plain * become ** together, so they cannot pair with each other.
  assert.equal(format(String.raw` (\*\*.\**)`), ' (**.**)\n');
  assert.equal(format(String.raw`\*\**x*`), String.raw`\*\**x*` + '\n');
});

test('restores escaped thematic breaks', () => {
  assert.equal(format('a\n\n\\*\\*\\*\n\nb'), 'a\n\n***\n\nb\n');
  assert.equal(format('\\* \\* \\*'), '* * *\n');
  assert.match(renderer.render(format('a\n\n\\*\\*\\*\n\nb')), /<hr>/);
});

test('repairs double-escaped bracket labels', () => {
  assert.equal(
    format(String.raw`**\\\[Schematic Recorded: Thing (Mark I)\\\]**`),
    '**[Schematic Recorded: Thing (Mark I)]**\n',
  );
  assert.equal(
    format(String.raw`\*Click.\* \*\*\\\[Recorded: Lathe &amp; Tooling Set\\\]**`),
    '*Click.* **[Recorded: Lathe & Tooling Set]**\n',
  );
  assert.equal(
    format(String.raw`\*(Click. \*\*\\\[Recorded: Clock\\\]**)\*`),
    '*(Click. **[Recorded: Clock]**)*\n',
  );
  assert.match(
    renderer.render(format(String.raw`**\\\[Schematic Recorded: Thing\\\]**`)),
    /<strong>\[Schematic Recorded: Thing\]<\/strong>/,
  );
});

test('keeps double-escaped brackets that hold TeX', () => {
  assert.equal(format(String.raw`\\\[x^2 + y^2\\\]`), String.raw`\\\[x^2 + y^2\\\]` + '\n');
});

test('renders escaped prose labels as text and keeps bracket-delimited math', () => {
  const input = [
    String.raw`**\[Status Update: Ready & waiting\]**`,
    String.raw`*(Note. **\[Log Entry: Example (Mark I)\]**)*`,
    String.raw`\[Build Status: Ready now\]`,
    String.raw`\[AB: CD\]`,
    String.raw`**\[E = mc^2\]**`,
    String.raw`\[Given: x \neq y\]`,
  ].join('\n\n');

  const formatted = format(input);
  assert.equal(formatted, input + '\n');
  const env = { formulas: [] };
  const html = markdown.render(formatted, env);
  assert.match(html, /<strong>\[Status Update: Ready &amp; waiting\]<\/strong>/);
  assert.match(html, /<em>\(Note\. <strong>\[Log Entry: Example \(Mark I\)\]<\/strong>\)<\/em>/);
  assert.match(html, /<p>\[Build Status: Ready now\]<\/p>/);
  assert.deepEqual(env.formulas.map(({ content }) => content), ['AB: CD', 'E = mc^2', String.raw`Given: x \neq y`]);
});

test('decodes entities in prose', () => {
  assert.equal(format('Tom &amp; Jerry, &quot;quoted&quot;, it&#39;s'), 'Tom & Jerry, "quoted", it\'s\n');
  assert.equal(format('R&amp;D in `&amp;` code'), 'R&D in `&amp;` code\n');
  assert.equal(format('<http://example.com/?a=1&amp;b=2>'), '<http://example.com/?a=1&amp;b=2>\n');
});

test('repairs LaTeX inside math', () => {
  assert.equal(
    format(String.raw`$T\_{hot} &gt; T\_{cold}$`),
    '$T_{hot} > T_{cold}$\n',
  );
  assert.equal(
    format(String.raw`\(a &lt; b\) and \[x\_1\]`),
    String.raw`\(a < b\) and \[x_1\]` + '\n',
  );
  assert.equal(
    format('$$\na &gt; b\n$$'),
    '$$\na > b\n$$\n',
  );
  assert.equal(
    format(String.raw`\begin{align}` + '\na &gt; b \\\\\nc &lt; d\n' + String.raw`\end{align}`),
    String.raw`\begin{align}` + '\na > b \\\\\nc < d\n' + String.raw`\end{align}` + '\n',
  );
  assert.equal(format('$-273.15^\\circ\\text{C}$'), '$-273.15^\\circ\\text{C}$\n');
});

test('keeps an entity that would turn a math line into a block marker', () => {
  assert.equal(format('$$\na\n&gt; b\n$$\n'), '$$\na\n&gt; b\n$$\n');
  assert.equal(format('$$\n &gt; b\n$$\n'), '$$\n &gt; b\n$$\n');
  assert.equal(format('$$\na &gt; b\n$$\n'), '$$\na > b\n$$\n');
});

test('leaves literal underscores in text macros alone', () => {
  assert.equal(
    format(String.raw`$\text{snake\_case}$ and $T\_{hot}$`),
    String.raw`$\text{snake\_case}$ and $T_{hot}$` + '\n',
  );
});

test('leaves code, links, and deliberate escapes alone', () => {
  assert.equal(format(String.raw`Use \*stars\* and ` + '`\\*code\\*`'), 'Use *stars* and `\\*code\\*`\n');
  assert.equal(format('```\n\\*not emphasis\\*\n```'), '```\n\\*not emphasis\\*\n```\n');
  assert.equal(format('    \\*not emphasis\\*'), '    \\*not emphasis\\*\n');
  assert.equal(format(String.raw`5 \* 3 = 15`), String.raw`5 \* 3 = 15` + '\n');
  assert.equal(format(String.raw`\*no closer here`), String.raw`\*no closer here` + '\n');
  // Half-escaped emphasis pairs up too, whichever end kept its backslash.
  assert.equal(format(String.raw`*opened plain, closed escaped\*`), '*opened plain, closed escaped*\n');
  assert.equal(format(String.raw`\*opened escaped, closed plain*`), '*opened escaped, closed plain*\n');
  assert.equal(format(String.raw`*already italic, 5 \* 3 inside*`), '*already italic, 5 \\* 3 inside*\n');
  assert.equal(format(String.raw`$a \* b$ and \*x\*`), '$a \\* b$ and *x*\n');
  assert.equal(
    format(String.raw`[\*text\*](http://example.com/a\*b)`),
    String.raw`[*text*](http://example.com/a\*b)` + '\n',
  );
});

test('repairs table cells one by one', () => {
  assert.equal(
    format('| a | b |\n| --- | --- |\n| \\*x\\* | $T\\_{hot}$ | \\*y\\* |'),
    '| a | b |\n| --- | --- |\n| *x* | $T_{hot}$ | *y* |\n',
  );
});

test('does not grow a blank line after code or math blocks', () => {
  for (const source of ['```\ncode\n```\n', '    code\n', '$$\nx\n$$\n', '```\ncode\n\n']) {
    assert.equal(format(source), source);
  }
});

test('repairs the broken Markdown from the sample chapter', () => {
  const chapter = [
    '# Chapter I: The Rust and the Record',
    '',
    '### I. The Weight of Ash',
    '',
    String.raw`...notice from the \*Kaiser-Wilhelm-Institut für Strömungsforschung\*, stamped thrice in purple ink...`,
    '',
    String.raw`\*You are a fool, Alicia Blumenberg,\* a voice in her head said. \*There is no Providence watching over starving girls in Lower Saxony.\*`,
    '',
    String.raw`\*\*\*`,
    '',
    String.raw`...an immense, crushing sense of \*weight\* and \*structure\*.`,
    '',
    String.raw`...the underlying logic of the mechanism completed itself like an equation solving for \*x\*.`,
    '',
    String.raw`**\\\[Schematic Recorded: Mechanical Pendulum/Balance Mantle Clock Movement (Late 19th C. Paris Pattern)\\\]**`,
    '',
    String.raw`\*Click.\*`,
    '',
    String.raw`**\\\[Schematic Recorded: Prismatic Field Binoculars (Zeiss 6x30 Optical Assembly)\\\]**`,
    '',
    String.raw`She Recorded her own \*\*Pocket Watch\*\* (a cheap nickel-plated watch).`,
    '',
    String.raw`...a \*\*Bedford QLD 3-Ton 4x4 General Service Lorry\*\*, parked right beside a \*\*Smith &amp; Wesson .38/200 Service Revolver\*\*.`,
    '',
    String.raw`**\\\[Schematic Recorded: Bedford QLD 3-Ton 4x4 Motor Lorry (Complete Vehicle &amp; 3.5L OHV Engine Assembly)\\\]**`,
    '',
    String.raw`\*(Click. \*\*\\\[Schematic Recorded: Precision Watchmaker's Lathe &amp; Micrometer Tooling Set\\\]\*\*)\*`,
    '',
    String.raw`\*Click.\* \*\*\\\[Schematic Recorded: Leica IIIb 35mm Coupled-Rangefinder Camera (Leitz Summar 50mm f/2 Lens)\\\]**`,
    '',
    String.raw`\*A heat engine requires $T\_{hot} &gt; T\_{cold}$,\* the blueprint insisted. \*Efficiency is bounded by $1 - (T\_{cold} / T\_{hot})$.\*`,
    '',
    String.raw`...a temperature dial calibrated from $0^\circ\text{C}$ to $800^\circ\text{C}$, and a flat cast-iron cooking disk on top.`,
    '',
    String.raw`1. \*\*Strain A (Golden Yeast \*Saccharomyces blumenbergii\*)\*\*: A hardy, non-pathogenic nutritional yeast culture.`,
    '',
    String.raw`2. \*\*Strain B (High-Yield \*Penicillium chrysogenum\* Variant G-1)\*\*: A stabilized fungal culture.`,
  ].join('\n');

  const formatted = format(chapter);
  assert.doesNotMatch(formatted, /\\\*/, 'no escaped asterisks should remain');
  assert.doesNotMatch(formatted, /\\{3}[\[\]]/, 'no double-escaped brackets should remain');
  assert.doesNotMatch(formatted, /&(?:amp|gt|lt|quot|apos|#39);/, 'no stray entities should remain');
  assert.doesNotMatch(formatted, /\\_/, 'no escaped subscripts should remain');

  const html = renderer.render(formatted);
  assert.match(html, /<em>Kaiser-Wilhelm-Institut für Strömungsforschung<\/em>/);
  assert.match(html, /<strong>\[Schematic Recorded: Mechanical Pendulum\/Balance Mantle Clock Movement \(Late 19th C\. Paris Pattern\)\]<\/strong>/);
  assert.match(html, /<em>\(Click\. <strong>\[Schematic Recorded: Precision Watchmaker's Lathe &amp; Micrometer Tooling Set\]<\/strong>\)<\/em>/);
  assert.match(html, /<strong>Strain A \(Golden Yeast <em>Saccharomyces blumenbergii<\/em>\)<\/strong>/);
  assert.equal((html.match(/<hr>/g) ?? []).length, 1);
});
