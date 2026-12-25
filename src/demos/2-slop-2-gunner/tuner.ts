import { waveSize } from "./config";
import { previewSound, type SoundId } from "./sound";
import { GROUPS, type Field } from "./tuning-fields";
import {
  anyChanged,
  eachField,
  getOriginal,
  getValue,
  isChanged,
  resetAll,
  save,
  SAVES_TO_FILE,
  setValue,
  toJson,
} from "./tuning-store";
import "./tuner.css";

const SAVE_DELAY = 300;

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  parent: HTMLElement,
  text = "",
) {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  parent.appendChild(node);
  return node;
}

/**
 * Mounts the tuning panel. Changes reach the game on its next frame.
 * `onUse` runs when the panel is touched, `onChange` after a value changes.
 */
export function mountTuner(host: HTMLElement, onUse: () => void, onChange: () => void) {
  const panel = el("details", "tuner", host);
  el("summary", "tuner-summary", panel, "Tune the game");
  const body = el("div", "tuner-body", panel);
  el(
    "p",
    "tuner-note",
    body,
    SAVES_TO_FILE
      ? "Changes apply right away and are written to tuning.json, ready to commit."
      : "Changes apply right away and are saved in this browser only. " +
          "Copy the JSON to paste into tuning.json and make them permanent.",
  );
  const bar = el("div", "tuner-bar", body);
  const copy = el("button", "tuner-button", bar, "Copy JSON");
  const reset = el(
    "button",
    "tuner-button",
    bar,
    SAVES_TO_FILE ? "Undo since page load" : "Reset to defaults",
  );
  copy.type = "button";
  reset.type = "button";
  const status = el("span", "tuner-status", bar);
  status.setAttribute("role", "status");

  // ---- Saving ------------------------------------------------------------
  let timer: ReturnType<typeof setTimeout> | undefined;
  let queue = Promise.resolve();

  function saveNow() {
    if (timer === undefined) return;
    clearTimeout(timer);
    timer = undefined;
    // One at a time, so an older save can't land after a newer one.
    queue = queue
      .then(save)
      .then(() => {
        status.textContent = SAVES_TO_FILE ? "Saved to tuning.json" : "Saved in this browser";
      })
      .catch(error => {
        status.textContent = `Not saved: ${error instanceof Error ? error.message : error}`;
      });
  }

  function changed() {
    refresh();
    onChange();
    clearTimeout(timer);
    timer = setTimeout(saveNow, SAVE_DELAY);
  }

  // ---- Fields ------------------------------------------------------------
  const refreshers: (() => void)[] = [];

  function addField(parent: HTMLElement, group: string, key: string, field: Field) {
    const id = `tune-${group}-${key}`;
    const row = el("div", "tuner-field", parent);
    const label = el("label", "tuner-label", row, field.label);
    label.htmlFor = id;
    const undo = el("button", "tuner-undo", row, "Undo");
    undo.type = "button";
    undo.setAttribute("aria-label", `Undo ${field.label}`);
    const number = el("input", "tuner-number", row);
    number.type = "number";
    number.id = id;
    el("span", "tuner-unit", row, field.unit ?? "");
    const slider = el("input", "tuner-slider", row);
    slider.type = "range";
    slider.setAttribute("aria-label", field.label);
    for (const input of [number, slider]) {
      input.min = String(field.min);
      input.max = String(field.max);
      input.step = String(field.step);
    }

    slider.addEventListener("input", () => {
      setValue(group, key, slider.valueAsNumber);
      changed();
    });
    // On "change", not "input", so half-typed numbers aren't applied.
    number.addEventListener("change", () => {
      if (Number.isFinite(number.valueAsNumber)) setValue(group, key, number.valueAsNumber);
      changed();
    });
    if (group === "sounds") {
      row.classList.add("tuner-sound");
      const listen = () => {
        // The volume of everything is easiest to judge by the loudest one.
        const heard = previewSound(key === "all" ? "explosion" : (key as SoundId));
        if (!heard) status.textContent = "Turn on Sound above the game to hear it";
      };
      const play = el("button", "tuner-undo", row, "Play");
      play.type = "button";
      play.setAttribute("aria-label", `Play ${field.label}`);
      row.insertBefore(play, undo);
      play.addEventListener("click", listen);
      // "change" comes once, when the slider is let go.
      for (const input of [slider, number]) input.addEventListener("change", listen);
    }
    undo.addEventListener("click", () => {
      setValue(group, key, getOriginal(group, key));
      changed();
      number.focus();
    });

    refreshers.push(() => {
      const value = String(getValue(group, key));
      if (number.value !== value) number.value = value;
      if (slider.value !== value) slider.value = value;
      undo.hidden = !isChanged(group, key);
    });
  }

  const sections = new Map<string, HTMLElement>();
  for (const [group, { title }] of Object.entries(GROUPS)) {
    const section = el("details", "tuner-group", body);
    section.open = group === "waves";
    el("summary", "tuner-group-title", section, title);
    sections.set(group, el("div", "tuner-fields", section));
  }
  eachField((group, key, field) => addField(sections.get(group)!, group, key, field));

  const preview = el("p", "tuner-note", sections.get("waves")!);
  refreshers.push(() => {
    const sizes = [1, 5, 10, 15].map(n => `wave ${n}: ${waveSize(n).toLocaleString("en-US")}`);
    preview.textContent = `Enemies in ${sizes.join(", ")}`;
  });

  function refresh() {
    for (const run of refreshers) run();
    reset.disabled = !anyChanged();
  }

  reset.addEventListener("click", () => {
    resetAll();
    changed();
  });
  copy.addEventListener("click", async () => {
    try {
      await navigator.clipboard.writeText(toJson());
      status.textContent = "Copied";
    } catch {
      status.textContent = "Couldn't copy";
    }
  });
  panel.addEventListener("pointerdown", onUse);
  panel.addEventListener("focusin", onUse);
  window.addEventListener("pagehide", saveNow);

  refresh();

  return () => {
    saveNow();
    window.removeEventListener("pagehide", saveNow);
    panel.remove();
  };
}
