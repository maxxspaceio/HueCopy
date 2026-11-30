import { useEffect, useMemo, useState } from "react";
import type { LookItem } from "../lib/api";
import {
  BookmarkIcon,
  CheckIcon,
  ImageIcon,
  PencilIcon,
  TrashIcon,
  XIcon,
} from "./Icons";

interface LookPanelProps {
  looks: LookItem[];
  activeLookId: string | null;
  canSave: boolean;
  canApply: boolean;
  canCover: boolean;
  disabled: boolean;
  onSave: (name: string) => Promise<boolean>;
  onApply: (look: LookItem) => void;
  onUpdate: (
    look: LookItem,
    name: string,
    album: string,
    clearCover: boolean,
  ) => void;
  onUsePhotoCover: (look: LookItem) => void;
  onDelete: (look: LookItem) => void;
}

interface LookGroup {
  album: string;
  items: LookItem[];
}

export default function LookPanel({
  looks,
  activeLookId,
  canSave,
  canApply,
  canCover,
  disabled,
  onSave,
  onApply,
  onUpdate,
  onUsePhotoCover,
  onDelete,
}: LookPanelProps) {
  const [name, setName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editAlbum, setEditAlbum] = useState("");
  const [editClearCover, setEditClearCover] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [albumFilter, setAlbumFilter] = useState<string | null>(null);

  const groups = useMemo<LookGroup[]>(() => {
    const byAlbum = new Map<string, LookItem[]>();
    for (const look of looks) {
      const key = look.album.trim();
      const bucket = byAlbum.get(key);
      if (bucket) {
        bucket.push(look);
      } else {
        byAlbum.set(key, [look]);
      }
    }
    const named = [...byAlbum.keys()]
      .filter((key) => key !== "")
      .sort((a, b) => a.localeCompare(b, "zh-Hans-CN"));
    if (byAlbum.has("")) named.push("");
    return named.map((album) => ({ album, items: byAlbum.get(album) ?? [] }));
  }, [looks]);

  const albumNames = useMemo(
    () => groups.map((group) => group.album).filter((album) => album !== ""),
    [groups],
  );

  useEffect(() => {
    setConfirmingId(null);
  }, [looks.length]);

  useEffect(() => {
    if (albumFilter === null) return;
    if (!looks.some((look) => look.album.trim() === albumFilter)) {
      setAlbumFilter(null);
    }
  }, [looks, albumFilter]);

  const visibleGroups =
    albumFilter === null
      ? groups
      : groups.filter((group) => group.album === albumFilter);
  const showHeadings = albumFilter === null && groups.length > 1;

  const resetEdit = () => {
    setEditingId(null);
    setEditClearCover(false);
  };

  const submitSave = async () => {
    if (!canSave || disabled) return;
    const saved = await onSave(name);
    if (saved) setName("");
  };

  const startEdit = (look: LookItem) => {
    setConfirmingId(null);
    setEditingId(look.id);
    setEditName(look.name);
    setEditAlbum(look.album);
    setEditClearCover(false);
  };

  const submitEdit = (look: LookItem) => {
    onUpdate(look, editName, editAlbum, editClearCover);
    resetEdit();
  };

  const renderRow = (look: LookItem) => {
    const isEditing = editingId === look.id;
    const isConfirming = confirmingId === look.id;
    return (
      <div
        key={look.id}
        className={`look-row ${look.id === activeLookId ? "is-active" : ""}`}
      >
        <span className="look-cover">
          {look.cover ? (
            <img src={look.cover} alt="" draggable={false} />
          ) : (
            <span>{look.name.slice(0, 1).toUpperCase()}</span>
          )}
        </span>

        {isEditing ? (
          <div className="look-body look-edit-fields">
            <input
              className="text-input text-input-small"
              value={editName}
              onChange={(event) => setEditName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") submitEdit(look);
                if (event.key === "Escape") resetEdit();
              }}
              autoFocus
              maxLength={80}
              aria-label="Look 名称"
            />
            <input
              className="text-input text-input-small"
              value={editAlbum}
              onChange={(event) => setEditAlbum(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") submitEdit(look);
                if (event.key === "Escape") resetEdit();
              }}
              placeholder="专辑（留空=未分组）"
              maxLength={40}
              aria-label="专辑名称"
            />
            {look.cover && (
              <button
                type="button"
                className={`look-link ${editClearCover ? "is-on" : ""}`}
                onClick={() => setEditClearCover((value) => !value)}
                aria-pressed={editClearCover}
              >
                {editClearCover ? "保存后将清除封面" : "清除封面"}
              </button>
            )}
          </div>
        ) : (
          <div className="look-body">
            <div className="look-name-row">
              <strong title={look.name}>{look.name}</strong>
              {look.id === activeLookId && (
                <span className="look-active">当前</span>
              )}
            </div>
            <span className="look-meta">
              强度 {Math.round(look.strength * 100)}%
              {look.album && ` · ${look.album}`}
            </span>
          </div>
        )}

        <div className="look-actions">
          {isEditing ? (
            <>
              <button
                type="button"
                className="icon-button"
                onClick={() => submitEdit(look)}
                title="保存编辑"
                aria-label="保存编辑"
              >
                <CheckIcon size={14} />
              </button>
              <button
                type="button"
                className="icon-button"
                onClick={resetEdit}
                title="取消编辑"
                aria-label="取消编辑"
              >
                <XIcon size={14} />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className="look-apply"
                onClick={() => onApply(look)}
                disabled={!canApply || disabled}
                title={canApply ? "应用到当前照片" : "先打开一张照片"}
              >
                应用
              </button>
              <button
                type="button"
                className="icon-button"
                onClick={() => onUsePhotoCover(look)}
                disabled={!canCover || disabled}
                title={canCover ? "用当前照片设为封面" : "先打开一张照片"}
                aria-label={`封面 ${look.name}`}
              >
                <ImageIcon size={13} />
              </button>
              <button
                type="button"
                className="icon-button"
                onClick={() => startEdit(look)}
                disabled={disabled}
                title="编辑名称与专辑"
                aria-label={`编辑 ${look.name}`}
              >
                <PencilIcon size={13} />
              </button>
              <button
                type="button"
                className="icon-button icon-button-danger"
                onClick={() => setConfirmingId(look.id)}
                disabled={disabled}
                title="删除"
                aria-label={`删除 ${look.name}`}
              >
                <TrashIcon size={13} />
              </button>
            </>
          )}
        </div>

        {isConfirming && (
          <div className="look-confirm">
            <span>删除这个 Look？</span>
            <button
              type="button"
              className="btn btn-small btn-danger"
              onClick={() => {
                onDelete(look);
                setConfirmingId(null);
              }}
            >
              删除
            </button>
            <button
              type="button"
              className="btn btn-small btn-ghost"
              onClick={() => setConfirmingId(null)}
            >
              取消
            </button>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="panel-section look-panel-section">
      <div className="section-title">
        <span>LOOKS</span>
        <span className="section-rule" />
        <span className="section-count">{looks.length}</span>
      </div>

      <div className="look-save-row">
        <input
          className="text-input"
          type="text"
          value={name}
          placeholder="Look 名称（可留空）"
          maxLength={80}
          onChange={(event) => setName(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") submitSave();
          }}
          disabled={disabled || !canSave}
          aria-label="Look 名称"
        />
        <button
          type="button"
          className="btn btn-primary btn-small"
          onClick={submitSave}
          disabled={!canSave || disabled}
          title={
            canSave
              ? "保存当前参考图统计与强度 (Ctrl+S)"
              : "先匹配色彩或应用一个 Look"
          }
        >
          <BookmarkIcon size={14} />
          保存
        </button>
      </div>

      {looks.length === 0 ? (
        <p className="control-note">
          还没有保存的 Look。匹配后保存，即可在任意照片上复用。
        </p>
      ) : (
        <>
          {albumNames.length > 0 && (
            <div className="look-album-bar" role="group" aria-label="Look 专辑筛选">
              <button
                type="button"
                className={`look-album-chip ${albumFilter === null ? "is-active" : ""}`}
                aria-pressed={albumFilter === null}
                onClick={() => setAlbumFilter(null)}
              >
                全部
              </button>
              {albumNames.map((album) => (
                <button
                  key={album}
                  type="button"
                  className={`look-album-chip ${albumFilter === album ? "is-active" : ""}`}
                  aria-pressed={albumFilter === album}
                  onClick={() =>
                    setAlbumFilter(albumFilter === album ? null : album)
                  }
                >
                  {album}
                </button>
              ))}
              {groups.some((group) => group.album === "") && (
                <button
                  type="button"
                  className={`look-album-chip ${albumFilter === "" ? "is-active" : ""}`}
                  aria-pressed={albumFilter === ""}
                  onClick={() => setAlbumFilter(albumFilter === "" ? null : "")}
                >
                  未分组
                </button>
              )}
            </div>
          )}

          <div className="look-list">
            {visibleGroups.map((group) => (
              <div key={group.album || "__ungrouped"} className="look-group">
                {showHeadings && (
                  <div className="look-group-heading">
                    <span>{group.album || "未分组"}</span>
                    <span className="look-group-count">{group.items.length}</span>
                  </div>
                )}
                {group.items.map(renderRow)}
              </div>
            ))}
            {visibleGroups.length === 0 && (
              <p className="control-note">这个专辑还没有 Look。</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}