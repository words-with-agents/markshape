// Types only: `pnpm typecheck` compiles this file, and a wrong inferred type is a compile error.
import type { CommentNode, ElementNode, ElementNodeAttributes, Node as ComarkNode } from "comark";
import * as v from "valibot";
import { expectTypeOf, test } from "vite-plus/test";
import { z } from "zod";
import * as m from "../src/index.ts";
import type { Attrs, Comment, Element, Node } from "../src/types.ts";
import { TrailCard } from "./fixtures/trail-card.ts";

test("InferOutput gives the flat object of the spec", () => {
  expectTypeOf<m.InferOutput<typeof TrailCard>>().toEqualTypeOf<{
    href?: string;
    variant: "plain" | "outline";
    title: string;
    stats: { label: string; value: m.Nodes }[];
    body: m.RichText;
  }>();
});

test("InferInput takes a plain node list where the output has Rest", () => {
  expectTypeOf<m.InferInput<typeof TrailCard>>().toEqualTypeOf<{
    href?: string;
    variant: "plain" | "outline";
    title: string;
    stats: { label: string; value: m.Nodes }[];
    body: m.Nodes;
  }>();
  expectTypeOf<m.InferOutput<typeof TrailCard>>().toExtend<m.InferInput<typeof TrailCard>>();
  expectTypeOf(m.write<typeof TrailCard>)
    .parameter(1)
    .toEqualTypeOf<m.InferInput<typeof TrailCard>>();

  const Page = m.block("page", {
    props: { tags: v.array(v.string()) },
    fragments: { notes: m.optional(m.richText()) },
  });
  expectTypeOf<m.InferInput<typeof Page>>().toEqualTypeOf<{ tags: string[]; notes?: m.Nodes }>();
});

test("each atom infers its output", () => {
  expectTypeOf<m.InferOutput<ReturnType<typeof m.number>>>().toEqualTypeOf<number>();
  expectTypeOf(m.heading(m.richText())).toEqualTypeOf<m.Fragment<m.Nodes>>();
  expectTypeOf(m.list()).toEqualTypeOf<m.Fragment<m.Nodes[]>>();
  expectTypeOf(m.list(m.picklist(["easy", "hard"]))).toEqualTypeOf<
    m.Fragment<("easy" | "hard")[]>
  >();
  expectTypeOf(m.table({ leg: m.text(), km: m.optional(m.number()) })).toEqualTypeOf<
    m.Fragment<{ leg: string; km?: number }[]>
  >();
  expectTypeOf(m.optional(m.string())).toEqualTypeOf<m.Scalar<string | undefined>>();
  expectTypeOf(m.flag(m.picklist(["x", "y"]))).toEqualTypeOf<m.Scalar<boolean | "x" | "y">>();
  expectTypeOf(m.bound(m.number())).toEqualTypeOf<m.Scalar<number>>();
  expectTypeOf(m.bound()).toEqualTypeOf<m.Scalar<unknown>>();
  expectTypeOf(m.richText({ blocks: ["note"] })).toEqualTypeOf<m.Atom<"richText", m.Nodes>>();
  // `array` of a fragment is a list of what the fragment gives.
  expectTypeOf(m.array(m.link())).toEqualTypeOf<
    m.Fragment<{ href: string; text: string; title?: string }[]>
  >();
  expectTypeOf(m.pipe(m.array(m.heading()), m.minLength(1))).toExtend<m.Fragment<string[]>>();
  expectTypeOf<
    m.InferOutput<
      ReturnType<
        typeof m.block<
          "install",
          { fragments: { files: ReturnType<typeof m.array<{ value: string }, { value: string }>> } }
        >
      >
    >
  >().toEqualTypeOf<{ files: { value: string }[] }>();
  // @ts-expect-error a scalar item makes a prop, which is no fragment
  m.block("install", { fragments: { tags: m.array(m.string()) } });
  // `array` of several schemas is a union told apart by `block`.
  const Hero = m.block("hero", {
    fragments: { title: m.heading(), lead: m.optional(m.paragraph(m.text())) },
  });
  const Cta = m.block("cta", { props: { to: m.string() }, fragments: {} });
  const Page = m.block("page", { fragments: { sections: m.array([Hero, Cta]) } });
  expectTypeOf<m.InferOutput<typeof Page>>().toEqualTypeOf<{
    sections: ({ block: "hero"; title: string; lead?: string } | { block: "cta"; to: string })[];
  }>();
  expectTypeOf<m.InferFailed<typeof Page>>().toEqualTypeOf<{
    sections?: ({ block: "hero"; title?: string; lead?: string } | { block: "cta"; to?: string })[];
  }>();
  // `image` and `link` are a fragment and a part.
  expectTypeOf(m.link()).toExtend<m.Fragment<{ href: string; text: string; title?: string }>>();
  expectTypeOf(m.image()).toExtend<m.Part<{ src: string; alt: string; title?: string }>>();
  expectTypeOf(m.list(m.link())).toEqualTypeOf<
    m.Fragment<{ href: string; text: string; title?: string }[]>
  >();
  expectTypeOf(
    m.table({ hut: m.text(), photo: m.optional(m.image()), to: m.entry({ page: m.link() }) }),
  ).toEqualTypeOf<
    m.Fragment<
      {
        hut: string;
        photo?: { src: string; alt: string; title?: string };
        to: { page: { href: string; text: string; title?: string } };
      }[]
    >
  >();
  expectTypeOf(m.array(m.string())).toEqualTypeOf<m.Scalar<string[]>>();
  expectTypeOf(m.array(m.picklist(["easy", "hard"]))).toEqualTypeOf<
    m.Scalar<("easy" | "hard")[]>
  >();
  const Tagged = m.block("post", {
    props: {
      tags: m.pipe(m.array(m.string()), m.minLength(1)),
      days: m.optional(m.array(m.number())),
    },
    fragments: {},
  });
  expectTypeOf<m.InferOutput<typeof Tagged>>().toEqualTypeOf<{ tags: string[]; days?: number[] }>();
  // `missing` fits any pipe, and a check gets the text its value was read from.
  expectTypeOf(m.pipe(m.code(), m.missing("Add the code."))).toEqualTypeOf(m.code());
  m.pipe(
    m.number(),
    m.check((value, { raw }) => {
      expectTypeOf(value).toEqualTypeOf<number>();
      expectTypeOf(raw).toEqualTypeOf<string | undefined>();
      return true;
    }, ""),
  );
  expectTypeOf(m.optional(m.picklist(["easy", "hard"]), "easy")).toEqualTypeOf<
    m.Scalar<"easy" | "hard">
  >();
  expectTypeOf(m.pipe(m.optional(m.string()), m.url(), m.maxLength(80))).toEqualTypeOf<
    m.Scalar<string | undefined>
  >();
});

