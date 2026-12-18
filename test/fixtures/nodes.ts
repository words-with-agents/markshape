// Node lists and the HTML every renderer gives for them, so the three bindings are held to one output.
import type { Node } from "../../src/types.ts";

/**
 * The server renderers spell the same HTML three ways: Vue and Svelte add comments where they will
 * hydrate, React and Svelte write `checked=""`, only some escape `>` in text, and React asks the browser
 * to preload an image. This is the one spelling.
 */
export function plain(html: string): string {
  return html
    .replace(/<!--.*?-->|<link rel="preload"[^>]*>/g, "")
    .replace(/=""/g, "")
    .replace(/\/>/g, ">")
    .replace(/&gt;/g, ">");
}

const text = (value: string): Node => ({ type: "text", value });

export const nodes: Record<string, { of: Node[]; html: string }> = {
  "bold, a link and inline code": {
    of: [
      {
        type: "paragraph",
        children: [
          { type: "strong", children: [text("8")] },
          text(" km, see "),
          {
            type: "link",
            attrs: { href: "/maps/marmot.pdf", title: "PDF" },
            children: [text("the map")],
          },
          text(" or run "),
          { type: "inlineCode", value: "trail <open>" },
        ],
      },
    ],
    html: '<p><strong>8</strong> km, see <a href="/maps/marmot.pdf" title="PDF">the map</a> or run <code>trail &lt;open></code></p>',
  },
  "emphasis, deleted text, a break and an image": {
    of: [
      { type: "emphasis", children: [text("steep")] },
      { type: "delete", children: [text("closed")] },
      { type: "break" },
      { type: "image", attrs: { src: "/img/ridge.jpg", alt: "The ridge" } },
    ],
    html: '<em>steep</em><del>closed</del><br><img src="/img/ridge.jpg" alt="The ridge">',
  },
  "a list": {
    of: [
      {
        type: "list",
        attrs: { ordered: false },
        children: [
          {
            type: "item",
            children: [text("Distance: "), { type: "strong", children: [text("8")] }],
          },
          { type: "item", children: [text("Climb: 320 m")] },
        ],
      },
      {
        type: "list",
        attrs: { ordered: true },
        children: [{ type: "item", children: [text("Start")] }],
      },
    ],
    html: "<ul><li>Distance: <strong>8</strong></li><li>Climb: 320 m</li></ul><ol><li>Start</li></ol>",
  },
  "a task list": {
    of: [
      {
        type: "list",
        children: [
          { type: "item", attrs: { checked: true }, children: [text("Map")] },
          { type: "item", attrs: { checked: false }, children: [text("Water")] },
        ],
      },
    ],
    html: '<ul><li><input type="checkbox" disabled checked>Map</li><li><input type="checkbox" disabled>Water</li></ul>',
  },
  "a heading, a quote, a rule and code": {
    of: [
      { type: "heading", attrs: { depth: 2 }, children: [text("Marmot Ridge")] },
      { type: "quote", children: [{ type: "paragraph", children: [text("Bring water.")] }] },
      { type: "rule" },
      { type: "code", attrs: { lang: "ts" }, value: "const km = 8 < 9;" },
      { type: "code", value: "plain" },
    ],
    html: '<h2>Marmot Ridge</h2><blockquote><p>Bring water.</p></blockquote><hr><pre><code class="language-ts">const km = 8 &lt; 9;</code></pre><pre><code>plain</code></pre>',
  },
  "a table": {
    of: [
      {
        type: "table",
        children: [
          {
            type: "row",
            children: [
              { type: "cell", children: [text("Stat")] },
              { type: "cell", attrs: { align: "right" }, children: [text("Value")] },
            ],
          },
          {
            type: "row",
            children: [
              { type: "cell", children: [text("Climb")] },
              { type: "cell", attrs: { align: "right" }, children: [text("320 m")] },
            ],
          },
        ],
      },
    ],
    html: '<table><thead><tr><th>Stat</th><th align="right">Value</th></tr></thead><tbody><tr><td>Climb</td><td align="right">320 m</td></tr></tbody></table>',
  },
  "a nested block through components": {
    of: [
      {
        type: "block",
        attrs: { name: "trail-card", props: { variant: "outline" } },
        children: [{ type: "paragraph", children: [text("Download the map.")] }],
      },
    ],
    html: '<article data-variant="outline"><p>Download the map.</p></article>',
  },
  "a block without a component as its content": {
    of: [
      { type: "block", attrs: { name: "unknown", props: {} }, children: [text("Still ")] },
      // Every object has a `constructor`, which is not a component someone registered.
      { type: "block", attrs: { name: "constructor", props: {} }, children: [text("here")] },
    ],
    html: "Still here",
  },
  "a block without a component around a block with one": {
    of: [
      {
        type: "block",
        attrs: { name: "unknown", props: {} },
        children: [
          { type: "paragraph", children: [text("Pick one.")] },
          {
            type: "block",
            attrs: { name: "trail-card", props: { variant: "plain" } },
            children: [
              { type: "paragraph", children: [text("Marmot Ridge")] },
              { type: "paragraph", children: [text("Heron Lake")] },
            ],
          },
        ],
      },
    ],
    html: '<p>Pick one.</p><article data-variant="plain"><p>Marmot Ridge</p><p>Heron Lake</p></article>',
  },
  "html as text": {
    of: [{ type: "html", value: "<script>alert(1)</script>" }],
    html: "&lt;script>alert(1)&lt;/script>",
  },
  "no javascript: URL": {
    of: [
      { type: "link", attrs: { href: "javascript:alert(1)" }, children: [text("run")] },
      { type: "link", attrs: { href: " JaVa\nScript:alert(1)" }, children: [text("run")] },
      { type: "image", attrs: { src: "javascript:alert(1)", alt: "run" } },
    ],
    html: '<a>run</a><a>run</a><img alt="run">',
  },
};
