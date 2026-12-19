// Temporary codemod: rewrites the old-model node literals in test/ into Comark tuples. Deleted before the release.
// Usage: node scripts/tuples.ts [--dry] [files...]   (default: every .ts file under test/)
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createRequire } from "node:module";

// The root `typescript` is the native 7.x, which has no compiler API; 6.x comes with the lint tooling.
const ts: typeof import("typescript") = createRequire(import.meta.url)(
  "../node_modules/.pnpm/typescript@6.0.3/node_modules/typescript",
);

const SKIP = new Set(["test/types.test-d.ts", "test/nodes.test.ts"]);
const NODE_TYPES = new Set([
  "heading",
  "paragraph",
  "list",
  "item",
  "table",
  "row",
  "cell",
  "code",
  "quote",
  "rule",
  "html",
  "block",
  "text",
  "strong",
  "emphasis",
  "delete",
  "inlineCode",
  "link",
  "image",
  "break",
]);
const NODE_PROPS = new Set(["type", "value", "children", "attrs", "line"]);
const SIMPLE_TAGS: Record<string, string> = {
  paragraph: "p",
  quote: "blockquote",
  strong: "strong",
  emphasis: "em",
  delete: "del",
};
const INLINE_TYPES = new Set([
  "text",
  "strong",
  "emphasis",
  "delete",
  "inlineCode",
  "link",
  "image",
  "break",
]);
const INLINE_HELPERS = new Set(["text", "strong", "link"]);
const MARK = "\u0000TODO\u0000";

class Todo extends Error {}

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === "corpus" ? [] : walk(path);
    return path.endsWith(".ts") ? [path] : [];
  });
}