test("a pipe takes only the actions that fit its value", () => {
  m.pipe(
    m.number(),
    m.check((value) => value > 0, "Write a number above zero."),
  );
  m.pipe(m.richText(), m.maxWords(200), m.minLength(1));
  // @ts-expect-error A number has no length.
  m.pipe(m.number(), m.minLength(1));
  // @ts-expect-error A list is not a URL.
  m.pipe(m.list(), m.url());
});

test("a fallback has the type of its atom", () => {
  // @ts-expect-error "steep" is not an option.
  m.optional(m.picklist(["easy", "hard"]), "steep");
});

test("a Valibot or a Zod prop infers its output", () => {
  const day = v.pipe(v.string(), v.transform(Number));
  const Stage = m.block("stage", {
    props: {
      day,
      tags: z.array(z.string()).optional(),
      level: m.picklist(["easy", "hard"]),
    },
  });

  expectTypeOf<m.InferOutput<typeof Stage>>().toEqualTypeOf<{
    day: number;
    tags?: string[];
    level: "easy" | "hard";
    body: m.RichText;
  }>();
  expectTypeOf<m.InferOutput<typeof day>>().toEqualTypeOf<number>();
});

test("optional around a validator makes the key optional", () => {
  const Hut = m.block("hut", { props: { beds: m.optional(z.number()), name: v.string() } });

  expectTypeOf<m.InferOutput<typeof Hut>>().toEqualTypeOf<{
    beds?: number;
    name: string;
    body: m.RichText;
  }>();
  expectTypeOf<m.InferFailed<typeof Hut>>().toEqualTypeOf<Partial<m.InferOutput<typeof Hut>>>();
});

test("a variant infers one object per shape", () => {
  const Notice = m.block(
    "notice",
    m.variant("type", [
      { props: { type: m.picklist(["closed"]), until: m.string() } },
      { props: { type: m.picklist(["weather", "tip"]) }, fragments: { title: m.heading() } },
    ]),
  );

  expectTypeOf<m.InferOutput<typeof Notice>>().toEqualTypeOf<
    { type: "closed"; until: string; body: m.RichText } | { type: "weather" | "tip"; title: string }
  >();
});

test("front matter infers its props, and a block keeps its name", () => {
  const Skill = m.frontmatter({ name: m.string(), license: m.optional(m.string()) });

  expectTypeOf<m.InferOutput<typeof Skill>>().toEqualTypeOf<{ name: string; license?: string }>();
  expectTypeOf(Skill.name).toEqualTypeOf<"frontmatter">();
  expectTypeOf(TrailCard.name).toEqualTypeOf<"trail-card">();
});

