import {
  loadResults,
  saveResults,
  type BenchmarkReport,
  type Results,
  type Version,
} from "~/demos/2-slop-2-gunner/results";
import { loadSoundSetting, setSound } from "~/demos/2-slop-2-gunner/sound";
import { creditsFor } from "~/lib/credits";
import Seo from "~/lib/seo";
import { createSignal, For, onCleanup, onMount, Show } from "solid-js";
import "./2-slop-2-gunner.css";

const VERSIONS: { id: Version; label: string; name: string }[] = [
  { id: "js", label: "JavaScript", name: "JavaScript" },
  { id: "rust", label: "Rust (6 MB download)", name: "Rust (WebAssembly)" },
];

// Lazy-load, so each engine only ships to people who pick that version.
const mounts = {
  js: async () => {
    const [{ mountTwoSlopTwoGunner }, { loadArt }] = await Promise.all([
      import("~/demos/2-slop-2-gunner/game"),
      import("~/demos/2-slop-2-gunner/sprites"),
    ]);
    const art = await loadArt();
    return (
      host: HTMLElement,
      panelHost: HTMLElement,
      onBenchmark: (report: BenchmarkReport) => void,
    ) => mountTwoSlopTwoGunner(host, panelHost, onBenchmark, art);
  },
  rust: () => import("~/demos/2-slop-2-gunner/rust").then(m => m.mountRustVersion),
};

const whole = (n: number) => n.toLocaleString("en-US");

export default function TwoSlopTwoGunner() {
  let host!: HTMLDivElement;
  let panelHost!: HTMLDivElement;
  const [version, setVersion] = createSignal<Version>("js");
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal("");
  const [results, setResults] = createSignal<Results>({});
  const [sound, setSoundShown] = createSignal(true);

  let destroy: (() => void) | undefined;
  // Goes up with every start, so a slow one can tell that it was replaced.
  let starts = 0;

  function stop() {
    starts++;
    destroy?.();
    destroy = undefined;
  }

  function start(next: Version) {
    stop();
    const mine = starts;
    setVersion(next);
    setError("");
    setLoading(true);
    const record = (report: BenchmarkReport) => {
      const updated = { ...results(), [next]: report };
      setResults(updated);
      saveResults(updated);
    };
    mounts[next]()
      .then(mount => {
        if (mine === starts) destroy = mount(host, panelHost, record);
      })
      .catch(err => {
        console.error(err);
        if (mine === starts) setError("Could not start the game. WebGL may be unavailable.");
      })
      .finally(() => mine === starts && setLoading(false));
  }

  function pick(next: Version) {
    // Kept in the address, so a link can open either version.
    history.replaceState(history.state, "", next === "rust" ? "#rust" : location.pathname);
    start(next);
  }

  onMount(() => {
    setResults(loadResults());
    setSoundShown(loadSoundSetting());
    start(location.hash === "#rust" ? "rust" : "js");
  });
  onCleanup(stop);

  return (
    <>
      <Seo
        title="2 Slop 2 Gunner | Philip Hollingsworth"
        description="2 Slop 2 Gunner, an isometric shooter that puts as many enemies on screen as your computer can handle. Built twice, with Babylon.js and with Rust and Bevy, to compare their speed."
        path="/slop/2-slop-2-gunner"
      />
      <p>
        <a href="/slop">Slop</a>
      </p>
      <h1>2 Slop 2 Gunner</h1>
      <p>
        Isometric shooter. The slop came back, and it brought everyone.
        Benchmark mode keeps adding enemies until your computer gives up. The
        same game was built twice, in JavaScript with Babylon.js and in Rust
        with Bevy, so you can see which one holds out longer.
      </p>
      <div class="game-options">
        <fieldset class="versions">
          <legend>Version</legend>
          <For each={VERSIONS}>
            {({ id, label }) => (
              <label>
                <input
                  type="radio"
                  name="version"
                  value={id}
                  checked={version() === id}
                  onChange={() => pick(id)}
                />
                {label}
              </label>
            )}
          </For>
        </fieldset>
        <label>
          <input
            type="checkbox"
            checked={sound()}
            onChange={event => {
              setSoundShown(event.currentTarget.checked);
              setSound(event.currentTarget.checked);
            }}
          />
          Sound
        </label>
      </div>
      <div class="slop-stage" ref={host} tabIndex={0} aria-label="2 Slop 2 Gunner game">
        <Show when={loading()}>
          <p class="slop-status">Loading…</p>
        </Show>
        <Show when={error()}>
          <p class="slop-status">{error()}</p>
        </Show>
      </div>
      <div ref={panelHost} />
      <Show when={results().js || results().rust}>
        <h2>Benchmark results</h2>
        <div class="results-scroll">
          <table class="results">
            <thead>
              <tr>
                <th scope="col">Version</th>
                <th scope="col">Enemies</th>
                <th scope="col">On screen</th>
                <th scope="col">Game logic</th>
                <th scope="col">Engine and drawing</th>
              </tr>
            </thead>
            <tbody>
              <For each={VERSIONS}>
                {({ id, name }) => (
                  <Show
                    when={results()[id]}
                    fallback={
                      <tr>
                        <th scope="row">{name}</th>
                        <td colSpan={4}>Not run yet</td>
                      </tr>
                    }
                  >
                    {result => (
                      <tr>
                        <th scope="row">
                          {name}
                          <small>
                            {result().width} × {result().height}
                            {result().tuned ? ", changed settings" : ""}
                          </small>
                        </th>
                        <td>{whole(result().total)}</td>
                        <td>{whole(result().onScreen)}</td>
                        <td>{result().rulesMs.toFixed(1)} ms</td>
                        <td>{result().drawingMs.toFixed(1)} ms</td>
                      </tr>
                    )}
                  </Show>
                )}
              </For>
            </tbody>
          </table>
        </div>
        <p class="results-note">
          The last run of each version in this browser. Times are per frame, at
          the end of the run. For a fair comparison, run both at the same size.
        </p>
      </Show>
      <h2>Credits</h2>
      <ul class="credits">
        <For each={creditsFor("2-slop-2-gunner")}>
          {({ what, author, source, license, licenseUrl }) => (
            <li>
              {what} by <a href={source}>{author}</a>, <a href={licenseUrl}>{license}</a>
            </li>
          )}
        </For>
      </ul>
    </>
  );
}
