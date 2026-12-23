import Seo from "~/lib/seo";
import { createSignal, onCleanup, onMount, Show } from "solid-js";

export default function SlopGunner() {
  let host!: HTMLDivElement;
  const [loading, setLoading] = createSignal(true);
  const [error, setError] = createSignal("");

  onMount(() => {
    let disposed = false;
    let destroy: (() => void) | undefined;

    // Lazy-load so pixi.js only ships on this page.
    import("~/demos/slop-gunner/game")
      .then(({ mountSlopGunner }) => mountSlopGunner(host))
      .then(cleanup => {
        if (disposed) cleanup();
        else destroy = cleanup;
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
        title="Slop Gunner | Philip Hollingsworth"
        description="Slop Gunner, a top-down arena shooter built with PixiJS. Shapes chase you. Shoot the shapes."
        path="/slop/slop-gunner"
      />
      <p>
        <a href="/slop">Slop</a>
      </p>
      <h1>Slop Gunner</h1>
      <p>
        Top-down arena shooter built with PixiJS. Shapes chase you. Shoot the
        shapes.
      </p>
      <div class="slop-stage" ref={host} tabIndex={0} aria-label="Slop Gunner game">
        <Show when={loading()}>
          <p class="slop-status">Loading…</p>
        </Show>
        <Show when={error()}>
          <p class="slop-status">{error()}</p>
        </Show>
      </div>
    </>
  );
}
