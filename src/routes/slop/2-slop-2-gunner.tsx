import Seo from "~/lib/seo";
import { createSignal, onCleanup, onMount, Show } from "solid-js";

export default function TwoSlopTwoGunner() {
  let host!: HTMLDivElement;
  let panelHost!: HTMLDivElement;
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal("");

  onMount(() => {
    let disposed = false;
    let destroy: (() => void) | undefined;

    // Lazy-load so Babylon.js only ships on this page.
    import("~/demos/2-slop-2-gunner/game")
      .then(({ mountTwoSlopTwoGunner }) => {
        if (!disposed) destroy = mountTwoSlopTwoGunner(host, panelHost);
      })
      .catch(err => {
        console.error(err);
        setError("Could not start the game. WebGL may be unavailable.");
      })
      .finally(() => setLoading(false));

    onCleanup(() => {
      disposed = true;
      destroy?.();
    });
  });

  return (
    <>
      <Seo
        title="2 Slop 2 Gunner | Philip Hollingsworth"
        description="2 Slop 2 Gunner, an isometric shooter built with Babylon.js that puts as many enemies on screen as your computer can handle."
        path="/slop/2-slop-2-gunner"
      />
      <p>
        <a href="/slop">Slop</a>
      </p>
      <h1>2 Slop 2 Gunner</h1>
      <p>
        Isometric shooter built with Babylon.js. The slop came back, and it
        brought everyone. Benchmark mode keeps adding enemies until your
        computer gives up.
      </p>
      <div class="slop-stage" ref={host} tabIndex={0} aria-label="2 Slop 2 Gunner game">
        <Show when={loading()}>
          <p class="slop-status">Loading…</p>
        </Show>
        <Show when={error()}>
          <p class="slop-status">{error()}</p>
        </Show>
      </div>
      <div ref={panelHost} />
    </>
  );
}
