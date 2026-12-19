// Loads the Rive runtime and the two parsley files once, for every leaf and
// vine on the Journey. The runtime is imported on first use, so only the
// Journey pays for it, and its wasm is served from this origin (the default
// is a CDN, which the CSP and the offline app would both refuse).
import { useEffect, useState } from "react";
import type { Rive, RiveFile } from "@rive-app/canvas";
import wasmUrl from "@rive-app/canvas/rive.wasm?url";
import leafUrl from "../../../assets/rive/parsley_leaf.riv?url";
import vineUrl from "../../../assets/rive/parsley_vine.riv?url";

export type RiveModule = typeof import("@rive-app/canvas");

export interface ParsleyFile {
  file: RiveFile;
  /** The artboard's first state machine, which Android plays by default and the web runtime has to be told. */
  stateMachine: string;
}

export interface ParsleyFiles {
  rive: RiveModule;
  leaf: ParsleyFile;
  vine: ParsleyFile;
}

/** Ready, still loading, or failed (draw the static stand-in). */
export type ParsleyState = ParsleyFiles | "loading" | "failed";

let loading: Promise<ParsleyFiles | null> | null = null;
let loaded: ParsleyFiles | null | undefined;

function load(): Promise<ParsleyFiles | null> {
  loading ??= (async () => {
    try {
      const rive = await import("@rive-app/canvas");
      rive.RuntimeLoader.setWasmUrl(wasmUrl);
      rive.RuntimeLoader.setWasmFallbackUrl(null);
      const open = async (src: string): Promise<ParsleyFile> => {
        const file = new rive.RiveFile({ src, enableRiveAssetCDN: false });
        await file.init();
        // Held for the page's life: the file is freed once its last user lets go, and leaves come and go as the road scrolls.
        file.getInstance();
        return { file, stateMachine: await firstStateMachine(rive, file) };
      };
      const [leaf, vine] = await Promise.all([open(leafUrl), open(vineUrl)]);
      return { rive, leaf, vine };
    } catch (error) {
      console.warn("Parsley art fell back to flat shapes:", error);
      return null;
    }
  })().then((files) => (loaded = files));
  return loading;
}

/** Read from a paused instance on a canvas that is never shown. */
function firstStateMachine(rive: RiveModule, file: RiveFile): Promise<string> {
  return new Promise((resolve, reject) => {
    const probe: Rive = new rive.Rive({
      canvas: document.createElement("canvas"),
      riveFile: file,
      autoplay: false,
      onLoad: () => {
        const name = probe.stateMachineNames[0];
        probe.cleanup();
        if (name) resolve(name);
        else reject(new Error("The parsley file has no state machine"));
      },
      onLoadError: () => reject(new Error("The parsley file did not load")),
    });
  });
}

export function useParsleyFiles(): ParsleyState {
  const [state, setState] = useState<ParsleyState>(() => (loaded === undefined ? "loading" : (loaded ?? "failed")));
  useEffect(() => {
    if (state !== "loading") return;
    let live = true;
    void load().then((files) => live && setState(files ?? "failed"));
    return () => {
      live = false;
    };
  }, [state]);
  return state;
}

interface StateMachineHandle {
  advanceAndApply(seconds: number): unknown;
}

/**
 * The instance's state machines. The web runtime has no public way to step a
 * state machine, which skipping a change to its end needs (Android's
 * `skipToEnd`); this reaches into it, and an empty list means the change just
 * plays instead.
 */
function machinesOf(rive: Rive): StateMachineHandle[] {
  const machines = (rive as unknown as { animator?: { stateMachines?: unknown } }).animator?.stateMachines;
  return Array.isArray(machines) && machines.every((m) => typeof m?.advanceAndApply === "function") ? machines : [];
}

/** A view made already playing has to reach its idle state before a trigger means anything. */
export function settle(rive: Rive) {
  for (const machine of machinesOf(rive)) machine.advanceAndApply(0);
}

/** Past the change and into the looping state after it: the step into that state needs an advance of its own. */
export function skipToEnd(rive: Rive) {
  for (const machine of machinesOf(rive)) {
    machine.advanceAndApply(0);
    for (let i = 0; i < 3; i++) machine.advanceAndApply(5);
  }
  rive.drawFrame();
}
