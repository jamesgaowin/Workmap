import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Copy, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  DownOutlined,
  RightOutlined,
  PlusOutlined,
  ArrowUpOutlined,
} from '@ant-design/icons';
import { message } from 'antd';
import { ReactFlowProvider } from '@xyflow/react';
import { useWorkspace } from '@/context/WorkspaceContext';
import { defaultMindMapDocument } from '@/lib/mind-map-document';
import { toErrorMessage } from '@/lib/supabase-error';
import { MindMapEditorPage } from '@/pages/mind-map/MindMapEditorPage';
import {
  createFolder as createWorkmapFolder,
  createMindMap,
  deleteFolder,
  deleteMindMap,
  getFolders,
  getMindMapById,
  getMindMapsInFolder,
  isWorkmapSchemaError,
  moveFolder,
  moveMindMap,
  renameFolder,
  renameMindMap,
} from '@/lib/workmap';
import folderClosedIcon from '@/assets/workmap-icons/folder-closed.svg';
import folderOpenIcon from '@/assets/workmap-icons/folder-open.svg';
import mapFileIcon from '@/assets/workmap-icons/mindmap-file.svg';
import recycleFolderIcon from '@/assets/workmap-icons/recycle-folder.svg';

type FolderTreeNode = {
  id: string | null;
  name: string;
  kind: 'root' | 'folder' | 'map';
  children: FolderTreeNode[];
};

type PendingCreate = {
  kind: 'folder' | 'map';
  parentId: string | null;
  value: string;
};

const RECYCLE_BIN_INTERNAL_NAME = '__system_recycle_bin__';

