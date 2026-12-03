import { emptyAdjustments } from "../lib/api";
import type { Adjustments } from "../lib/api";
import { DEFAULT_LUT_SIZE } from "../gpu/contract";

/** Everything a single undo step needs to restore. */
export interface EditorSnapshot {
  adjustments: Adjustments;
  strength: number;
  lut: Uint8Array | null;
  lutSize: number;
  refStats: string | null;
  activeLookId: string | null;
  activePresetId: string | null;
}

export interface EditorState extends EditorSnapshot {
  past: EditorSnapshot[];
  future: EditorSnapshot[];
}

export const MAX_HISTORY = 60;

export function neutralAdjustments(): Adjustments {
  return emptyAdjustments();
}

export function cloneAdjustments(adjustments: Adjustments): Adjustments {
  return {
    ...adjustments,
    hsl: adjustments.hsl.map((row) => [...row] as [number, number, number]),
    wheels: adjustments.wheels.map((row) => [...row] as [number, number, number]),
    curves: adjustments.curves.map(
      (row) => [...row] as [number, number, number, number, number],
    ),
  };
}

export function createInitialEditorState(): EditorState {
  return {
    adjustments: neutralAdjustments(),
    strength: 0.75,
    lut: null,
    lutSize: DEFAULT_LUT_SIZE,
    refStats: null,
    activeLookId: null,
    activePresetId: null,
    past: [],
    future: [],
  };
}

function snapshot(state: EditorSnapshot): EditorSnapshot {
  return {
    adjustments: cloneAdjustments(state.adjustments),
    strength: state.strength,
    lut: state.lut ? new Uint8Array(state.lut) : null,
    lutSize: state.lutSize,
    refStats: state.refStats,
    activeLookId: state.activeLookId,
    activePresetId: state.activePresetId,
  };
}

/**
 * A patch can be a plain partial snapshot or a function of the current one.
 * Function patches let handlers avoid capturing `editor` in their dependency
 * arrays, which keeps the global shortcut listener stable.
 */
export type EditorPatch =
  | Partial<EditorSnapshot>
  | ((current: EditorSnapshot) => Partial<EditorSnapshot>);

export type EditorAction =
  /** Start a transaction (pointerdown / keydown) before a series of updates. */
  | { type: "begin" }
  /** Apply a change without recording history (slider onChange). */
  | { type: "update"; patch: EditorPatch }
  /** Record history and apply a change in one step (discrete actions). */
  | { type: "commit"; patch: EditorPatch }
  | { type: "undo" }
  | { type: "redo" }
  | { type: "clearHistory" };

function applyPatch(state: EditorSnapshot, patch: EditorPatch): EditorSnapshot {
  const delta = typeof patch === "function" ? patch(state) : patch;
  return { ...state, ...delta };
}

export function editorReducer(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "begin": {
      const past = [...state.past, snapshot(state)].slice(-MAX_HISTORY);
      return { ...state, past, future: [] };
    }
    case "update":
      return { ...state, ...applyPatch(state, action.patch) };
    case "commit": {
      const past = [...state.past, snapshot(state)].slice(-MAX_HISTORY);
      return { ...state, ...applyPatch(state, action.patch), past, future: [] };
    }
    case "undo": {
      const previous = state.past[state.past.length - 1];
      if (!previous) return state;
      return {
        ...state,
        ...previous,
        past: state.past.slice(0, -1),
        future: [...state.future, snapshot(state)].slice(-MAX_HISTORY),
      };
    }
    case "redo": {
      const next = state.future[state.future.length - 1];
      if (!next) return state;
      return {
        ...state,
        ...next,
        past: [...state.past, snapshot(state)].slice(-MAX_HISTORY),
        future: state.future.slice(0, -1),
      };
    }
    case "clearHistory":
      return { ...state, past: [], future: [] };
    default:
      return state;
  }
}
