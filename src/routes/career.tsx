import Seo from "~/lib/seo";
import { For, Show } from "solid-js";
import {
  education,
  headline,
  intro,
  otherExperience,
  primaryExperience,
  skills,
} from "~/data/career";
import type { Entry } from "~/data/types";

function CareerEntry(props: { entry: Entry }) {
  const e = () => props.entry;
  return (
    <article class="career-entry">
      <header class="career-entry-head">
        <div>
          <h3>{e().title}</h3>
          <Show when={e().org}>
            <span class="career-org">
              {e().org}
              <Show when={e().note}>
                <span class="career-note"> · {e().note}</span>
              </Show>
            </span>
          </Show>
        </div>
        <Show when={e().dates}>
          <span class="career-dates">{e().dates}</span>
        </Show>
      </header>
      <For each={e().details}>{(line) => <p class="career-detail">{line}</p>}</For>
      <Show when={e().bullets.length}>
        <ul class="career-bullets">
          <For each={e().bullets}>{(b) => <li>{b}</li>}</For>
        </ul>
      </Show>
    </article>
  );
}

export default function Career() {
  return (
    <>
      <Seo
        title="Career | Philip Hollingsworth"
        description="Experience, skills and education of Philip Hollingsworth, a tools and infrastructure engineer with a background in game development."
        path="/career"
      />
      <h1>Career</h1>
      <p class="career-headline">{headline.join(" · ")}</p>
      <p>{intro}</p>

      <h2>Experience</h2>
      <For each={primaryExperience}>{(entry) => <CareerEntry entry={entry} />}</For>

      <h2>Skills</h2>
      <dl class="career-skills">
        <For each={skills}>
          {(group) => (
            <>
              <dt>{group.name}</dt>
              <dd>
                <ul class="career-tags">
                  <For each={group.items}>
                    {(item) => (
                      <li classList={{ familiar: item.level === "Familiar" }}>
                        {item.name}
                        <Show when={item.level && item.level !== "Familiar"}>
                          <span class="career-level"> · {item.level}</span>
                        </Show>
                      </li>
                    )}
                  </For>
                </ul>
              </dd>
            </>
          )}
        </For>
      </dl>
      <p class="career-legend">
        <span class="career-tags-sample familiar">Faded</span> = familiar
      </p>

      <h2>Education</h2>
      <For each={education}>{(entry) => <CareerEntry entry={entry} />}</For>

      <h2>More</h2>
      <For each={otherExperience}>
        {(group) => (
          <details class="career-more">
            <summary>
              {group.name} <span class="career-count">({group.entries.length})</span>
            </summary>
            <For each={group.entries}>{(entry) => <CareerEntry entry={entry} />}</For>
          </details>
        )}
      </For>
    </>
  );
}
