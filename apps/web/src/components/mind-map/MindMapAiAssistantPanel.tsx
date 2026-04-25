import { useEffect, useMemo, useRef, useState } from 'react';
import { isKeyboardEventFromImeComposition } from '@/lib/keyboard-ime';
import type { MindMapAiTurn, MindMapAiVersion } from '@/lib/mind-map-ai-thread-storage';
import { Send, X } from 'lucide-react';

export type MindMapAiAssistantPanelProps = {
  open: boolean;
  onClose: () => void;
  turns: MindMapAiTurn[];
  busy: boolean;
  errorBanner: string | null;
  /** Bottom composer (Vouchap web chat-to-log rail): same draft as floating composer. */
  draft: string;
  onDraftChange: (value: string) => void;
  onSubmit: () => void;
  /** Load the chosen version into the main canvas (editable, same as after Send). */
  onOpenVersionOnCanvas: (turnId: string, versionId: string) => void;
};

/** Local calendar YYYYMMDD (for human-readable version stamps). */
function formatYyyyMmDdLocal(iso: string): string {
  const d = new Date(iso);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}${m}${day}`;
}

/**
 * Distinct labels per version: same calendar day gets sequential v1, v2, …
 * (ordered by `createdAt` across the whole thread).
 */
function buildVersionStampById(turns: MindMapAiTurn[]): Map<string, string> {
  const rows: { id: string; day: string; t: number }[] = [];
  for (const turn of turns) {
    for (const v of turn.versions) {
      rows.push({
        id: v.id,
        day: formatYyyyMmDdLocal(v.createdAt),
        t: new Date(v.createdAt).getTime(),
      });
    }
  }
  rows.sort((a, b) => a.t - b.t);
  const countByDay = new Map<string, number>();
  const out = new Map<string, string>();
  for (const row of rows) {
    const next = (countByDay.get(row.day) ?? 0) + 1;
    countByDay.set(row.day, next);
    out.set(row.id, `${row.day} v${next}`);
  }
  return out;
}

function versionCardTitle(v: MindMapAiVersion, stamp: string): string {
  if (v.errorMessage) return `Map file · ${stamp} (failed)`;
  return `Map file · ${stamp}`;
}

function lastVersionIdInThread(turns: MindMapAiTurn[]): string | null {
  const lastTurn = turns[turns.length - 1];
  const vers = lastTurn?.versions;
  if (!vers?.length) return null;
  return vers[vers.length - 1]!.id;
}

function findVersionInThread(turns: MindMapAiTurn[], id: string): MindMapAiVersion | null {
  for (const t of turns) {
    const v = t.versions.find((x) => x.id === id);
    if (v) return v;
  }
  return null;
}

function versionHasOpenableMap(v: MindMapAiVersion): boolean {
  return Boolean(v.documentSnapshot) || Boolean(v.outlineText?.trim());
}

export function MindMapAiAssistantPanel({
  open,
  onClose,
  turns,
  busy,
  errorBanner,
  draft,
  onDraftChange,
  onSubmit,
  onOpenVersionOnCanvas,
}: MindMapAiAssistantPanelProps) {
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      composerRef.current?.focus({ preventScroll: true });
    }, 80);
    return () => window.clearTimeout(t);
  }, [open]);

  useEffect(() => {
    const latest = lastVersionIdInThread(turns);
    if (!latest) {
      setSelectedVersionId(null);
      return;
    }
    setSelectedVersionId((prev) => {
      if (prev && findVersionInThread(turns, prev)) return prev;
      return latest;
    });
  }, [turns]);

  const versionStampById = useMemo(() => buildVersionStampById(turns), [turns]);

  if (!open) return null;

  return (
    <aside className="mindmap-ai-panel" aria-label="AI assistant">
      <header className="mindmap-ai-panel__header">
        <div className="mindmap-ai-panel__title">AI assistant</div>
        <button type="button" className="mindmap-ai-panel__close" onClick={onClose} aria-label="Close panel">
          <X size={18} />
        </button>
      </header>
      {errorBanner ? <div className="mindmap-ai-panel__banner">{errorBanner}</div> : null}

      <div className="mindmap-ai-panel__scroll-column">
        <div className="mindmap-ai-panel__feed">
          {turns.length === 0 ? (
            <p className="mindmap-ai-panel__empty">No messages yet. Type below and send to start.</p>
          ) : (
            turns.map((turn, turnIndex) => (
              <div key={turn.id} className="mindmap-ai-panel__chat-turn" id={`ai-turn-${turn.id}`}>
                <div className="mindmap-ai-panel__user-row">
                  <div className="mindmap-ai-panel__user-bubble">
                    <div className="mindmap-ai-panel__meta">You · {new Date(turn.createdAt).toLocaleString()}</div>
                    <div className="mindmap-ai-panel__user-text">{turn.userPrompt}</div>
                  </div>
                </div>

                {turn.versions.length > 0 ? (
                  <div className="mindmap-ai-panel__assistant-row" aria-label="Assistant map versions">
                    <div className="mindmap-ai-panel__assistant-label">Assistant</div>
                    <div className="mindmap-ai-panel__ver-cards">
                      {turn.versions.map((v, i) => {
                        const active = v.id === selectedVersionId;
                        const openable = versionHasOpenableMap(v);
                        return (
                          <button
                            key={v.id}
                            type="button"
                            id={`ai-version-${v.id}`}
                            className={`mindmap-ai-panel__ver-card${active ? ' mindmap-ai-panel__ver-card--active' : ''}${v.errorMessage ? ' mindmap-ai-panel__ver-card--error' : ''}${!openable ? ' mindmap-ai-panel__ver-card--disabled' : ''}`}
                            aria-pressed={active}
                            title={!openable ? 'No map output for this attempt.' : undefined}
                            disabled={!openable}
                            onClick={() => {
                              if (!openable) return;
                              setSelectedVersionId(v.id);
                              onOpenVersionOnCanvas(turn.id, v.id);
                            }}
                          >
                            <div className="mindmap-ai-panel__ver-card-title">
                              {versionCardTitle(v, versionStampById.get(v.id) ?? '—')}
                            </div>
                            <div className="mindmap-ai-panel__ver-card-meta">
                              {new Date(v.createdAt).toLocaleString()}
                              <span className="mindmap-ai-panel__ver-card-meta-sep">·</span>
                              {v.modelName}
                              {turnIndex === turns.length - 1 && i === turn.versions.length - 1 ? (
                                <>
                                  <span className="mindmap-ai-panel__ver-card-meta-sep">·</span>
                                  <span className="mindmap-ai-panel__ver-card-latest">Latest</span>
                                </>
                              ) : null}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}
              </div>
            ))
          )}
        </div>
      </div>

      <div className="mindmap-ai-panel__composer">
        <div className="mindmap-ai-panel__composer-card">
          <textarea
            ref={composerRef}
            className="mindmap-ai-panel__composer-input"
            rows={3}
            placeholder="Ask AI to revise this map…"
            value={draft}
            disabled={busy}
            onChange={(e) => onDraftChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey) return;
              if (isKeyboardEventFromImeComposition(e)) return;
              e.preventDefault();
              if (!busy && draft.trim()) onSubmit();
            }}
          />
          <div className="mindmap-ai-panel__composer-actions">
            <button
              type="button"
              className="mindmap-ai-panel__composer-send"
              aria-label="Send prompt"
              disabled={busy || !draft.trim()}
              onClick={() => {
                if (!busy && draft.trim()) onSubmit();
              }}
            >
              <Send size={18} strokeWidth={2} />
            </button>
          </div>
        </div>
        <p className="mindmap-ai-panel__composer-disclaimer">AI may make mistakes.</p>
      </div>
    </aside>
  );
}