test("safeParse narrows on success, and a block is a Standard Schema of its output", () => {
  const result = m.safeParse(TrailCard, { name: "trail-card", props: {}, children: [] });
  if (result.success) expectTypeOf(result.output.title).toEqualTypeOf<string>();
  else expectTypeOf(result.output.title).toEqualTypeOf<string | undefined>();

  expectTypeOf<NonNullable<(typeof TrailCard)["~standard"]["types"]>["output"]>().toEqualTypeOf<
    m.InferOutput<typeof TrailCard>
  >();
});

test("a failed read types a nested block as it is kept: any key may be absent", () => {
  const Mark = m.block("annotation", {
    props: { x: m.number(), color: m.optional(m.string()) },
    fragments: { note: m.richText() },
  });
  const Shot = m.block("screenshot", {
    props: { src: m.string() },
    fragments: {
      annotations: m.pipe(m.array(Mark), m.minLength(1)),
      lead: m.optional(Mark),
      stats: m.list(m.entry({ label: m.text(), value: m.number() })),
      code: m.code(),
    },
  });
  type Kept = { x?: number; color?: string; note?: m.RichText };
  const result = m.safeParse(Shot, { name: "screenshot", props: {}, children: [] });

  if (result.success) {
    expectTypeOf(result.output).toEqualTypeOf<m.InferOutput<typeof Shot>>();
    expectTypeOf(result.output.annotations[0]!.x).toEqualTypeOf<number>();
    expectTypeOf(result.output.lead).toEqualTypeOf<
      { x: number; color?: string; note: m.RichText } | undefined
    >();
  } else {
    expectTypeOf(result.output).toEqualTypeOf<m.InferFailed<typeof Shot>>();
    expectTypeOf(result.output.annotations).toEqualTypeOf<Kept[] | undefined>();
    expectTypeOf(result.output.annotations![0]!.x).toEqualTypeOf<number | undefined>();
    expectTypeOf(result.output.lead).toEqualTypeOf<Kept | undefined>();
    // What is not a nested block is whole when it is there: an item with an issue is dropped.
    expectTypeOf(result.output.stats).toEqualTypeOf<
      { label: string; value: number }[] | undefined
    >();
    expectTypeOf(result.output.code!.value).toEqualTypeOf<string>();
  }

  // A schema without a nested block fails as before, and one typed by hand does too.
  expectTypeOf<m.InferFailed<typeof TrailCard>>().toEqualTypeOf<
    Partial<m.InferOutput<typeof TrailCard>>
  >();
  expectTypeOf<m.Result<{ a: string }>>().toEqualTypeOf<
    | { success: true; output: { a: string }; issues: []; pending: [] }
    | { success: false; output: { a?: string }; issues: m.Issue[]; pending: string[] }
  >();

  const Notice = m.block(
    "notice",
    m.variant("type", [
      { props: { type: m.picklist(["closed"]) }, fragments: { mark: Mark } },
      { props: { type: m.picklist(["tip"]) }, fragments: { title: m.heading() } },
    ]),
  );
  expectTypeOf<m.InferFailed<typeof Notice>>().toEqualTypeOf<
    { type?: "closed"; mark?: Kept } | { type?: "tip"; title?: string }
  >();
});

test("a shape with no fragments key has a rich text body, and an empty record has none", () => {
  const Note = m.block("note", { props: { tone: m.picklist(["info", "warn"]) } });
  const Bare = m.block("bare", {});
  const Divider = m.block("divider", { props: { label: m.string() }, fragments: {} });
  const Titled = m.block("titled", { fragments: { title: m.heading() } });
  const Notice = m.block(
    "notice",
    m.variant("type", [
      { props: { type: m.picklist(["tip"]) } },
      { props: { type: m.picklist(["closed"]) }, fragments: {} },
    ]),
  );

  expectTypeOf<m.InferOutput<typeof Note>>().toEqualTypeOf<{
    tone: "info" | "warn";
    body: m.RichText;
  }>();
  expectTypeOf<m.InferOutput<typeof Bare>>().toEqualTypeOf<{ body: m.RichText }>();
  expectTypeOf<m.InferInput<typeof Note>>().toEqualTypeOf<{
    tone: "info" | "warn";
    body: m.Nodes;
  }>();
  expectTypeOf<m.InferFailed<typeof Note>>().toEqualTypeOf<{
    tone?: "info" | "warn";
    body?: m.RichText;
  }>();
  expectTypeOf<m.InferOutput<typeof Divider>>().toEqualTypeOf<{ label: string }>();
  expectTypeOf<m.InferOutput<typeof Titled>>().toEqualTypeOf<{ title: string }>();
  expectTypeOf<m.InferOutput<typeof Notice>>().toEqualTypeOf<
    { type: "tip"; body: m.RichText } | { type: "closed" }
  >();
});

