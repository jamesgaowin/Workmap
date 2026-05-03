/**
 * Port of Vouchap web `vouchap-app/src/mobile-ui/components/DataTable.tsx` to pure React DOM
 * (aim.link-v2 web does not ship react-native). API and visual tokens are aligned with the source.
 */
import React, { useState, useCallback, useMemo, useEffect, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  CaretDownOutlined,
  CaretUpOutlined,
  CheckOutlined,
  DownOutlined,
  HolderOutlined,
  RightOutlined,
  SettingOutlined,
} from '@ant-design/icons';

export interface DataTableColumn<T> {
  id: string;
  label: string;
  getValue: (row: T) => React.ReactNode;
  getSortValue?: (row: T) => string | number | Date | null | undefined;
  visible?: boolean;
  minWidth?: number;
  maxWidth?: number | string;
  stopRowPress?: boolean;
}

export interface DataTableSection<T> {
  title: string;
  data: T[];
  count?: number;
  countLabel?: string;
  totalAmount?: number;
  currency?: string;
  amountColor?: string;
}

export interface DataTableProps<T> {
  columns: DataTableColumn<T>[];
  data?: T[];
  sections?: DataTableSection<T>[];
  keyExtractor: (row: T) => string;
  onRowPress?: (row: T) => void;
  sortKey?: string | null;
  sortDirection?: 'asc' | 'desc';
  onSort?: (columnId: string, direction: 'asc' | 'desc') => void;
  storageKey?: string;
  emptyMessage?: string;
  selectable?: boolean;
  selectedIds?: string[];
  onSelectedIdsChange?: (ids: string[]) => void;
  selectableRevealOnHover?: boolean;
  getRowClassName?: (row: T) => string;
  columnLayout?: {
    orderIds?: string[];
    visibleIds?: string[];
  };
  onColumnLayoutChange?: (layout: { orderIds: string[]; visibleIds: string[] }) => void;
  /** Persisted pixel widths by column id (e.g. shared task table cache). Applied on every render so data/realtime updates do not reset drag-resize. */
  columnWidthsPx?: Record<string, number>;
  onColumnWidthChange?: (columnId: string, widthPx: number) => void;
}

/** Resolved against nearest ancestor ` --aimlink-data-table-header-bg` when set (e.g. project detail table). */
const TABLE_HEADER_BG = 'var(--aimlink-data-table-header-bg, #F1F3F5)';
const TABLE_ROW_BG = '#FFFFFF';
const TABLE_ROW_HOVER_BG = '#F8F9FA';
const TABLE_BORDER = '#DEE2E6';
const TABLE_SECTION_BG = '#E9ECEF';
const TABLE_FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';

/** Web popover tokens — same as Vouchap DataTable */
export const WEB_POPOVER = {
  container: {
    position: 'fixed' as const,
    zIndex: 99999,
    backgroundColor: '#FAFBFC',
    borderRadius: 12,
    border: '1px solid #E9ECEF',
    padding: '12px 14px',
    minWidth: 220,
    maxWidth: 280,
    boxShadow: '0 4px 12px rgba(0,0,0,0.12)',
    fontFamily: TABLE_FONT_FAMILY,
    fontSize: 13,
  },
  containerWide: { minWidth: 260, maxWidth: 320, maxHeight: '80vh' as const, overflow: 'auto' as const },
  title: { fontSize: 13, fontWeight: '600' as const, color: '#495057', marginBottom: 8 },
  optionRow: {
    display: 'flex',
    flexDirection: 'row' as const,
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    paddingLeft: 12,
    paddingRight: 12,
    borderRadius: 8,
    minHeight: 40,
    boxSizing: 'border-box' as const,
    cursor: 'pointer',
  },
  optionText: {
    fontSize: 13,
    lineHeight: '20px',
    color: '#2D3436',
    fontWeight: '500' as const,
    flex: 1,
    minWidth: 0,
  },
  optionTextSelected: { color: '#6C5CE7', fontWeight: '600' as const },
  optionBgSelected: 'rgba(108, 92, 231, 0.1)',
  hint: { fontSize: 12, color: '#95A5A6' },
};

