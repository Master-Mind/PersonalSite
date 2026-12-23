import { Link, Meta, Title } from "@solidjs/meta";
import { Show } from "solid-js";

/** The one domain search engines should index. */
export const SITE_URL = "https://philiphollingsworth.com";
export const SITE_NAME = "Philip Hollingsworth";

/**
 * Canonical URL for a site path. Cloudflare Pages serves `foo/index.html`
 * at `/foo/` (and redirects `/foo` there), so pages get a trailing slash.
 */
export function canonicalUrl(path: string) {
  const [pathname, query] = path.split("?");
  const withSlash = pathname.endsWith("/") ? pathname : `${pathname}/`;
  return `${SITE_URL}${withSlash}${query ? `?${query}` : ""}`;
}

/** Page title, description and canonical link for one page. */
export default function Seo(props: {
  title: string;
  description: string;
  /** Site path such as "/career". Leave out for pages that shouldn't be indexed. */
  path?: string;
  noindex?: boolean;
}) {
  return (
    <>
      <Title>{props.title}</Title>
      <Meta name="description" content={props.description} />
      <Show when={props.path !== undefined && !props.noindex}>
        <Link rel="canonical" href={canonicalUrl(props.path!)} />
      </Show>
      <Show when={props.noindex}>
        <Meta name="robots" content="noindex" />
      </Show>
    </>
  );
}
