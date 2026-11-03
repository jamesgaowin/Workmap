import { useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { clampRestPreferred, clampWorkMinutes, effectiveRestMinutes } from '@/lib/focus-timer-model';

function minutesAt(clientX: number, rect: DOMRect): number {
  const ratio = rect.width <= 0 ? 0 : (clientX - rect.left) / rect.width;
  return Math.round(Math.min(1, Math.max(0, ratio)) * 60);
}

export function FocusDurationSlider({
  work,
  preferredRest,
  disabled,
  onChange,
}: {
  work: number;
  preferredRest: number;
  disabled: boolean;
  onChange: (work: number, preferredRest: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const rest = effectiveRestMinutes(work, preferredRest);
  const silent = work >= 60;

  const drag = (kind: 'work' | 'rest', event: ReactPointerEvent<HTMLButtonElement> | ReactMouseEvent<HTMLButtonElement>) => {
    if (disabled || draggingRef.current) return;
    draggingRef.current = true;
    event.preventDefault();
    const move = (ev: PointerEvent | MouseEvent) => {
      const rect = trackRef.current?.getBoundingClientRect();
      if (!rect) return;
      const mark = minutesAt(ev.clientX, rect);
      if (kind === 'work') {
        onChange(clampWorkMinutes(mark), preferredRest);
        return;
      }
      const nextWork = clampWorkMinutes(work);
      const end = Math.min(60, Math.max(nextWork, mark));
      onChange(nextWork, clampRestPreferred(end - nextWork));
    };
    const stop = () => {
      draggingRef.current = false;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', stop);
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', stop);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', stop);
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', stop);
    move(event.nativeEvent);
  };

  return (
    <div className={`aimlink-focus-range${disabled ? ' is-disabled' : ''}`}>
      <div ref={trackRef} className="aimlink-focus-range__track">
        <span className="aimlink-focus-range__work" style={{ width: `${(work / 60) * 100}%` }} />
        {rest > 0 ? (
          <span
            className="aimlink-focus-range__rest"
            style={{ left: `${(work / 60) * 100}%`, width: `${(rest / 60) * 100}%` }}
          />
        ) : null}
        <button
          type="button"
          className="aimlink-focus-range__thumb aimlink-focus-range__thumb--work"
          style={{ left: `${(work / 60) * 100}%` }}
          aria-label="Focus minutes"
          disabled={disabled}
          onPointerDown={(e) => drag('work', e)}
          onMouseDown={(e) => drag('work', e)}
        />
        {silent ? null : (
          <button
            type="button"
            className="aimlink-focus-range__thumb aimlink-focus-range__thumb--rest"
            style={{ left: `${((work + rest) / 60) * 100}%` }}
            aria-label="Break minutes"
            disabled={disabled}
            onPointerDown={(e) => drag('rest', e)}
            onMouseDown={(e) => drag('rest', e)}
          />
        )}
      </div>
      <div className="aimlink-focus-range__labels">
        <span>
          Focus <strong className="aimlink-focus-range__mins aimlink-focus-range__mins--work">{work}</strong>
          <span className="aimlink-focus-range__unit">m</span>
        </span>
        <span>
          {silent ? (
            'No alarm'
          ) : (
            <>
              Break <strong className="aimlink-focus-range__mins aimlink-focus-range__mins--rest">{rest}</strong>
              <span className="aimlink-focus-range__unit">m</span>
            </>
          )}
        </span>
      </div>
    </div>
  );
}
