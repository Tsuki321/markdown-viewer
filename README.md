# Markdown Viewer

[Open Markdown Viewer](https://tsuki321.github.io/markdown-viewer/)

Paste or type Markdown in **Source**, then use the **Preview** tab in the navigation bar to read the rendered document. **Format** tidies common Markdown spacing and syntax, and repairs Markdown and LaTeX that were damaged in transit. **Copy** copies the Markdown source in either view. The editor saves your latest draft in the current browser.

Use **Display** to adjust the source and preview text independently, wrap long source lines, or choose a light, dark, or system theme. On phones, source lines wrap automatically and long previews scroll with the page. Display settings are saved in your browser.

Use **File** to open Markdown or plain text, download your draft as a `.md` file, or print the preview. Your browser’s print dialog can also save the preview as a PDF.

The preview supports GitHub Flavored Markdown, including tables, task lists, strikethrough, and fenced code blocks. MathJax renders inline and display LaTeX math, including AMS equations, matrices, and aligned expressions.

```markdown
Inline math works with $E = mc^2$ or \(E = mc^2\).

$$
\begin{aligned}
  f(x) &= x^2 + 1 \\
  f'(x) &= 2x
\end{aligned}
$$
```

Use `\[ ... \]` as another display delimiter. See the [MathJax reference](https://docs.mathjax.org/en/v3.2/input/tex/macros/index.html) for supported commands and packages.

## What Format repairs

Text that was escaped one time too many renders as literal punctuation instead of Markdown. **Format** puts it back:

| Broken source | After Format |
| --- | --- |
| `\*emphasis\*`, `\*\*strong\*\*` | `*emphasis*`, `**strong**` |
| `\*\*half escaped**`, `**half escaped\*\*` | `**half escaped**` |
| `\*\*\*` on its own line | `***` (thematic break) |
| `\*\*\\\[Schematic Recorded: …\\\]**` | `**[Schematic Recorded: …]**` |
| `Tom &amp; Jerry` | `Tom & Jerry` |
| `$T\_{hot} &gt; T\_{cold}$` | `$T_{hot} > T_{cold}$` |

The same repairs apply inside display math and table cells. Deliberate escapes are kept: a lone `\*` such as `5 \* 3`, even inside existing emphasis; a `\_` inside `\text{…}`; and `\\\[…\\\]` that holds real TeX. Fenced or indented code blocks and code spans are never touched. The preview always shows the formatted version, so you can check a repair before applying it to the source.

Markdown is processed in the browser. The site uses external assets for math rendering and fonts. Images referenced in Markdown can load from their original URLs.

To host a fork, set **Settings → Pages → Build and deployment → Source** to **GitHub Actions**, then push to `main` or run the **Markdown Viewer** workflow from the Actions tab. The workflow publishes the static site and runs a browser smoke test.

Run `npm test` (or `node --test tests/format.test.mjs`) to check the formatter.
