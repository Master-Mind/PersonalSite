import Seo from "~/lib/seo";
import { useSearchParams } from "@solidjs/router";
import { For, Show } from "solid-js";

const rawPosts = import.meta.glob("../articles/blogs/*.html", {
  eager: true,
  query: "?raw",
  import: "default",
}) as Record<string, string>;

function metaContent(html: string, name: string) {
  const tag = html.match(
    new RegExp(`<meta\\b[^>]*\\bname=["']${name}["'][^>]*>`, "i"),
  )?.[0];
  return tag?.match(/\bcontent=["']([^"']*)["']/i)?.[1] ?? "";
}

function readMeta(html: string) {
  const title = html.match(/<title>([^<]*)<\/title>/i)?.[1]?.trim() ?? "";
  const body = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1]?.trim() ?? "";
  return { title, updated: metaContent(html, "changed"), body };
}

function parseUpdated(value: string) {
  if (!value) return null;
  const normalized = value.replace(/(\.\d{3})\d+/, "$1");
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

const posts = Object.entries(rawPosts)
  .map(([path, html]) => {
    const file = path.split("/").pop() ?? path;
    const { title, updated, body } = readMeta(html);
    const date = parseUpdated(updated);
    return {
      slug: file.replace(/\.html$/, ""),
      title: title || file,
      body,
      updated: date?.toISOString() ?? updated,
      updatedLabel: date
        ? date.toLocaleDateString(undefined, {
            year: "numeric",
            month: "short",
            day: "numeric",
          })
        : updated,
      sortKey: date?.getTime() ?? 0,
    };
  })
  .sort((a, b) => b.sortKey - a.sortKey);

function BlogList() {
  return (
    <ul class="blog-list">
      <For each={posts}>
        {(post) => (
          <li>
            <a href={`/blog?post=${post.slug}`}>{post.title}</a>
            <time datetime={post.updated}>{post.updatedLabel}</time>
          </li>
        )}
      </For>
    </ul>
  );
}

export default function Blog() {
  const [params] = useSearchParams();
  const post = () => {
    const slug = Array.isArray(params.post) ? params.post[0] : params.post;
    return posts.find((entry) => entry.slug === slug);
  };

  return (
    <>
      <Seo
        title={post() ? `${post()!.title} | Philip Hollingsworth` : "Blog | Philip Hollingsworth"}
        description={
          post()
            ? `${post()!.title}, a blog post by Philip Hollingsworth.`
            : "Blog posts by Philip Hollingsworth."
        }
        path={post() ? `/blog?post=${post()!.slug}` : "/blog"}
      />
      <Show
        when={post()}
        fallback={
          <>
            <h1>Blog</h1>
            <BlogList />
          </>
        }
      >
        {(entry) => (
          <article class="blog-article">
            <p>
              <a href="/blog">Blog</a>
            </p>
            <h1>{entry().title}</h1>
            <time datetime={entry().updated}>{entry().updatedLabel}</time>
            <div innerHTML={entry().body} />
          </article>
        )}
      </Show>
    </>
  );
}
