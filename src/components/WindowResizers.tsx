import { getCurrentWindow } from "@tauri-apps/api/window";

type ResizeDirection =
  | "East"
  | "North"
  | "NorthEast"
  | "NorthWest"
  | "South"
  | "SouthEast"
  | "SouthWest"
  | "West";

const HANDLES: Array<{ direction: ResizeDirection; className: string }> = [
  { direction: "North", className: "resize-n" },
  { direction: "South", className: "resize-s" },
  { direction: "East", className: "resize-e" },
  { direction: "West", className: "resize-w" },
  { direction: "NorthEast", className: "resize-ne" },
  { direction: "NorthWest", className: "resize-nw" },
  { direction: "SouthEast", className: "resize-se" },
  { direction: "SouthWest", className: "resize-sw" },
];

export default function WindowResizers() {
  return (
    <>
      {HANDLES.map((handle) => (
        <div
          key={handle.direction}
          className={`resize-handle ${handle.className}`}
          onPointerDown={(event) => {
            event.preventDefault();
            void getCurrentWindow().startResizeDragging(handle.direction);
          }}
        />
      ))}
    </>
  );
}