test("a loose shape infers the props it names, and no others", () => {
  const Post = m.block("post", { loose: true, props: { title: m.string() }, fragments: {} });
  const Meta = m.frontmatter({ title: m.string() }, { loose: true });

  expectTypeOf<m.InferOutput<typeof Post>>().toEqualTypeOf<{ title: string }>();
  expectTypeOf<m.InferOutput<typeof Meta>>().toEqualTypeOf<{ title: string }>();
  expectTypeOf(Post.loose).toEqualTypeOf<true | undefined>();
  // Strict is the default and has no spelling of its own.
  // @ts-expect-error `loose` is `true` or left out.
  m.block("post", { loose: false });
});

test("a rich text prop is a list of nodes, and a prop of the component", () => {
  const Card = m.block("card", {
    props: { title: m.richText(), note: m.optional(m.richText()) },
    fragments: { body: m.richText() },
  });
  type Output = m.InferOutput<typeof Card>;

  expectTypeOf<Output>().toEqualTypeOf<{ title: m.Nodes; note?: m.Nodes; body: m.RichText }>();
  expectTypeOf<m.InferInput<typeof Card>>().toEqualTypeOf<{
    title: m.Nodes;
    note?: m.Nodes;
    body: m.Nodes;
  }>();
  expectTypeOf(m.frontmatter({ title: m.richText() })).toMatchTypeOf<
    m.BlockSchema<"frontmatter", { title: m.Nodes }>
  >();
});

test("meta fits the pipe of any atom, a block and a shape, and changes no output type", () => {
  const label = m.meta({ title: "Link", widget: "url", order: 2 });
  const Card = m.pipe(
    m.block("card", {
      title: "Card",
      props: {
        href: m.optional(m.pipe(m.string(), m.url(), label)),
        days: m.pipe(m.number(), label),
      },
      fragments: { title: m.pipe(m.heading(), label), stats: m.pipe(m.list(m.text()), label) },
    }),
    m.meta({ icon: "i-lucide-square" }),
  );

  expectTypeOf(label).toMatchTypeOf<m.Action<unknown>>();
  expectTypeOf(label.meta).toEqualTypeOf<m.Meta>();
  expectTypeOf(Card.title).toEqualTypeOf<string | undefined>();
  expectTypeOf<m.InferOutput<typeof Card>>().toEqualTypeOf<{
    href?: string;
    days: number;
    title: string;
    stats: string[];
  }>();
  // @ts-expect-error a title is text
  m.meta({ title: 1 });
});

test("a list of a block schema infers one output of that block per item", () => {
  const Task = m.block("task", {
    props: { checked: m.optional(m.boolean()) },
    fragments: { text: m.paragraph(m.text()), code: m.optional(m.code()) },
  });
  const Checklist = m.block("checklist", { fragments: { tasks: m.list(Task) } });
  type Item = { checked?: boolean; text: string; code?: m.InferOutput<ReturnType<typeof m.code>> };

  expectTypeOf<m.InferOutput<typeof Checklist>>().toEqualTypeOf<{ tasks: Item[] }>();
  expectTypeOf<m.InferFailed<typeof Checklist>>().toEqualTypeOf<{ tasks?: Partial<Item>[] }>();
  expectTypeOf<m.InferInput<typeof Checklist>>().toEqualTypeOf<{ tasks: Item[] }>();
});

test("a block that holds itself takes the type written for it", () => {
  interface Entry {
    label: m.Nodes;
    children?: Entry[];
  }
  const Entry = m.block("entry", {
    fragments: { label: m.paragraph(), children: m.optional(m.list<Entry>("entry")) },
  });

  expectTypeOf<m.InferOutput<typeof Entry>>().toEqualTypeOf<{
    label: m.Nodes;
    children?: Entry[];
  }>();
});

// The core declares Comark's tree itself, since it may not import `comark`. A change of comark's
// types that stops the two from assigning both ways fails here.
test("the node types match Comark's", () => {
  expectTypeOf<Element>().toExtend<ElementNode>();
  expectTypeOf<ElementNode>().toExtend<Element>();
  expectTypeOf<Comment>().toExtend<CommentNode>();
  expectTypeOf<CommentNode>().toExtend<Comment>();
  expectTypeOf<Node>().toExtend<ComarkNode>();
  expectTypeOf<ComarkNode>().toExtend<Node>();
  expectTypeOf<Attrs>().toExtend<ElementNodeAttributes>();
  expectTypeOf<ElementNodeAttributes>().toExtend<Attrs>();
  expectTypeOf<m.Nodes>().toExtend<readonly ComarkNode[]>();
});

test("a rich text is a list of tuples", () => {
  expectTypeOf<m.RichText>().toExtend<readonly Node[]>();
  expectTypeOf<m.Block["children"]>().toEqualTypeOf<Node[]>();
  expectTypeOf<NonNullable<m.Issue["node"]>>().toEqualTypeOf<{ type: m.NodeType; tag: string }>();
});