const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: '$',
  CAD: 'C$',
  CNY: '¥',
  JPY: '¥',
  EUR: '€',
  GBP: '£',
  AUD: 'A$',
  HKD: 'HK$',
  TWD: 'NT$',
  KRW: '₩',
  SGD: 'S$',
  MXN: 'MX$',
  INR: '₹',
  THB: '฿',
  VND: '₫',
  PHP: '₱',
  MYR: 'RM',
  IDR: 'Rp',
};

function formatSectionAmount(amount: number, currency?: string): string {
  const symbol = CURRENCY_SYMBOLS[currency || 'USD'] || (currency ? `${currency} ` : '$');
  return `${symbol}${amount.toFixed(2)}`;
}

function clampDataTableColumnWidth<T>(col: DataTableColumn<T>, widthPx: number): number {
  const minW = col.minWidth ?? 90;
  const maxW = typeof col.maxWidth === 'number' ? col.maxWidth : 2000;
  return Math.max(minW, Math.min(maxW, Math.round(widthPx)));
}

function TableGlobalStyles() {
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const el = document.createElement('style');
    el.setAttribute('data-data-table', 'styles');
    el.textContent = [
      `.data-table-data-row { background-color: ${TABLE_ROW_BG} !important; }`,
      `.data-table-row-hover:hover { background-color: ${TABLE_ROW_HOVER_BG} !important; }`,
      `.data-table-row-muted { opacity: 0.6 !important; }`,
      `.data-table-section-header td { font-weight: 600; background-color: ${TABLE_SECTION_BG} !important; }`,
      `table.data-table-body, table.data-table-body th, table.data-table-body td { font-family: ${TABLE_FONT_FAMILY} !important; }`,
      'table.data-table-body { height: auto !important; }',
      'table.data-table-body thead tr { height: 44px !important; }',
      'table.data-table-body thead th { height: 44px !important; max-height: 44px !important; box-sizing: border-box !important; }',
      'table.data-table-body tbody tr { height: 40px !important; }',
      'table.data-table-body tbody td { height: 40px !important; max-height: 40px !important; box-sizing: border-box !important; overflow: hidden !important; vertical-align: middle !important; }',
      'table.data-table-body tbody td > div { max-height: 40px !important; min-height: 0 !important; overflow: hidden !important; }',
      '.data-table-checkbox-reveal-on-hover tbody tr td:first-child input[type=checkbox] { opacity: 0; transition: opacity 0.15s ease; }',
      '.data-table-checkbox-reveal-on-hover tbody tr:hover td:first-child input[type=checkbox] { opacity: 1; }',
    ].join('\n');
    document.head.appendChild(el);
    return () => {
      if (el.parentNode) el.parentNode.removeChild(el);
    };
  }, []);
  return null;
}

