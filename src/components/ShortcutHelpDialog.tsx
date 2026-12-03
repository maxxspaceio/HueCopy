import { useEffect, useRef } from "react";
import MaterialIcon from "./MaterialIcon";
import { SHORTCUTS } from "../lib/shortcuts";

interface ShortcutHelpDialogProps {
  open: boolean;
  onClose: () => void;
}

const FOCUSABLE = 'button:not(:disabled), [href], input, [tabindex]:not([tabindex="-1"])';

export default function ShortcutHelpDialog({ open, onClose }: ShortcutHelpDialogProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" || event.key === "?") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const focusables = Array.from(
        dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? [],
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="快捷键帮助"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal shortcut-help" ref={dialogRef}>
        <div className="modal-head">
          <h2>快捷键</h2>
          <button
            ref={closeRef}
            type="button"
            className="icon-close"
            onClick={onClose}
            aria-label="关闭"
          >
            <MaterialIcon name="close" size={18} />
          </button>
        </div>
        <div className="modal-body">
          <span className="form-hint">
            在输入框中输入时快捷键不会触发；按 <kbd className="kbd">?</kbd> 或
            <kbd className="kbd">Esc</kbd> 可随时关闭本面板。
          </span>
          <table className="shortcut-table">
            <thead>
              <tr>
                <th scope="col">快捷键</th>
                <th scope="col">操作</th>
              </tr>
            </thead>
            <tbody>
              {SHORTCUTS.map((item) => (
                <tr key={item.action}>
                  <td>
                    {item.keys.map((key) => (
                      <kbd className="kbd" key={key}>
                        {key}
                      </kbd>
                    ))}
                  </td>
                  <td>{item.action}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn btn-quiet" onClick={onClose}>
            关闭
          </button>
        </div>
      </div>
    </div>
  );
}
