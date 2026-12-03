import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import MaterialIcon from "./MaterialIcon";

interface SaveLookDialogProps {
  open: boolean;
  initialName: string;
  onClose: () => void;
  onSubmit: (name: string) => Promise<boolean>;
}

export default function SaveLookDialog({
  open,
  initialName,
  onClose,
  onSubmit,
}: SaveLookDialogProps) {
  const [name, setName] = useState(initialName);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setName(initialName);
    setError(null);
    setSaving(false);
    const timer = window.setTimeout(() => inputRef.current?.select(), 30);
    return () => window.clearTimeout(timer);
  }, [open, initialName]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !saving) onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, saving, onClose]);

  if (!open) return null;

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      setError("请输入 Look 名称");
      return;
    }
    setSaving(true);
    setError(null);
    const ok = await onSubmit(trimmed);
    setSaving(false);
    if (ok) onClose();
    else setError("保存失败，请稍后重试");
  };

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="保存 Look"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving) onClose();
      }}
    >
      <form className="modal is-narrow" onSubmit={(event) => void handleSubmit(event)}>
        <div className="modal-head">
          <h2>保存当前 Look</h2>
          <button
            type="button"
            className="icon-close"
            onClick={onClose}
            aria-label="关闭"
            disabled={saving}
          >
            <MaterialIcon name="close" size={18} />
          </button>
        </div>
        <div className="modal-body">
          <div className="form-field">
            <span className="form-label">Look 名称</span>
            <input
              ref={inputRef}
              className="text-input"
              value={name}
              maxLength={48}
              onChange={(event) => setName(event.target.value)}
              aria-label="Look 名称"
            />
            <span className="form-hint">
              将参考图统计、LUT 强度与当前全部调色参数保存到预设配方库。
            </span>
            {error && (
              <span className="form-hint" style={{ color: "var(--error)" }}>
                {error}
              </span>
            )}
          </div>
        </div>
        <div className="modal-foot">
          <button type="button" className="btn btn-quiet" onClick={onClose} disabled={saving}>
            取消
          </button>
          <button type="submit" className="btn btn-primary" disabled={saving || !name.trim()}>
            {saving ? "正在保存…" : "保存 Look"}
          </button>
        </div>
      </form>
    </div>
  );
}
