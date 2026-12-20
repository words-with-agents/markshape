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

const text = (value: string): Node => value;

export const nodes: Record<string, { of: Node[]; html: string }> = {
  "bold, a link and inline code": {
    of: [
      [
        "p",
        {},
        ["strong", {}, text("8")],
        text(" km, see "),
        ["a", { href: "/maps/marmot.pdf", title: "PDF" }, text("the map")],
        text(" or run "),
        ["code", {}, "trail <open>"],
      ],
    ],
    html: '<p><strong>8</strong> km, see <a href="/maps/marmot.pdf" title="PDF">the map</a> or run <code>trail &lt;open></code></p>',
  },
  "emphasis, deleted text, a break and an image": {
    of: [
      ["em", {}, text("steep")],
      ["del", {}, text("closed")],
      ["br", {}],
      ["img", { src: "/img/ridge.jpg", alt: "The ridge" }],
    ],
    html: '<em>steep</em><del>closed</del><br><img src="/img/ridge.jpg" alt="The ridge">',
  },
  "a list": {
    of: [
      [
        "ul",
        {},
        ["li", {}, ["p", {}, text("Distance: "), ["strong", {}, text("8")]]],
        ["li", {}, ["p", {}, text("Climb: 320 m")]],
      ],
      ["ol", {}, ["li", {}, ["p", {}, text("Start")]]],
    ],
    html: "<ul><li>Distance: <strong>8</strong></li><li>Climb: 320 m</li></ul><ol><li>Start</li></ol>",
  },
  "a heading anchor and a list continuing at step three": {
    of: [
      ["h2", { id: "return", class: "extra" }, text("Return")],
      ["ol", { start: "3" }, ["li", {}, ["p", {}, text("Turn left.")]]],
    ],
    html: '<h2 id="return">Return</h2><ol start="3"><li>Turn left.</li></ol>',
  },
  "a task list": {
    of: [
      [
        "ul",
        {},
        [
          "li",
          { class: "task-list-item" },
          [
            "p",
            {},
            [
              "input",
              {
                class: "task-list-item-checkbox",
                type: "checkbox",
                ":disabled": "true",
                ":checked": "true",
              },
            ],
            " ",
            text("Map"),
          ],
        ],
        [
          "li",
          { class: "task-list-item" },
          [
            "p",
            {},
            ["input", { class: "task-list-item-checkbox", type: "checkbox", ":disabled": "true" }],
            " ",
            text("Water"),
          ],
        ],
      ],
    ],
    html: '<ul><li><input type="checkbox" disabled checked>Map</li><li><input type="checkbox" disabled>Water</li></ul>',
  },
  "a heading, a quote, a rule and code": {
    of: [
      ["h2", {}, text("Marmot Ridge")],
      ["blockquote", {}, ["p", {}, text("Bring water.")]],
      ["hr", {}],
      ["pre", { language: "ts" }, ["code", { class: "language-ts" }, "const km = 8 < 9;"]],
      ["pre", {}, ["code", {}, "plain"]],
    ],
    html: '<h2>Marmot Ridge</h2><blockquote><p>Bring water.</p></blockquote><hr><pre><code class="language-ts">const km = 8 &lt; 9;</code></pre><pre><code>plain</code></pre>',
  },
  "a table": {
    of: [
      [
        "table",
        {},
        [
          "thead",
          {},
          [
            "tr",
            {},
            ["th", {}, text("Stat")],
            ["th", { style: "text-align:right" }, text("Value")],
          ],
        ],
        [
          "tbody",
          {},
          [
            "tr",
            {},
            ["td", {}, text("Climb")],
            ["td", { style: "text-align:right" }, text("320 m")],
          ],
        ],
      ],
    ],
    html: '<table><thead><tr><th>Stat</th><th align="right">Value</th></tr></thead><tbody><tr><td>Climb</td><td align="right">320 m</td></tr></tbody></table>',
  },
  "a nested block through components": {
    of: [["trail-card", { variant: "outline" }, ["p", {}, text("Download the map.")]]],
    html: '<article data-variant="outline"><p>Download the map.</p></article>',
  },
  "a block without a component as its content": {
    of: [
      ["unknown", {}, text("Still ")],
      // Every object has a `constructor`, which is not a component someone registered.
      ["constructor", {}, text("here")],
    ],
    html: "Still here",
  },
  "a block without a component around a block with one": {
    of: [
      [
        "unknown",
        {},
        ["p", {}, text("Pick one.")],
        [
          "trail-card",
          { variant: "plain" },
          ["p", {}, text("Marmot Ridge")],
          ["p", {}, text("Heron Lake")],
        ],
      ],
    ],
    html: '<p>Pick one.</p><article data-variant="plain"><p>Marmot Ridge</p><p>Heron Lake</p></article>',
  },
  "html as text": {
    of: [[null, { $: { html: 1 } }, "<script>alert(1)</script>"]],
    html: "&lt;script>alert(1)&lt;/script>",
  },
  "no javascript: URL": {
    of: [
      ["a", { href: "javascript:alert(1)" }, text("run")],
      ["a", { href: " JaVa\nScript:alert(1)" }, text("run")],
      ["img", { src: "javascript:alert(1)", alt: "run" }],
    ],
    html: '<a>run</a><a>run</a><img alt="run">',
  },
};
