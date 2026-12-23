import Seo from "~/lib/seo";

export default function Home() {
  return (
    <>
      <Seo
        title="Philip Hollingsworth | Programmer, writer and game dev"
        description="Personal site of Philip Hollingsworth, a programmer, writer and hobbyist game developer, with his career, projects, blog and agent-built demos."
        path="/"
      />
      <h1>Philip Hollingsworth</h1>
      <p>
        Programmer, writer, and hobbyist game dev.
      </p>
      <p>
        Most code for this site was written by AI, with actual content written by me.
      </p>
      <p>
        More info about my reasoning for this in an upcoming blog post.
      </p>
    </>
  );
}
