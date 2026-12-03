import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import MaterialIcon from "./MaterialIcon";

export type DrawerSide = "left" | "right";

export interface WorkspaceDrawerApi {
  openRail: DrawerSide | null;
  toggleRail: (side: DrawerSide) => void;
  closeRail: () => void;
}

/** Matches the breakpoint where rails stop being static grid columns. */
const WIDE_QUERY = "(min-width: 1121px)";

/**
 * Small screens turn the side rails into overlay drawers. One rail can be open
 * at a time; the hook drops that state again as soon as the viewport is wide
 * enough for the static layout, so no stale drawer survives a window resize.
 */
export function useWorkspaceDrawer(): WorkspaceDrawerApi {
  const [openRail, setOpenRail] = useState<DrawerSide | null>(null);
  const openRailRef = useRef<DrawerSide | null>(null);
  openRailRef.current = openRail;

  const closeRail = useCallback(() => setOpenRail(null), []);
  const toggleRail = useCallback((side: DrawerSide) => {
    setOpenRail((current) => (current === side ? null : side));
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || openRailRef.current === null) return;
      // A modal dialog owns Escape while it is on screen.
      if (document.querySelector('[role="dialog"][aria-modal="true"]')) return;
      // Capture phase: closing the drawer must not also bubble into the global
      // shortcut handler (which would, for example, leave the color workspace).
      event.stopPropagation();
      setOpenRail(null);
    };
    const wide = window.matchMedia(WIDE_QUERY);
    const onWide = () => {
      if (wide.matches) setOpenRail(null);
    };
    window.addEventListener("keydown", onKeyDown, true);
    wide.addEventListener("change", onWide);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      wide.removeEventListener("change", onWide);
    };
  }, []);

  return { openRail, toggleRail, closeRail };
}

interface DrawerToggleProps {
  side: DrawerSide;
  label: string;
  icon: string;
  railId: string;
  open: boolean;
  onToggle: (side: DrawerSide) => void;
}

/** The always-reachable entry point for a collapsed rail (hidden on wide screens). */
export function DrawerToggle({
  side,
  label,
  icon,
  railId,
  open,
  onToggle,
}: DrawerToggleProps) {
  return (
    <button
      type="button"
      className={`drawer-toggle btn-pill ${open ? "is-active" : ""}`}
      aria-expanded={open}
      aria-controls={railId}
      title={label}
      onClick={() => onToggle(side)}
    >
      <MaterialIcon name={icon} size={15} />
      <span className="drawer-toggle-label">{label}</span>
    </button>
  );
}

/** A slim bar at the top of each workspace holding the drawer toggles. */
export function DrawerControls({ children }: { children: ReactNode }) {
  return <div className="drawer-controls">{children}</div>;
}

/** Click-to-dismiss layer; keyboard users close with Escape or the in-rail button. */
export function DrawerScrim({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <button
      type="button"
      className={`drawer-scrim ${open ? "is-open" : ""}`}
      aria-label="关闭侧栏"
      aria-hidden={!open}
      tabIndex={-1}
      onClick={onClose}
    />
  );
}

/** Close affordance rendered inside the drawer itself. */
export function DrawerCloseButton({ label, onClose }: { label: string; onClose: () => void }) {
  return (
    <button
      type="button"
      className="drawer-close btn-icon"
      aria-label={`关闭${label}`}
      title={`关闭${label}`}
      onClick={onClose}
    >
      <MaterialIcon name="close" size={16} />
    </button>
  );
}