export function ProjectMapPage() {
  const { workspaceId, session } = useWorkspace();
  const [drawerOpen, setDrawerOpen] = useState(true);

  const [treeRoot, setTreeRoot] = useState<FolderTreeNode>({ id: null, name: 'Root', kind: 'root', children: [] });
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(new Set());
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [selectedMapId, setSelectedMapId] = useState<string | null>(null);
  const [selectedMapName, setSelectedMapName] = useState<string>('Work Map');
  const [workmapLoading, setWorkmapLoading] = useState(false);
  const [workmapSchemaHint, setWorkmapSchemaHint] = useState<string | null>(null);
  const [recycleBinNode, setRecycleBinNode] = useState<FolderTreeNode | null>(null);
  const [pendingCreate, setPendingCreate] = useState<PendingCreate | null>(null);
  const [pendingRename, setPendingRename] = useState<{ id: string; kind: 'folder' | 'map'; value: string } | null>(null);
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [recycleOpen, setRecycleOpen] = useState(false);
  const [chatHomeDraft, setChatHomeDraft] = useState('');
  const [error, setError] = useState<string | null>(null);
  const workmapCurrentFolderId = activeFolderId;
  const selectedMapIdRef = useRef<string | null>(null);

  useEffect(() => {
    selectedMapIdRef.current = selectedMapId;
  }, [selectedMapId]);

  const loadWorkmap = useCallback(async () => {
    setWorkmapLoading(true);
    setError(null);
    setWorkmapSchemaHint(null);
    try {
      let recycleFolderId: string | null = null;
      const rootFolders = await getFolders(workspaceId, null);
      let recycleFolder = rootFolders.find((f) => f.name === RECYCLE_BIN_INTERNAL_NAME) || null;
      if (!recycleFolder) {
        recycleFolder = await createWorkmapFolder(workspaceId, RECYCLE_BIN_INTERNAL_NAME, null, session.user.id);
      }
      recycleFolderId = recycleFolder.id;

      const buildFolderTree = async (folderId: string | null, folderName: string): Promise<FolderTreeNode> => {
        const [folders, maps] = await Promise.all([
          getFolders(workspaceId, folderId),
          getMindMapsInFolder(workspaceId, folderId),
        ]);
        const folderChildren = await Promise.all(
          folders.map((f) => buildFolderTree(f.id, f.name?.trim() || 'Untitled folder')),
        );
        const mapChildren: FolderTreeNode[] = maps.map((m) => ({
          id: m.id,
          name: m.name?.trim() || 'Untitled mind map',
          kind: 'map',
          children: [],
        }));
        return {
          id: folderId,
          name: folderName,
          kind: folderId ? 'folder' : 'root',
          children: [...folderChildren, ...mapChildren],
        };
      };

      const root = await buildFolderTree(null, 'Root');
      const normalChildren = root.children.filter((child) => !(child.kind === 'folder' && child.id === recycleFolderId));
      const recycleNode = root.children.find((child) => child.kind === 'folder' && child.id === recycleFolderId) ?? null;
      setTreeRoot({ ...root, children: normalChildren });
      setRecycleBinNode(recycleNode ? { ...recycleNode, name: 'Recycle Bin' } : null);

      const hasMapId = (node: FolderTreeNode, id: string): boolean => {
        for (const child of node.children) {
          if (child.kind === 'map' && child.id === id) return true;
          if (child.kind !== 'map' && hasMapId(child, id)) return true;
        }
        return false;
      };

      const currentSelectedMapId = selectedMapIdRef.current;
      const selectedStillExists = currentSelectedMapId ? hasMapId({ ...root, children: normalChildren }, currentSelectedMapId) : false;
      if (!selectedStillExists) {
        setSelectedMapId(null);
        setSelectedMapName('Work Map');
      }
    } catch (e) {
      setTreeRoot({ id: null, name: 'Root', kind: 'root', children: [] });
      setRecycleBinNode(null);
      if (isWorkmapSchemaError(e)) {
        setWorkmapSchemaHint(
          'Expose the workmap schema in Supabase: Dashboard → Settings → API → Exposed schemas → add workmap, then reload.',
        );
      } else {
        setError(toErrorMessage(e, 'Could not load workspace mind maps.'));
      }
    } finally {
      setWorkmapLoading(false);
    }
  }, [session.user.id, workspaceId]);

  useEffect(() => {
    setExpandedFolderIds(new Set());
    setActiveFolderId(null);
    setSelectedMapId(null);
    setSelectedMapName('Work Map');
    setRecycleOpen(false);
  }, [workspaceId]);

  useEffect(() => {
    void loadWorkmap();
  }, [loadWorkmap]);

  const submitPendingCreate = async () => {
    if (!pendingCreate || submitting) return;
    const name = pendingCreate.value.trim() || (pendingCreate.kind === 'folder' ? 'Untitled folder' : 'Untitled mind map');
    setSubmitting(true);
    try {
      if (pendingCreate.kind === 'folder') {
        await createWorkmapFolder(workspaceId, name, pendingCreate.parentId, session.user.id);
        message.success('Folder created.');
      } else {
        const doc = defaultMindMapDocument(name);
        const row = await createMindMap(workspaceId, name, pendingCreate.parentId, session.user.id, doc);
        setSelectedMapId(row.id);
        setSelectedMapName(row.name);
        message.success('Mind map created.');
      }
      setPendingCreate(null);
      await loadWorkmap();
    } catch (e) {
      setError(toErrorMessage(e, 'Could not create item.'));
    } finally {
      setSubmitting(false);
    }
  };

  const submitPendingRename = async () => {
    if (!pendingRename || submitting) return;
    const name = pendingRename.value.trim();
    if (!name) return;
    setSubmitting(true);
    try {
      if (pendingRename.kind === 'folder') await renameFolder(pendingRename.id, name);
      else await renameMindMap(pendingRename.id, name);
      if (pendingRename.kind === 'map' && selectedMapId === pendingRename.id) setSelectedMapName(name);
      setPendingRename(null);
      await loadWorkmap();
    } catch (e) {
      setError(toErrorMessage(e, 'Could not rename item.'));
    } finally {
      setSubmitting(false);
    }
  };

  const toggleFolder = (folderId: string) => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const moveFolderToRecycle = async (folderId: string) => {
    if (!recycleBinNode?.id) return;
    if (folderId === recycleBinNode.id) return;
    await moveFolder(folderId, recycleBinNode.id);
  };

  const moveMapToRecycle = async (mindMapId: string) => {
    if (!recycleBinNode?.id) return;
    await moveMindMap(mindMapId, recycleBinNode.id);
  };

  const permanentlyDeleteFolder = async (folderId: string) => {
    await deleteFolder(folderId);
  };

  const permanentlyDeleteMap = async (mindMapId: string) => {
    await deleteMindMap(mindMapId);
  };

  const clearRecycleBin = async () => {
    if (!recycleBinNode || recycleBinNode.children.length === 0) return;
    if (!window.confirm('Permanently delete all items in Recycle Bin? This cannot be undone.')) return;
    try {
      for (const child of recycleBinNode.children) {
        if (!child.id) continue;
        if (child.kind === 'folder') await permanentlyDeleteFolder(child.id);
        if (child.kind === 'map') await permanentlyDeleteMap(child.id);
      }
      message.success('Recycle bin cleared.');
      if (selectedMapId && recycleBinNode.children.some((n) => n.kind === 'map' && n.id === selectedMapId)) {
        setSelectedMapId(null);
        setSelectedMapName('Work Map');
      }
      await loadWorkmap();
    } catch (e) {
      setError(toErrorMessage(e, 'Could not clear recycle bin.'));
    }
  };

  const duplicateMindMapInPlace = async (mindMapId: string, targetFolderId: string | null) => {
    const source = await getMindMapById(mindMapId);
    const copyName = `${source.name} (Copy)`;
    const row = await createMindMap(
      source.workspace_id,
      copyName,
      targetFolderId,
      session.user.id,
      source.mind_map_document as any,
    );
    return row;
  };

  const duplicateFolderTree = async (sourceNode: FolderTreeNode, targetParentId: string | null) => {
    if (!sourceNode.id || sourceNode.kind !== 'folder') return null;
    const copiedFolder = await createWorkmapFolder(
      workspaceId,
      `${sourceNode.name} (Copy)`,
      targetParentId,
      session.user.id,
    );
    for (const child of sourceNode.children) {
      if (child.kind === 'map' && child.id) {
        const mapSource = await getMindMapById(child.id);
        await createMindMap(
          workspaceId,
          `${child.name} (Copy)`,
          copiedFolder.id,
          session.user.id,
          mapSource.mind_map_document as any,
        );
      }
      if (child.kind === 'folder') {
        await duplicateFolderTree(child, copiedFolder.id);
      }
    }
    return copiedFolder;
  };

  const openCreateRow = (kind: 'folder' | 'map') => {
    setPendingRename(null);
    setRowMenuId(null);
    setPendingCreate({ kind, parentId: workmapCurrentFolderId, value: '' });
  };

  const recentMaps = useMemo(() => {
    const acc: FolderTreeNode[] = [];
    const walk = (node: FolderTreeNode) => {
      for (const child of node.children) {
        if (child.kind === 'map') acc.push(child);
        else walk(child);
      }
    };
    walk(treeRoot);
    return acc;
  }, [treeRoot]);
  const recentCols = useMemo(() => {
    const slice = recentMaps.slice(0, 12);
    const mid = Math.ceil(slice.length / 2);
    return { left: slice.slice(0, mid), right: slice.slice(mid) };
  }, [recentMaps]);

  const renderCreateRow = (depth: number): JSX.Element | null => {
    if (!pendingCreate) return null;
    return (
      <li key={`create-${pendingCreate.kind}-${pendingCreate.parentId ?? 'root'}`} className="aimlink-sidebar-menu project-map-tree__menu">
        <div className="aimlink-sidebar-menu-wrapper project-map-tree__row-edit" style={{ paddingLeft: `${16 + depth * 16}px` }}>
          {pendingCreate.kind === 'folder' ? <img src={folderClosedIcon} alt="" className="aimlink-sidebar-menu-icon project-map-icon-img" /> : <img src={mapFileIcon} alt="" className="aimlink-sidebar-menu-icon project-map-icon-img" />}
          <input
            className="project-map-tree__input"
            placeholder={pendingCreate.kind === 'folder' ? 'Folder name' : 'Mind map name'}
            value={pendingCreate.value}
            onChange={(e) => setPendingCreate((prev) => (prev ? { ...prev, value: e.target.value } : prev))}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void submitPendingCreate();
              if (e.key === 'Escape') setPendingCreate(null);
            }}
            autoFocus
          />
          <button type="button" className="project-map-row-btn" onClick={() => void submitPendingCreate()} title="Confirm"><Check size={14} /></button>
          <button type="button" className="project-map-row-btn" onClick={() => setPendingCreate(null)} title="Cancel"><X size={14} /></button>
        </div>
      </li>
    );
  };

  const renderChildren = (
    children: FolderTreeNode[],
    depth: number,
    parentId: string | null,
    inRecycleBin: boolean = false,
  ): JSX.Element[] => {
    const rows: JSX.Element[] = [];
    if (pendingCreate && pendingCreate.parentId === parentId) {
      const createRow = renderCreateRow(depth);
      if (createRow) rows.push(createRow);
    }
    for (const child of children) {
      if (child.kind === 'map') {
        const isRenaming = !inRecycleBin && pendingRename?.id === child.id && pendingRename.kind === 'map';
        const isMenuOpen = !inRecycleBin && rowMenuId === `map-${child.id}`;
        rows.push(
          <li key={`map-${child.id}`} className={`aimlink-sidebar-menu project-map-tree__menu project-map-tree__menu--map${selectedMapId === child.id ? ' aimlink-sidebar-menu-selected' : ''}`}>
            <div className="aimlink-sidebar-menu-wrapper" style={{ paddingLeft: `${16 + depth * 16}px` }}>
              <button
                type="button"
                className="project-map-tree__main-hit"
                onClick={() => {
                  if (!child.id) return;
                  setSelectedMapId(child.id);
                  setSelectedMapName(child.name);
                }}
              >
                <img src={mapFileIcon} alt="" className="aimlink-sidebar-menu-icon project-map-icon-img" />
                {isRenaming ? (
                  <input
                    className="project-map-tree__input"
                    value={pendingRename.value}
                    onChange={(e) => setPendingRename((prev) => (prev ? { ...prev, value: e.target.value } : prev))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void submitPendingRename();
                      if (e.key === 'Escape') setPendingRename(null);
                    }}
                    autoFocus
                  />
                ) : (
                  <div className="aimlink-sidebar-menu-title aimlink-ellipsis">{child.name}</div>
                )}
              </button>
              <div className="project-map-tree__ops">
                {inRecycleBin ? (
                  <button
                    type="button"
                    className="project-map-row-btn danger"
                    onClick={() => {
                      if (!child.id) return;
                      const mapId = child.id;
                      void (async () => {
                        try {
                          await permanentlyDeleteMap(mapId);
                          message.success('Permanently deleted.');
                          if (selectedMapId === mapId) {
                            setSelectedMapId(null);
                            setSelectedMapName('Work Map');
                          }
                          await loadWorkmap();
                        } catch (e) {
                          setError(toErrorMessage(e, 'Could not permanently delete map.'));
                        }
                      })();
                    }}
                    title="Delete permanently"
                  >
                    <Trash2 size={13} />
                  </button>
                ) : isRenaming ? (
                  <>
                    <button type="button" className="project-map-row-btn" onClick={() => void submitPendingRename()} title="Confirm"><Check size={14} /></button>
                    <button type="button" className="project-map-row-btn" onClick={() => setPendingRename(null)} title="Cancel"><X size={14} /></button>
                  </>
                ) : (
                  <>
                    <button type="button" className="project-map-row-btn" onClick={() => setRowMenuId(isMenuOpen ? null : `map-${child.id}`)} title="Actions"><MoreHorizontal size={14} /></button>
                    {isMenuOpen ? (
                      <div className="project-map-row-menu">
                        <button type="button" onClick={() => { if (child.id) setPendingRename({ id: child.id, kind: 'map', value: child.name }); setRowMenuId(null); }}><Pencil size={13} />Rename</button>
                        <button type="button" onClick={() => { if (!child.id) return; const mapId = child.id; void (async () => { try { const parentFolder = activeFolderId; await duplicateMindMapInPlace(mapId, parentFolder); message.success('Map copied.'); await loadWorkmap(); } catch (e) { setError(toErrorMessage(e, 'Could not copy map.')); }})(); setRowMenuId(null); }}><Copy size={13} />Copy</button>
                        <button type="button" onClick={() => { if (!child.id) return; const mapId = child.id; void (async () => { try { await moveMindMap(mapId, workmapCurrentFolderId); message.success('Map moved.'); await loadWorkmap(); } catch (e) { setError(toErrorMessage(e, 'Could not move map.')); }})(); setRowMenuId(null); }}><img src={folderClosedIcon} alt="" className="project-map-menu-icon-img" />Move to current</button>
                        <button type="button" className="danger" onClick={() => { if (!child.id) return; const mapId = child.id; void (async () => { try { if (inRecycleBin) { await permanentlyDeleteMap(mapId); message.success('Permanently deleted.'); if (selectedMapId === mapId) { setSelectedMapId(null); setSelectedMapName('Work Map'); } } else { await moveMapToRecycle(mapId); message.success('Moved to recycle bin.'); if (selectedMapId === mapId) { setSelectedMapId(null); setSelectedMapName('Work Map'); } } await loadWorkmap(); } catch (e) { setError(toErrorMessage(e, inRecycleBin ? 'Could not permanently delete map.' : 'Could not move map to recycle bin.')); }})(); setRowMenuId(null); }}><Trash2 size={13} />Delete</button>
                      </div>
                    ) : null}
                  </>
                )}
              </div>
            </div>
          </li>,
        );
        continue;
      }

      const isOpen = child.id ? expandedFolderIds.has(child.id) : true;
      const isRenaming = !inRecycleBin && pendingRename?.id === child.id && pendingRename.kind === 'folder';
      const isMenuOpen = !inRecycleBin && rowMenuId === `folder-${child.id}`;
      rows.push(
        <li key={`folder-${child.id}`} className={`aimlink-sidebar-menu project-map-tree__menu project-map-tree__menu--folder${activeFolderId === child.id ? ' aimlink-sidebar-menu-selected' : ''}`}>
          <div className="aimlink-sidebar-menu-wrapper" style={{ paddingLeft: `${16 + depth * 16}px` }}>
            <button
              type="button"
              className="project-map-tree__main-hit"
              onClick={() => { if (child.id) toggleFolder(child.id); setActiveFolderId(child.id); }}
            >
              {isOpen ? <img src={folderOpenIcon} alt="" className="aimlink-sidebar-menu-icon project-map-icon-img" /> : <img src={folderClosedIcon} alt="" className="aimlink-sidebar-menu-icon project-map-icon-img" />}
              {isRenaming ? (
                <input
                  className="project-map-tree__input"
                  value={pendingRename.value}
                  onChange={(e) => setPendingRename((prev) => (prev ? { ...prev, value: e.target.value } : prev))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void submitPendingRename();
                    if (e.key === 'Escape') setPendingRename(null);
                  }}
                  autoFocus
                />
              ) : (
                <div className="aimlink-sidebar-menu-title aimlink-ellipsis">{child.name}</div>
              )}
            </button>
            <div className="project-map-tree__ops">
              {inRecycleBin ? (
                <button
                  type="button"
                  className="project-map-row-btn danger"
                  onClick={() => {
                    if (!child.id) return;
                    const folderId = child.id;
                    void (async () => {
                      try {
                        await permanentlyDeleteFolder(folderId);
                        message.success('Permanently deleted.');
                        if (activeFolderId === folderId) setActiveFolderId(null);
                        await loadWorkmap();
                      } catch (e) {
                        setError(toErrorMessage(e, 'Could not permanently delete folder.'));
                      }
                    })();
                  }}
                  title="Delete permanently"
                >
                  <Trash2 size={13} />
                </button>
              ) : isRenaming ? (
                <>
                  <button type="button" className="project-map-row-btn" onClick={() => void submitPendingRename()} title="Confirm"><Check size={14} /></button>
                  <button type="button" className="project-map-row-btn" onClick={() => setPendingRename(null)} title="Cancel"><X size={14} /></button>
                </>
              ) : (
                <>
                  <button type="button" className="project-map-row-btn" onClick={() => setRowMenuId(isMenuOpen ? null : `folder-${child.id}`)} title="Actions"><MoreHorizontal size={14} /></button>
                  {isMenuOpen ? (
                    <div className="project-map-row-menu">
                      <button type="button" onClick={() => { if (child.id) setPendingRename({ id: child.id, kind: 'folder', value: child.name }); setRowMenuId(null); }}><Pencil size={13} />Rename</button>
                      <button type="button" onClick={() => { if (child.kind !== 'folder') return; void (async () => { try { await duplicateFolderTree(child, parentId); message.success('Folder copied.'); await loadWorkmap(); } catch (e) { setError(toErrorMessage(e, 'Could not copy folder.')); }})(); setRowMenuId(null); }}><Copy size={13} />Copy</button>
                      <button type="button" onClick={() => { if (!child.id) return; setActiveFolderId(child.id); setPendingCreate({ kind: 'folder', parentId: child.id, value: '' }); setRowMenuId(null); }}><Plus size={13} />New child folder</button>
                      <button type="button" onClick={() => { if (!child.id) return; const folderId = child.id; void (async () => { try { await moveFolder(folderId, workmapCurrentFolderId); message.success('Folder moved.'); await loadWorkmap(); } catch (e) { setError(toErrorMessage(e, 'Could not move folder.')); }})(); setRowMenuId(null); }}><img src={folderClosedIcon} alt="" className="project-map-menu-icon-img" />Move to current</button>
                      <button type="button" className="danger" onClick={() => { if (!child.id) return; const folderId = child.id; void (async () => { try { if (inRecycleBin) { await permanentlyDeleteFolder(folderId); message.success('Permanently deleted.'); if (activeFolderId === folderId) setActiveFolderId(null); } else { await moveFolderToRecycle(folderId); message.success('Moved to recycle bin.'); if (activeFolderId === folderId) setActiveFolderId(null); } await loadWorkmap(); } catch (e) { setError(toErrorMessage(e, inRecycleBin ? 'Could not permanently delete folder.' : 'Could not move folder to recycle bin.')); }})(); setRowMenuId(null); }}><Trash2 size={13} />Delete</button>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </div>
        </li>,
      );
      if (isOpen) rows.push(...renderChildren(child.children, depth + 1, child.id, inRecycleBin));
    }
    return rows;
  };

  return (
    <div className="aimlink-task project-map-page" aria-busy={workmapLoading}>
            {workmapSchemaHint ? (
        <div className="project-map-error">
          <strong>Schema setup:</strong> {workmapSchemaHint}
          <button type="button" onClick={() => setWorkmapSchemaHint(null)}>✕</button>
        </div>
      ) : null}

      {error ? (
        <div className="project-map-error">
          <strong>Error:</strong> {error}
          <button type="button" onClick={() => setError(null)}>✕</button>
        </div>
      ) : null}

      <div className="project-map-split">
        <div className={`aimlink-drawer aimlink-drawer-static project-map-drawer ${!drawerOpen ? 'aimlink-drawer-hidden' : ''}`}>
          <button
            type="button"
            className="aimlink-drawer-collapse"
            onClick={() => setDrawerOpen((v) => !v)}
            title={drawerOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-expanded={drawerOpen}
          >
            <span className="aimlink-drawer-collapse-icon" aria-hidden>
              ‹
            </span>
          </button>
          <div className="aimlink-drawer-static-panel">
            <div className="aimlink-project-left">
              <nav className="aimlink-sidebar project-map-sidebar" aria-label="Work Map folders">
                <div className="project-map-sidebar__head">
                  <div className="project-map-sidebar__head-actions">
                    <button
                      type="button"
                      className={`aimlink-operator-create-left project-map-create-btn${pendingCreate?.kind === 'folder' ? ' project-map-create-btn--active' : ''}`}
                      aria-pressed={pendingCreate?.kind === 'folder'}
                      title="New folder"
                      onClick={() => openCreateRow('folder')}
                    >
                      <PlusOutlined />
                      <span>Folder</span>
                    </button>
                    <button
                      type="button"
                      className={`aimlink-operator-create-left project-map-create-btn${pendingCreate?.kind === 'map' ? ' project-map-create-btn--active' : ''}`}
                      aria-pressed={pendingCreate?.kind === 'map'}
                      title="New mind map"
                      onClick={() => openCreateRow('map')}
                    >
                      <PlusOutlined />
                      <span>Mind map</span>
                    </button>
                  </div>
                </div>
                <ul className="aimlink-sidebar-wrapper project-map-tree">{renderChildren(treeRoot.children, 0, null)}</ul>
                <div className={`project-map-sidebar__actions${recycleOpen ? ' is-recycle-open' : ''}`}>
                  <button
                    type="button"
                    className={`project-map-trash-trigger${recycleOpen ? ' project-map-trash-trigger--active' : ''}`}
                    onClick={() => {
                      setRecycleOpen((prev) => !prev);
                      setRowMenuId(null);
                      setPendingCreate(null);
                      setPendingRename(null);
                    }}
                  >
                    <img src={recycleFolderIcon} alt="" className="project-map-trash-icon-img" />
                    <span>Recycle Bin</span>
                    <div className="project-map-trash-trigger__meta">
                      {recycleOpen ? (
                        <button
                          type="button"
                          className="project-map-trash-empty-btn"
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            void clearRecycleBin();
                          }}
                          disabled={!recycleBinNode?.children.length}
                        >
                          Empty
                        </button>
                      ) : (
                        <em>{recycleBinNode?.children.length ?? 0}</em>
                      )}
                      {recycleOpen ? <DownOutlined /> : <RightOutlined />}
                    </div>
                  </button>
                  {recycleOpen ? (
                    <div className="project-map-trash-list-wrap">
                      <ul className="project-map-trash-list">
                        {recycleBinNode ? renderChildren(recycleBinNode.children, 0, recycleBinNode.id, true) : null}
                      </ul>
                    </div>
                  ) : null}
                </div>
              </nav>
            </div>
          </div>
        </div>

        <section className="project-map-main">
          {selectedMapId ? (
            <div className="project-map-main__head">
              <h3>{selectedMapName}</h3>
            </div>
          ) : null}
          {selectedMapId ? (
            <div className="project-map-main__editor">
              <ReactFlowProvider>
                <MindMapEditorPage key={selectedMapId} mindMapId={selectedMapId} embedded />
              </ReactFlowProvider>
            </div>
          ) : (
            <div className="project-map-chat-shell">
              <div className="project-map-chat-shell__recent">
                <div className="project-map-chat-shell__recent-label">Recent</div>
                {recentMaps.length ? (
                  <div className="project-map-chat-shell__recent-cols">
                    <ul>
                      {recentCols.left.map((mapNode) => (
                        <li key={mapNode.id}>
                          <button
                            type="button"
                            onClick={() => {
                              if (!mapNode.id) return;
                              setSelectedMapId(mapNode.id);
                              setSelectedMapName(mapNode.name);
                            }}
                          >
                            {mapNode.name}
                          </button>
                        </li>
                      ))}
                    </ul>
                    <ul>
                      {recentCols.right.map((mapNode) => (
                        <li key={mapNode.id}>
                          <button
                            type="button"
                            onClick={() => {
                              if (!mapNode.id) return;
                              setSelectedMapId(mapNode.id);
                              setSelectedMapName(mapNode.name);
                            }}
                          >
                            {mapNode.name}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="project-map-chat-shell__recent-empty">No recent maps yet.</div>
                )}
              </div>

              <div className="project-map-chat-shell__composer-anchor">
                <div className="project-map-chat-shell__composer">
                  <textarea
                    className="project-map-chat-shell__textarea"
                    rows={3}
                    placeholder="Ask Work Map AI…"
                    value={chatHomeDraft}
                    onChange={(e) => setChatHomeDraft(e.target.value)}
                  />
                  <div className="project-map-chat-shell__composer-row">
                    <span className="project-map-chat-shell__hint-spacer" />
                    <button
                      type="button"
                      className="project-map-chat-shell__submit"
                      title="Send"
                      disabled={!chatHomeDraft.trim()}
                      onClick={() => {
                        void message.info('Work Map AI chat is not wired yet.');
                      }}
                    >
                      <ArrowUpOutlined />
                    </button>
                  </div>
                  <p className="project-map-chat-shell__disclaimer">
                    Tell the AI your work goals and standards, and the model will quickly expand a full project work plan for you.
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
