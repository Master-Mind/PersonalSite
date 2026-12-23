import Seo from "~/lib/seo";
import { For } from "solid-js";
import { slopDemos } from "~/data/slop";

export default function Slop() {
  return (
    <>
      <Seo
        title="Slop: agent-built demos | Philip Hollingsworth"
        description="Demos built with agentic coding tools by Philip Hollingsworth, mostly generated and lightly steered."
        path="/slop"
      />
      <h1>Slop</h1>
      <p>
        Demos built with agentic coding tools. Mostly generated, lightly
        steered.
      </p>
      <ul class="slop-list">
        <For each={slopDemos}>
          {demo => (
            <li>
              <a href={`/slop/${demo.slug}`}>{demo.title}</a>
              <p>{demo.description}</p>
              <ul class="career-tags">
                <For each={demo.tags}>{tag => <li>{tag}</li>}</For>
              </ul>
            </li>
          )}
        </For>
      </ul>
    </>
  );
}
