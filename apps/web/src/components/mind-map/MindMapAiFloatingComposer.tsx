import { useState } from 'react';
import { isKeyboardEventFromImeComposition } from '@/lib/keyboard-ime';
import { Minus, Send } from 'lucide-react';
import aiAssistantIcon from '@/assets/workmap-icons/ai-assistant.png';

export type MindMapAiFloatingComposerProps = {
  draft: string;
  onDraftChange: (value: string) => void;
  /** Open the right panel to browse history (Vouchap: full rail replaces FAB). */
  onOpenHistoryPanel: () => void;
  onSubmit: () => void;
  disabled?: boolean;
  busy?: boolean;
};

/**
 * Vouchap `WebChatFab`–style floating composer: shown while the right AI rail is closed.
 * Sits over the canvas (bottom-right); submit opens the rail (`MindMapEditorPage`).
 */
export function MindMapAiFloatingComposer({
  draft,
  onDraftChange,
  onOpenHistoryPanel,
  onSubmit,
  disabled,
  busy,
}: MindMapAiFloatingComposerProps) {
  const [minimized, setMinimized] = useState(false);
  if (minimized) {
    return (
      <button
        type="button"
        className="mindmap-ai-float mindmap-ai-float--collapsed"
        aria-label="Open AI assistant"
        onClick={() => setMinimized(false)}
      >
        <img src={aiAssistantIcon} alt="" />
      </button>
    );
  }
  return (
    <div className="mindmap-ai-float" role="region" aria-label="AI assistant prompt">
      <div className="mindmap-ai-float__card">
        <button
          type="button"
          className="mindmap-ai-float__minimize"
          aria-label="Minimize"
          title="Minimize"
          onClick={() => setMinimized(true)}
        >
          <Minus size={16} strokeWidth={2} />
        </button>
        <textarea
          className="mindmap-ai-float__input"
          rows={3}
          placeholder="Ask AI to revise this map…"
          value={draft}
          disabled={disabled || busy}
          onChange={(e) => onDraftChange(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter' || e.shiftKey) return;
            if (isKeyboardEventFromImeComposition(e)) return;
            e.preventDefault();
            if (!disabled && !busy && draft.trim()) onSubmit();
          }}
        />
        <div className="mindmap-ai-float__actions">
          <button
            type="button"
            className="mindmap-ai-float__history"
            disabled={disabled}
            onClick={() => onOpenHistoryPanel()}
          >
            History
          </button>
          <button
            type="button"
            className="mindmap-ai-float__send"
            title="Send"
            aria-label="Send prompt"
            disabled={disabled || busy || !draft.trim()}
            onClick={() => {
              if (!disabled && !busy && draft.trim()) onSubmit();
            }}
          >
            <Send size={18} strokeWidth={2} />
          </button>
        </div>
      </div>
    </div>
  );
}