function convertFile(
  path: string,
  source: string,
): { out: string; converted: number; todo: number } {
  const sf = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  let converted = 0;
  let todo = 0;

  const text = (n: ts.Node) => source.slice(n.getStart(sf), n.getEnd());

  /** The source of `n` with every node literal inside it rewritten. */
  function rewrite(n: ts.Node): string {
    if (ts.isObjectLiteralExpression(n)) {
      const kind = classify(n);
      if (kind === "ok") {
        try {
          const out = build(n);
          converted++;
          return out;
        } catch (error) {
          if (!(error instanceof Todo)) throw error;
        }
        todo++;
        return MARK + splice(n);
      }
      if (kind === "todo") {
        todo++;
        return MARK + splice(n);
      }
    }
    return splice(n);
  }

  function splice(n: ts.Node): string {
    let out = "";
    let at = ts.isSourceFile(n) ? 0 : n.getStart(sf);
    ts.forEachChild(n, (child) => {
      out += source.slice(at, child.getStart(sf)) + rewrite(child);
      at = child.getEnd();
    });
    return out + source.slice(at, n.getEnd());
  }

  function typeOf(n: ts.ObjectLiteralExpression): string | undefined {
    for (const p of n.properties) {
      if (
        ts.isPropertyAssignment(p) &&
        p.name.getText(sf) === "type" &&
        ts.isStringLiteral(p.initializer)
      ) {
        return p.initializer.text;
      }
    }
  }

  function classify(n: ts.ObjectLiteralExpression): "ok" | "todo" | "skip" {
    const type = typeOf(n);
    if (!type || !NODE_TYPES.has(type)) return "skip";
    const parent = n.parent;
    // An issue's `node: { type }` names a node type, it is not a node.
    if (ts.isPropertyAssignment(parent) && parent.name.getText(sf) === "node") return "skip";
    const names = n.properties.map((p) => (p.name ? p.name.getText(sf) : "..."));
    if (
      !names.some(
        (name) => name === "children" || name === "attrs" || name === "value" || name === "line",
      )
    ) {
      return (names.every((name) => name === "type") && type === "rule") ||
        (type === "break" && names.length === 1)
        ? "ok"
        : "skip";
    }
    return "ok";
  }

  function props(n: ts.ObjectLiteralExpression): Map<string, ts.Expression> {
    const map = new Map<string, ts.Expression>();
    for (const p of n.properties) {
      if (ts.isPropertyAssignment(p) && !ts.isComputedPropertyName(p.name))
        map.set(p.name.getText(sf), p.initializer);
      else if (ts.isShorthandPropertyAssignment(p)) map.set(p.name.text, p.name);
      else throw new Todo();
    }
    for (const name of map.keys()) if (!NODE_PROPS.has(name)) throw new Todo();
    return map;
  }

  /** The entries of an `attrs` object literal, as source; a non-literal is spread. */
  function attrEntries(expr: ts.Expression | undefined): string[] {
    if (!expr) return [];
    if (!ts.isObjectLiteralExpression(expr)) return [`...${rewrite(expr)}`];
    return expr.properties.map((p) => rewrite(p));
  }

  function attr(expr: ts.Expression | undefined, name: string): ts.Expression | undefined {
    if (!expr || !ts.isObjectLiteralExpression(expr)) return undefined;
    for (const p of expr.properties) {
      if (ts.isPropertyAssignment(p) && p.name.getText(sf) === name) return p.initializer;
      if (ts.isShorthandPropertyAssignment(p) && p.name.text === name) return p.name;
    }
  }

  function attrsWithout(expr: ts.Expression | undefined, ...omit: string[]): string[] {
    if (!expr) return [];
    if (!ts.isObjectLiteralExpression(expr)) throw new Todo();
    return expr.properties
      .filter((p) => !(p.name && omit.includes(p.name.getText(sf))))
      .map((p) => rewrite(p));
  }

  function line(map: Map<string, ts.Expression>): string[] {
    const value = map.get("line");
    return value ? [`$: { start: ${rewrite(value)} }`] : [];
  }

  function kids(expr: ts.Expression | undefined): string[] {
    if (!expr) return [];
    if (ts.isArrayLiteralExpression(expr)) return expr.elements.map((el) => rewrite(el));
    return [`...${rewrite(expr)}`];
  }

  function entriesText(entries: string[]): string {
    return entries.length ? `{ ${entries.join(", ")} }` : "{}";
  }

  function tuple(tag: string, entries: string[], children: string[]): string {
    return `[${[tag.startsWith("`") || tag.includes("?") ? tag : JSON.stringify(tag), entriesText(entries), ...children].join(", ")}]`;
  }

  /** True when the item's children are inline only, so Comark wraps them in a `p`. */
  function inlineOnly(expr: ts.Expression | undefined): boolean {
    if (!expr || !ts.isArrayLiteralExpression(expr)) return false;
    return expr.elements.every((el) => {
      if (ts.isStringLiteralLike(el)) return true;
      if (ts.isObjectLiteralExpression(el)) return INLINE_TYPES.has(typeOf(el) ?? "");
      return (
        ts.isCallExpression(el) &&
        ts.isIdentifier(el.expression) &&
        INLINE_HELPERS.has(el.expression.text)
      );
    });
  }

  function build(n: ts.ObjectLiteralExpression): string {
    const type = typeOf(n)!;
    const map = props(n);
    const attrs = map.get("attrs");
    const value = map.get("value");
    const children = map.get("children");
    const ln = line(map);
    const v = value ? rewrite(value) : undefined;

    switch (type) {
      case "text":
        if (ln.length || !v) throw new Todo();
        return v;
      case "paragraph":
      case "quote":
      case "strong":
      case "emphasis":
      case "delete":
        return tuple(SIMPLE_TAGS[type], ln, kids(children));
      case "heading": {
        const depth = attr(attrs, "depth");
        if (!depth) throw new Todo();
        const tag = ts.isNumericLiteral(depth) ? `h${depth.text}` : "`h${" + rewrite(depth) + "}`";
        return tuple(tag, [...attrsWithout(attrs, "depth"), ...ln], kids(children));
      }
      case "list": {
        const ordered = attr(attrs, "ordered");
        const known =
          ordered?.kind === ts.SyntaxKind.TrueKeyword ||
          ordered?.kind === ts.SyntaxKind.FalseKeyword;
        const tag =
          !ordered || known
            ? ordered?.kind === ts.SyntaxKind.TrueKeyword
              ? "ol"
              : "ul"
            : `(${rewrite(ordered)}) ? "ol" : "ul"`;
        return tuple(tag, [...attrsWithout(attrs, "ordered"), ...ln], kids(children));
      }
      case "item": {
        const checked = attr(attrs, "checked");
        if (checked) {
          if (
            checked.kind !== ts.SyntaxKind.TrueKeyword &&
            checked.kind !== ts.SyntaxKind.FalseKeyword
          )
            throw new Todo();
          if (!children || !ts.isArrayLiteralExpression(children)) throw new Todo();
          const inner = kids(children);
          if (inner.length && /^(["'`])/.test(inner[0]))
            inner[0] = inner[0].replace(/^(["'`])/, "$1 ");
          else inner.unshift('" "');
          const input = [
            'class: "task-list-item-checkbox"',
            'type: "checkbox"',
            '":disabled": "true"',
            ...(checked.kind === ts.SyntaxKind.TrueKeyword ? ['":checked": "true"'] : []),
          ];
          return tuple(
            "li",
            ['class: "task-list-item"', ...ln],
            [tuple("p", [], [tuple("input", input, []), ...inner])],
          );
        }
        const inner = kids(children);
        return tuple("li", ln, inlineOnly(children) ? [tuple("p", [], inner)] : inner);
      }
      case "rule":
        return tuple("hr", ln, []);
      case "break":
        return tuple("br", ln, []);
      case "inlineCode":
        return tuple("code", ln, v ? [v] : []);
      case "html":
        return `[null, { $: { html: 1${ln.length ? ", start: " + rewrite(map.get("line")!) : ""} } }, ${v}]`;
      case "link":
        return tuple("a", [...attrEntries(attrs), ...ln], kids(children));
      case "image":
        return tuple("img", [...attrEntries(attrs), ...ln], []);
      case "code": {
        const lang = attr(attrs, "lang");
        const meta = attr(attrs, "meta");
        const rest = attrsWithout(attrs, "lang", "meta");
        if (rest.length) throw new Todo();
        const codeAttrs = lang ? [`class: \`language-\${${rewrite(lang)}}\``] : [];
        if (lang && ts.isStringLiteralLike(lang)) codeAttrs[0] = `class: "language-${lang.text}"`;
        const preAttrs = [
          ...(lang ? [`language: ${rewrite(lang)}`] : []),
          ...(meta ? [`meta: ${rewrite(meta)}`] : []),
          ...ln,
        ];
        return tuple("pre", preAttrs, [tuple("code", codeAttrs, v ? [v] : [])]);
      }
      case "block": {
        const name = attr(attrs, "name");
        const blockProps = attr(attrs, "props");
        if (!name || attrsWithout(attrs, "name", "props").length) throw new Todo();
        const entries = !blockProps
          ? []
          : ts.isObjectLiteralExpression(blockProps)
            ? attrEntries(blockProps)
            : [`...${rewrite(blockProps)}`];
        return `[${[rewrite(name), entriesText([...entries, ...ln]), ...kids(children)].join(", ")}]`;
      }
      case "table":
        return buildTable(children, ln, attrs);
      default:
        throw new Todo();
    }
  }

  function literalOf(expr: ts.Expression, type: string): ts.ObjectLiteralExpression {
    if (!ts.isObjectLiteralExpression(expr) || typeOf(expr) !== type) throw new Todo();
    return expr;
  }

  function buildTable(
    children: ts.Expression | undefined,
    ln: string[],
    attrs: ts.Expression | undefined,
  ): string {
    if (attrs || !children || !ts.isArrayLiteralExpression(children)) throw new Todo();
    const rows = children.elements.map((el) => {
      const row = props(literalOf(el, "row"));
      const cells = row.get("children");
      if (
        row.has("attrs") ||
        row.has("line") ||
        row.has("value") ||
        !cells ||
        !ts.isArrayLiteralExpression(cells)
      ) {
        throw new Todo();
      }
      return cells.elements;
    });
    const cell = (tag: string) => (el: ts.Expression) => {
      const c = props(literalOf(el, "cell"));
      const align = attr(c.get("attrs"), "align");
      if (c.has("line") || c.has("value")) throw new Todo();
      if (align && !ts.isStringLiteralLike(align)) throw new Todo();
      if (c.get("attrs") && attrsWithout(c.get("attrs"), "align").length) throw new Todo();
      const entries = align ? [`style: "text-align:${(align as ts.StringLiteralLike).text}"`] : [];
      return tuple(tag, entries, kids(c.get("children")));
    };
    const row = (cellTag: string) => (cells: ts.NodeArray<ts.Expression>) =>
      tuple("tr", [], cells.map(cell(cellTag)));
    const [head, ...body] = rows;
    const parts = [
      ...(head ? [tuple("thead", [], [row("th")(head)])] : []),
      ...(body.length ? [tuple("tbody", [], body.map(row("td")))] : []),
    ];
    return tuple("table", ln, parts);
  }

  let out = rewrite(sf);
  // A leftover literal gets one comment on the line above it, whatever its nesting.
  out = out
    .split("\n")
    .flatMap((l) => {
      if (!l.includes(MARK)) return [l];
      return [`${l.match(/^\s*/)![0]}// TODO(tuples)`, l.split(MARK).join("")];
    })
    .join("\n");
  return { out, converted, todo };
}

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const files = args.filter((a) => !a.startsWith("--"));
const targets = (files.length ? files : walk("test")).filter((f) => !SKIP.has(f));

for (const file of targets) {
  const source = readFileSync(file, "utf8");
  const { out, converted, todo } = convertFile(file, source);
  if (converted + todo === 0) continue;
  console.log(`${file}: ${converted} converted, ${todo} TODO`);
  if (!dry) writeFileSync(file, out);
}
