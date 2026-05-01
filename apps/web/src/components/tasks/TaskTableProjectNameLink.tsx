import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Tooltip } from 'antd';
import { truncateMiddleByWidth } from '@/lib/breadcrumb-label';

/**
 * Project cell link with middle truncation by actual column width (same strategy as {@link TaskTableTitleLink}).
 */
export function TaskTableProjectNameLink({ to, title }: { to: string; title: string }) {
  const measureRef = useRef<HTMLSpanElement>(null);
  const linkRef = useRef<HTMLAnchorElement>(null);
  const [textWidthPx, setTextWidthPx] = useState(160);
  const [measureFont, setMeasureFont] = useState(
    '400 12px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif',
  );

  useLayoutEffect(() => {
    const wrapper = measureRef.current;
    const anchor = linkRef.current;
    if (!wrapper || !anchor || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const w = anchor.clientWidth || wrapper.clientWidth || 0;
      setTextWidthPx(Math.max(24, Math.floor(w - 6)));
      const cs = window.getComputedStyle(anchor);
      const font = `${cs.fontWeight || '400'} ${cs.fontSize || '12px'} ${cs.fontFamily || '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif'}`;
      setMeasureFont(font);
    };
    const ro = new ResizeObserver(() => {
      sync();
    });
    ro.observe(wrapper);
    ro.observe(anchor);
    sync();
    return () => ro.disconnect();
  }, []);

  const shown = useMemo(
    () => truncateMiddleByWidth(title, textWidthPx, measureFont),
    [title, measureFont, textWidthPx],
  );

  return (
    <span ref={measureRef} className="block w-full min-w-0 max-w-full">
      <Tooltip title={title}>
        <Link
          ref={linkRef}
          to={to}
          className="aimlink-project-detail-table-title-link block w-full min-w-0 max-w-full px-0 text-left"
        >
          {shown}
        </Link>
      </Tooltip>
    </span>
  );
}
