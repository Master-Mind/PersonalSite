import { Title } from "@solidjs/meta";
import { For } from "solid-js";
import { slopDemos } from "~/data/slop";

export default function Slop() {
  return (
    <>
      <Title>PH - Slop</Title>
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
