import { useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Button, Tooltip } from 'antd';
import { truncateMiddleByWidth } from '@/lib/breadcrumb-label';

export function TaskTableTitleLink({
  headline,
  onOpen,
  onMouseDownBeforeOpen,
}: {
  headline: string;
  onOpen: (e: MouseEvent) => void;
  onMouseDownBeforeOpen: (e: MouseEvent) => void;
}) {
  const measureRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [textWidthPx, setTextWidthPx] = useState(400);
  const [measureFont, setMeasureFont] = useState(
    '400 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif',
  );

  useLayoutEffect(() => {
    const wrapper = measureRef.current;
    const btn = buttonRef.current;
    if (!wrapper || !btn || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const w = btn.clientWidth || wrapper.clientWidth || 0;
      setTextWidthPx(Math.max(24, Math.floor(w - 6)));
      const cs = window.getComputedStyle(btn);
      const font = `${cs.fontWeight || '400'} ${cs.fontSize || '12px'} ${cs.fontFamily || '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif'}`;
      setMeasureFont(font);
    };
    const ro = new ResizeObserver(() => {
      sync();
    });
    ro.observe(wrapper);
    ro.observe(btn);
    sync();
    return () => ro.disconnect();
  }, []);

  const shown = useMemo(
    () => truncateMiddleByWidth(headline, textWidthPx, measureFont),
    [headline, measureFont, textWidthPx],
  );

  return (
    <span ref={measureRef} className="block w-full min-w-0 max-w-full">
      <Tooltip title={headline}>
        <Button
          ref={buttonRef}
          type="link"
          className="aimlink-project-detail-table-title-link block w-full min-w-0 max-w-full px-0 text-left"
          onMouseDown={(e) => {
            onMouseDownBeforeOpen(e);
          }}
          onClick={(e) => onOpen(e)}
        >
          {shown}
        </Button>
      </Tooltip>
    </span>
  );
}