export default function DataTable<T>({
  columns,
  data: dataProp,
  sections: sectionsProp,
  keyExtractor,
  onRowPress,
  sortKey = null,
  sortDirection = 'asc',
  onSort,
  storageKey,
  emptyMessage = 'No data',
  selectable = false,
  selectedIds,
  onSelectedIdsChange,
  selectableRevealOnHover = false,
  getRowClassName,
  columnLayout,
  onColumnLayoutChange,
  columnWidthsPx,
  onColumnWidthChange,
}: DataTableProps<T>) {
  void storageKey;
  const hasSections = sectionsProp != null && sectionsProp.length > 0;
  const data = hasSections ? sectionsProp!.flatMap((s) => s.data) : (dataProp ?? []);
  const sections = hasSections ? sectionsProp! : null;
  const defaultVisibleIds = useMemo(() => columns.filter((c) => c.visible !== false).map((c) => c.id), [columns]);
  const defaultOrderIds = useMemo(() => columns.map((c) => c.id), [columns]);

  const [visibleIds, setVisibleIds] = useState<Set<string>>(
    () =>
      new Set(
        (columnLayout?.visibleIds?.filter((id) => defaultOrderIds.includes(id)) ?? defaultVisibleIds).filter(Boolean),
      ),
  );
  const [orderIds, setOrderIds] = useState<string[]>(
    () =>
      (columnLayout?.orderIds?.filter((id) => defaultOrderIds.includes(id)) ?? defaultOrderIds)
        .concat(defaultOrderIds.filter((id) => !(columnLayout?.orderIds ?? []).includes(id)))
        .filter((id, idx, arr) => arr.indexOf(id) === idx),
  );
  const [showColumnPicker, setShowColumnPicker] = useState(false);
  const [collapsedSections, setCollapsedSections] = useState<Set<number>>(new Set());
  const [dropdownRect, setDropdownRect] = useState<{ left: number; top: number } | null>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const pickerWrapRef = useRef<HTMLDivElement | null>(null);
  const columnResizingRef = useRef(false);

  const [internalSelected, setInternalSelected] = useState<Set<string>>(new Set());
  const selectedSet = useMemo(() => {
    if (Array.isArray(selectedIds)) return new Set(selectedIds);
    return internalSelected;
  }, [selectedIds, internalSelected]);

  const setSelected = useCallback(
    (ids: string[]) => {
      if (onSelectedIdsChange) onSelectedIdsChange(ids);
      else setInternalSelected(new Set(ids));
    },
    [onSelectedIdsChange],
  );

  const toggleSection = useCallback((sectionIdx: number) => {
    setCollapsedSections((prev) => {
      const next = new Set(prev);
      if (next.has(sectionIdx)) next.delete(sectionIdx);
      else next.add(sectionIdx);
      return next;
    });
  }, []);

  const idToColumn = useMemo(() => {
    const m = new Map<string, DataTableColumn<T>>();
    columns.forEach((c) => m.set(c.id, c));
    return m;
  }, [columns]);

  const orderedVisibleColumns = useMemo(() => {
    const result: DataTableColumn<T>[] = [];
    orderIds.forEach((id) => {
      if (visibleIds.has(id)) {
        const col = idToColumn.get(id);
        if (col) result.push(col);
      }
    });
    return result;
  }, [orderIds, visibleIds, idToColumn]);

  const columnWidthStyle = useCallback(
    (col: DataTableColumn<T>): React.CSSProperties => {
      const w = columnWidthsPx?.[col.id];
      if (w != null && Number.isFinite(w)) return { width: w, minWidth: w };
      return { minWidth: col.minWidth ?? 90 };
    },
    [columnWidthsPx],
  );

  useEffect(() => {
    const allIds = columns.map((c) => c.id);
    const incomingOrder = (columnLayout?.orderIds ?? []).filter((id) => allIds.includes(id));
    const nextOrder = [...incomingOrder, ...allIds.filter((id) => !incomingOrder.includes(id))];
    setOrderIds((prev) => {
      if (prev.length === nextOrder.length && prev.every((id, i) => id === nextOrder[i])) return prev;
      return nextOrder;
    });
    const incomingVisible = (columnLayout?.visibleIds ?? defaultVisibleIds).filter((id) => allIds.includes(id));
    const visibleFallback = incomingVisible.length ? incomingVisible : defaultVisibleIds.filter((id) => allIds.includes(id));
    const nextVisibleSet = new Set(visibleFallback);
    setVisibleIds((prev) => {
      const prevArr = [...prev];
      const nextArr = [...nextVisibleSet];
      if (prevArr.length === nextArr.length && prevArr.every((id) => nextVisibleSet.has(id))) return prev;
      return nextVisibleSet;
    });
  }, [columnLayout, columns, defaultVisibleIds]);

  useEffect(() => {
    if (!onColumnLayoutChange) return;
    onColumnLayoutChange({ orderIds, visibleIds: [...visibleIds] });
  }, [onColumnLayoutChange, orderIds, visibleIds]);

  const toggleColumn = useCallback((id: string) => {
    setVisibleIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const reorderColumns = useCallback((fromIndex: number, toIndex: number) => {
    if (fromIndex === toIndex) return;
    setOrderIds((prev) => {
      const arr = [...prev];
      const [removed] = arr.splice(fromIndex, 1);
      arr.splice(toIndex, 0, removed);
      return arr;
    });
  }, []);

  const displayOrder = useMemo(() => {
    if (draggedIndex == null || dropTargetIndex == null || draggedIndex === dropTargetIndex) return orderIds;
    const arr = orderIds.filter((_, i) => i !== draggedIndex);
    arr.splice(dropTargetIndex, 0, orderIds[draggedIndex]!);
    return arr;
  }, [orderIds, draggedIndex, dropTargetIndex]);

  const allSelectableKeys = useMemo(() => data.map((row) => keyExtractor(row)), [data, keyExtractor]);
  const allSelected = useMemo(
    () => selectable && allSelectableKeys.length > 0 && allSelectableKeys.every((k) => selectedSet.has(k)),
    [selectable, allSelectableKeys, selectedSet],
  );

  useLayoutEffect(() => {
    if (!showColumnPicker) {
      setDropdownRect(null);
      return;
    }
    const measure = () => {
      const el = pickerWrapRef.current ?? document.getElementById('data-table-column-picker-wrap');
      if (el?.getBoundingClientRect) {
        const r = el.getBoundingClientRect();
        setDropdownRect({ left: r.left, top: r.bottom + 6 });
      } else setDropdownRect(null);
    };
    measure();
    const t = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(t);
  }, [showColumnPicker]);

  useEffect(() => {
    if (!showColumnPicker) return;
    const handler = (e: PointerEvent) => {
      const wrap = document.getElementById('data-table-column-picker-wrap');
      const dropdown = document.getElementById('data-table-column-picker-dropdown');
      const target = e.target as Node;
      if (wrap && !wrap.contains(target) && dropdown && !dropdown.contains(target)) setShowColumnPicker(false);
    };
    document.addEventListener('pointerdown', handler);
    return () => document.removeEventListener('pointerdown', handler);
  }, [showColumnPicker]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const styleId = 'data-table-sticky-header-style';
    document.getElementById(styleId)?.remove();
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      .data-table-body { border-collapse: collapse; }
      .data-table-body thead { position: sticky !important; top: 0 !important; z-index: 10 !important; background-color: ${TABLE_HEADER_BG} !important; }
      .data-table-body thead th { position: sticky !important; top: 0 !important; z-index: 10 !important; background-color: ${TABLE_HEADER_BG} !important; }
    `;
    document.head.appendChild(style);
    return () => {
      document.getElementById(styleId)?.remove();
    };
  }, []);

  const tableStyle: React.CSSProperties = {
    width: '100%',
    minWidth: '100%',
    borderCollapse: 'collapse',
    fontFamily: TABLE_FONT_FAMILY,
    /* Fixed 14px: keeps plain-text columns aligned with title links (antd btn 14px); avoids scale drift vs .aimlink-pc body. */
    fontSize: 14,
    color: '#2D3436',
  };
  const thStyle: React.CSSProperties = {
    padding: '10px 14px',
    textAlign: 'left',
    fontFamily: TABLE_FONT_FAMILY,
    fontSize: 13,
    fontWeight: 600,
    color: '#495057',
    letterSpacing: 0.2,
    backgroundColor: TABLE_HEADER_BG,
    borderBottom: `2px solid ${TABLE_BORDER}`,
    whiteSpace: 'nowrap',
    height: 44,
    maxHeight: 44,
    boxSizing: 'border-box',
    position: 'sticky',
    top: 0,
    zIndex: 10,
  };
  const tdStyle: React.CSSProperties = {
    padding: '8px 14px',
    borderBottom: `1px solid ${TABLE_BORDER}`,
    fontFamily: TABLE_FONT_FAMILY,
    fontSize: 14,
    lineHeight: '20px',
    height: 40,
    maxHeight: 40,
    verticalAlign: 'middle',
    boxSizing: 'border-box',
    overflow: 'hidden',
  };
  const sectionHeaderStyle: React.CSSProperties = {
    padding: '6px 14px',
    fontFamily: TABLE_FONT_FAMILY,
    fontSize: 13,
    fontWeight: 600,
    color: '#495057',
    backgroundColor: TABLE_SECTION_BG,
    borderBottom: `1px solid ${TABLE_BORDER}`,
    height: 36,
    boxSizing: 'border-box',
    cursor: 'pointer',
  };

  return (
    <div
      className="vouchap-data-table-root"
      style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', width: '100%' }}
    >
      <div style={{ overflowX: 'auto', flex: 1, minHeight: 0, width: '100%' }}>
        <table
          style={tableStyle}
          className={
            'data-table-body' +
            (selectable && selectableRevealOnHover && selectedSet.size === 0 ? ' data-table-checkbox-reveal-on-hover' : '')
          }
          id="data-table-body"
        >
          <thead
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 10,
              backgroundColor: TABLE_HEADER_BG,
            }}
            id="data-table-thead"
          >
            <tr>
              <th style={{ ...thStyle, width: 40, minWidth: 40, padding: '8px' }}>
                <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' }}>
                  {selectable ? (
                    <div
                      style={{
                        width: 20,
                        height: 16,
                        marginRight: 4,
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        display: 'flex',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={allSelected}
                        onChange={(e) => {
                          e.stopPropagation();
                          if (!selectable) return;
                          if (allSelected) setSelected([]);
                          else setSelected(allSelectableKeys);
                        }}
                        style={{
                          cursor: 'pointer',
                          width: 16,
                          height: 16,
                          opacity: !selectableRevealOnHover || selectedSet.size > 0 ? 1 : 0,
                          transition: selectableRevealOnHover ? 'opacity 0.15s ease' : undefined,
                          pointerEvents: !selectableRevealOnHover || selectedSet.size > 0 ? 'auto' : 'none',
                        }}
                      />
                    </div>
                  ) : null}
                  <div ref={pickerWrapRef} style={{ position: 'relative' }} id="data-table-column-picker-wrap">
                    <button
                      type="button"
                      onClick={() => setShowColumnPicker((v) => !v)}
                      style={{ padding: 4, border: 'none', background: 'transparent', cursor: 'pointer', lineHeight: 0 }}
                      aria-label="Column settings"
                    >
                      <SettingOutlined style={{ fontSize: 18, color: '#636E72' }} />
                    </button>
                    {showColumnPicker && dropdownRect && document.body
                      ? createPortal(
                          <div
                            id="data-table-column-picker-dropdown"
                            style={{
                              ...WEB_POPOVER.container,
                              left: dropdownRect.left,
                              top: dropdownRect.top,
                            }}
                          >
                            <div style={{ marginBottom: 4 }}>
                              <div style={{ ...WEB_POPOVER.title, marginBottom: 4, lineHeight: '20px' }}>Columns</div>
                              <div style={{ ...WEB_POPOVER.hint, lineHeight: '18px' }}>
                                Drag to reorder. Toggle to show/hide.
                              </div>
                            </div>
                            <div style={{ maxHeight: 320, overflowY: 'auto' }}>
                              {displayOrder.map((id, idx) => {
                                const col = idToColumn.get(id);
                                if (!col) return null;
                                const isVisible = visibleIds.has(id);
                                const originalIndex = orderIds.indexOf(id);
                                const isDragging = draggedIndex !== null && orderIds[draggedIndex] === id;
                                return (
                                  <div
                                    key={id}
                                    draggable
                                    data-drop-index={idx}
                                    onDragStart={(e: React.DragEvent) => {
                                      setDraggedIndex(originalIndex);
                                      setDropTargetIndex(null);
                                      e.dataTransfer?.setData('text/plain', id);
                                      e.dataTransfer && (e.dataTransfer.effectAllowed = 'move');
                                    }}
                                    onDragOver={(e) => {
                                      e.preventDefault();
                                      e.dataTransfer && (e.dataTransfer.dropEffect = 'move');
                                      setDropTargetIndex(idx);
                                    }}
                                    onDrop={(e) => {
                                      e.preventDefault();
                                      const toIndex = parseInt(
                                        (e.currentTarget?.getAttribute?.('data-drop-index') ?? '') || '-1',
                                        10,
                                      );
                                      if (draggedIndex != null && toIndex >= 0 && draggedIndex !== toIndex) {
                                        reorderColumns(draggedIndex, toIndex);
                                      }
                                      setDraggedIndex(null);
                                      setDropTargetIndex(null);
                                    }}
                                    onDragEnd={() => {
                                      setDraggedIndex(null);
                                      setDropTargetIndex(null);
                                    }}
                                    style={{
                                      display: 'flex',
                                      flexDirection: 'row',
                                      alignItems: 'center',
                                      paddingTop: 10,
                                      paddingBottom: 10,
                                      paddingLeft: 12,
                                      paddingRight: 12,
                                      opacity: isDragging ? 0.6 : 1,
                                      cursor: 'grab',
                                      backgroundColor: dropTargetIndex === idx ? WEB_POPOVER.optionBgSelected : 'transparent',
                                      borderRadius: 8,
                                    }}
                                  >
                                    <div
                                      style={{
                                        display: 'flex',
                                        flexDirection: 'row',
                                        alignItems: 'center',
                                        flex: 1,
                                      }}
                                    >
                                      <span style={{ marginRight: 6, color: '#95A5A6', display: 'inline-flex' }}>
                                        <HolderOutlined />
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => toggleColumn(id)}
                                        style={{
                                          display: 'flex',
                                          flexDirection: 'row',
                                          alignItems: 'center',
                                          flex: 1,
                                          border: 'none',
                                          background: 'transparent',
                                          cursor: 'pointer',
                                          padding: 0,
                                        }}
                                      >
                                        <span
                                          style={{
                                            width: 18,
                                            height: 18,
                                            borderRadius: 4,
                                            border: '2px solid #BDC3C7',
                                            marginRight: 8,
                                            justifyContent: 'center',
                                            alignItems: 'center',
                                            display: 'inline-flex',
                                            backgroundColor: isVisible ? '#6C5CE7' : 'transparent',
                                            borderColor: isVisible ? '#6C5CE7' : '#BDC3C7',
                                          }}
                                        >
                                          {isVisible ? (
                                            <CheckOutlined style={{ fontSize: 12, color: '#fff' }} />
                                          ) : null}
                                        </span>
                                        <span
                                          style={{
                                            fontSize: 13,
                                            color: '#2D3436',
                                            fontWeight: 500,
                                          }}
                                        >
                                          {col.label}
                                        </span>
                                      </button>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>,
                          document.body,
                        )
                      : null}
                  </div>
                </div>
              </th>
              {orderedVisibleColumns.map((col, colIdx) => {
                const isSortable = !!onSort && !!col.getSortValue;
                const isActive = sortKey === col.id;
                const nextDir = isActive && sortDirection === 'asc' ? 'desc' : 'asc';
                return (
                  <th
                    key={col.id}
                    data-column-id={col.id}
                    style={{
                      ...thStyle,
                      ...columnWidthStyle(col),
                      ...(col.maxWidth != null ? { maxWidth: col.maxWidth } : {}),
                      cursor: isSortable ? 'pointer' : 'default',
                      userSelect: 'none',
                      position: 'relative',
                    }}
                    onClick={
                      isSortable
                        ? () => {
                            if (columnResizingRef.current) {
                              columnResizingRef.current = false;
                              return;
                            }
                            onSort!(col.id, nextDir);
                          }
                        : undefined
                    }
                    role={isSortable ? 'button' : undefined}
                  >
                    <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      <span style={{ flexShrink: 0, overflow: 'hidden', textOverflow: 'ellipsis' }}>{col.label}</span>
                      {isSortable && isActive ? (
                        <span style={{ flexShrink: 0, color: '#6C5CE7', fontSize: 12 }}>
                          {sortDirection === 'desc' ? <CaretUpOutlined /> : <CaretDownOutlined />}
                        </span>
                      ) : null}
                    </div>
                    <div
                      style={{
                        position: 'absolute',
                        right: 0,
                        top: 0,
                        bottom: 0,
                        width: 4,
                        cursor: 'col-resize',
                        backgroundColor: 'rgba(222, 226, 230, 0.3)',
                        borderRight: '1px solid rgba(173, 181, 189, 0.5)',
                        transition: 'background-color 0.15s ease',
                      }}
                      onClick={(e) => {
                        e.stopPropagation();
                        e.preventDefault();
                      }}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        columnResizingRef.current = true;
                        const th = e.currentTarget.parentElement as HTMLElement;
                        if (!th) return;
                        const startX = e.clientX;
                        const startWidth = th.offsetWidth;
                        const minW = col.minWidth ?? 90;
                        const handleMouseMove = (moveE: MouseEvent) => {
                          const diff = moveE.clientX - startX;
                          const newWidth = Math.max(minW, startWidth + diff);
                          th.style.width = `${newWidth}px`;
                          th.style.minWidth = `${newWidth}px`;
                          const tableEl = th.closest('table');
                          if (tableEl) {
                            const tds = tableEl.querySelectorAll(`td:nth-child(${colIdx + 2})`);
                            tds.forEach((td) => {
                              const cell = td as HTMLElement;
                              cell.style.width = `${newWidth}px`;
                              cell.style.minWidth = `${newWidth}px`;
                            });
                          }
                        };
                        const handleMouseUp = () => {
                          document.removeEventListener('mousemove', handleMouseMove);
                          document.removeEventListener('mouseup', handleMouseUp);
                          document.body.style.cursor = '';
                          document.body.style.userSelect = '';
                          const final = clampDataTableColumnWidth(col, th.offsetWidth);
                          th.style.width = `${final}px`;
                          th.style.minWidth = `${final}px`;
                          const tableEl = th.closest('table');
                          if (tableEl) {
                            const tds = tableEl.querySelectorAll(`td:nth-child(${colIdx + 2})`);
                            tds.forEach((td) => {
                              const cell = td as HTMLElement;
                              cell.style.width = `${final}px`;
                              cell.style.minWidth = `${final}px`;
                            });
                          }
                          onColumnWidthChange?.(col.id, final);
                          setTimeout(() => {
                            columnResizingRef.current = false;
                          }, 0);
                        };
                        document.addEventListener('mousemove', handleMouseMove);
                        document.addEventListener('mouseup', handleMouseUp);
                        document.body.style.cursor = 'col-resize';
                        document.body.style.userSelect = 'none';
                      }}
                      onMouseEnter={(e) => {
                        const el = e.currentTarget as HTMLElement;
                        el.style.backgroundColor = 'rgba(108, 92, 231, 0.15)';
                        el.style.borderRight = '1px solid rgba(108, 92, 231, 0.4)';
                      }}
                      onMouseLeave={(e) => {
                        const el = e.currentTarget as HTMLElement;
                        el.style.backgroundColor = 'rgba(222, 226, 230, 0.3)';
                        el.style.borderRight = '1px solid rgba(173, 181, 189, 0.5)';
                      }}
                    />
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {data.length === 0 ? (
              <tr>
                <td
                  colSpan={orderedVisibleColumns.length + 1}
                  style={{ ...tdStyle, textAlign: 'center', color: '#95A5A6', paddingTop: 32, paddingBottom: 32 }}
                >
                  {emptyMessage}
                </td>
              </tr>
            ) : sections ? (
              sections.map((section, sectionIdx) => {
                const isCollapsed = collapsedSections.has(sectionIdx);
                const sectionRowKeys = section.data.map((row) => keyExtractor(row));
                const sectionAllSelected =
                  selectable && sectionRowKeys.length > 0 && sectionRowKeys.every((k) => selectedSet.has(k));
                return (
                  <React.Fragment key={`section-${sectionIdx}`}>
                    <tr
                      className="data-table-section-header"
                      onClick={() => toggleSection(sectionIdx)}
                      style={{ cursor: 'pointer' }}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          toggleSection(sectionIdx);
                        }
                      }}
                    >
                      <td style={{ ...tdStyle, width: 40, minWidth: 40, padding: '0 8px' }}>
                        {selectable ? (
                          <input
                            type="checkbox"
                            checked={sectionAllSelected}
                            onChange={(e) => {
                              e.stopPropagation();
                              const next = new Set(selectedSet);
                              if (sectionAllSelected) sectionRowKeys.forEach((k) => next.delete(k));
                              else sectionRowKeys.forEach((k) => next.add(k));
                              setSelected(Array.from(next));
                            }}
                            onClick={(e) => e.stopPropagation()}
                            style={{ cursor: 'pointer', width: 16, height: 16 }}
                          />
                        ) : null}
                      </td>
                      <td colSpan={orderedVisibleColumns.length} style={sectionHeaderStyle}>
                        <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap' }}>
                          <span style={{ color: '#636E72', marginRight: 4, display: 'inline-flex' }}>
                            {isCollapsed ? <RightOutlined /> : <DownOutlined />}
                          </span>
                          <span style={{ fontSize: 13, fontWeight: 600, color: '#495057', marginRight: 8 }}>
                            {section.title}
                          </span>
                          <div style={{ display: 'flex', flexDirection: 'row', alignItems: 'center', gap: 12, marginLeft: 4 }}>
                            {section.count != null && section.countLabel != null ? (
                              <span style={{ fontSize: 13, color: '#636E72' }}>
                                {section.count} {section.countLabel}
                              </span>
                            ) : null}
                            {section.totalAmount != null && section.totalAmount > 0 && section.currency != null ? (
                              <span
                                style={{
                                  fontSize: 13,
                                  fontWeight: 600,
                                  color: section.amountColor ?? '#2D3436',
                                }}
                              >
                                {formatSectionAmount(section.totalAmount, section.currency)}
                              </span>
                            ) : null}
                          </div>
                        </div>
                      </td>
                    </tr>
                    {!isCollapsed
                      ? section.data.map((row) => {
                          const key = keyExtractor(row);
                          return (
                            <tr
                              key={key}
                              onClick={() => onRowPress?.(row)}
                              style={{
                                cursor: onRowPress ? 'pointer' : 'default',
                                backgroundColor: TABLE_ROW_BG,
                                height: 40,
                              }}
                              className={`data-table-data-row ${onRowPress ? 'data-table-row-hover' : ''} ${getRowClassName?.(row) ?? ''}`.trim()}
                            >
                              <td style={{ ...tdStyle, width: 40, minWidth: 40, padding: '0 8px' }}>
                                {selectable ? (
                                  <input
                                    type="checkbox"
                                    checked={selectedSet.has(key)}
                                    onChange={(e) => {
                                      e.stopPropagation();
                                      const next = new Set(selectedSet);
                                      if (next.has(key)) next.delete(key);
                                      else next.add(key);
                                      setSelected(Array.from(next));
                                    }}
                                    onClick={(e) => e.stopPropagation()}
                                    style={{ cursor: 'pointer', width: 16, height: 16 }}
                                  />
                                ) : null}
                              </td>
                              {orderedVisibleColumns.map((c) => (
                                <td
                                  key={c.id}
                                  style={{
                                    ...tdStyle,
                                    ...columnWidthStyle(c),
                                    ...(c.maxWidth != null ? { maxWidth: c.maxWidth } : {}),
                                  }}
                                  onClick={c.stopRowPress ? (ev: React.MouseEvent) => ev.stopPropagation() : undefined}
                                >
                                  <div>{c.getValue(row)}</div>
                                </td>
                              ))}
                            </tr>
                          );
                        })
                      : null}
                  </React.Fragment>
                );
              })
            ) : (
              data.map((row) => {
                const key = keyExtractor(row);
                return (
                  <tr
                    key={key}
                    onClick={() => onRowPress?.(row)}
                    style={{
                      cursor: onRowPress ? 'pointer' : 'default',
                      backgroundColor: TABLE_ROW_BG,
                      height: 40,
                    }}
                    className={`data-table-data-row ${onRowPress ? 'data-table-row-hover' : ''} ${getRowClassName?.(row) ?? ''}`.trim()}
                  >
                    <td style={{ ...tdStyle, width: 40, minWidth: 40, padding: '0 8px' }}>
                      {selectable ? (
                        <input
                          type="checkbox"
                          checked={selectedSet.has(key)}
                          onChange={(e) => {
                            e.stopPropagation();
                            const next = new Set(selectedSet);
                            if (next.has(key)) next.delete(key);
                            else next.add(key);
                            setSelected(Array.from(next));
                          }}
                          onClick={(e) => e.stopPropagation()}
                          style={{ cursor: 'pointer', width: 16, height: 16 }}
                        />
                      ) : null}
                    </td>
                    {orderedVisibleColumns.map((c) => (
                      <td
                        key={c.id}
                        style={{
                          ...tdStyle,
                          ...columnWidthStyle(c),
                          ...(c.maxWidth != null ? { maxWidth: c.maxWidth } : {}),
                        }}
                        onClick={c.stopRowPress ? (ev: React.MouseEvent) => ev.stopPropagation() : undefined}
                      >
                        <div>{c.getValue(row)}</div>
                      </td>
                    ))}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <TableGlobalStyles />
    </div>
  );
}
