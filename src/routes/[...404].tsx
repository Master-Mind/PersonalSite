import { A } from "@solidjs/router";
import Seo from "~/lib/seo";

// The site is static: Cloudflare Pages serves dist/404.html with a 404 status
// for unknown paths, so this page sets no status code of its own (a 404 status
// here would stop the build from prerendering it).
export default function NotFound() {
  return (
    <>
      <Seo
        title="Page not found | Philip Hollingsworth"
        description="That page doesn't exist."
        noindex
      />
      <h1>Page Not Found</h1>
      <p>
        That page doesn't exist. <A href="/">Go home</A>.
      </p>
    </>
  );
}
