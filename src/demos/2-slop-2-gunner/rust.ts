import "./rust.css";
import type { BenchmarkReport } from "./results";
import { playSounds, wakeOnInput } from "./sound";
import { mountTuner } from "./tuner";
import { loadSaved, rulesChanged, toJson } from "./tuning-store";

const PAGE = "/2-slop-2-gunner-rust/index.html";

/**
 * Mounts the Rust version into `host`, with the same tuning panel as the
 * JavaScript one. It runs in an iframe, because removing that is the only way
 * to stop a Bevy app. Returns a cleanup function.
 */
export function mountRustVersion(
  host: HTMLElement,
  panelHost: HTMLElement,
  onBenchmark: (report: BenchmarkReport) => void,
): () => void {
  loadSaved();
  const frame = document.createElement("iframe");
  frame.className = "s2g-frame";
  frame.title = "2 Slop 2 Gunner, Rust version";
  frame.allow = "fullscreen";
  frame.src = PAGE;
  host.appendChild(frame);

  const send = (message: object) => frame.contentWindow?.postMessage(message, location.origin);
  const sendTuning = () => send({ type: "slop-tuning", json: toJson(), changed: rulesChanged() });

  const listeners = new AbortController();
  frame.addEventListener("load", () => wakeOnInput(frame.contentWindow!, listeners.signal));

  function receive({ source, origin, data }: MessageEvent) {
    if (source !== frame.contentWindow || origin !== location.origin) return;
    if (data?.type === "slop-ready") sendTuning();
    if (data?.type === "slop-sounds") playSounds(data.counts);
    if (data?.type === "slop-benchmark") onBenchmark(data.result);
  }
  window.addEventListener("message", receive);

  const unmountTuner = mountTuner(panelHost, () => send({ type: "slop-pause" }), sendTuning);

  return () => {
    unmountTuner();
    listeners.abort();
    window.removeEventListener("message", receive);
    frame.remove();
  };
}
