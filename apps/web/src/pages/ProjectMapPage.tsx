import { useCallback, useEffect, useRef, useState } from 'react';
import { FileText, Folder, FolderOpen, Trash2 } from 'lucide-react';
import { message } from 'antd';
import { ReactFlowProvider } from '@xyflow/react';
import { useWorkspace } from '@/context/WorkspaceContext';
import { defaultMindMapDocument } from '@/lib/mind-map-document';
import { toErrorMessage } from '@/lib/supabase-error';
import { MindMapEditorPage } from '@/pages/mind-map/MindMapEditorPage';
import {
  createFolder as createWorkmapFolder,
  createMindMap,
  deleteFolder as deleteWorkmapFolder,
  deleteMindMap,
  getFolders,
  getMindMapsInFolder,
  isWorkmapSchemaError,
  type WorkmapFolder,
  type WorkmapMindMap,
} from '@/lib/workmap';

type FolderTreeNode = {
  id: string | null;
  name: string;
  kind: 'root' | 'folder' | 'map';
  children: FolderTreeNode[];
};

export function ProjectMapPage() {
  const { workspaceId, session } = useWorkspace();
  const [drawerOpen, setDrawerOpen] = useState(true);

  const [treeRoot, setTreeRoot] = useState<FolderTreeNode>({ id: null, name: 'Root', kind: 'root', children: [] });
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(new Set());
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [selectedMapId, setSelectedMapId] = useState<string | null>(null);
  const [selectedMapName, setSelectedMapName] = useState<string>('Mind map');
  const [workmapLoading, setWorkmapLoading] = useState(false);
  const [workmapSchemaHint, setWorkmapSchemaHint] = useState<string | null>(null);

  const [showWorkmapNewFolder, setShowWorkmapNewFolder] = useState(false);
  const [workmapNewFolderName, setWorkmapNewFolderName] = useState('');
  const [creatingWorkmapFolder, setCreatingWorkmapFolder] = useState(false);

  const [showWorkmapNewMap, setShowWorkmapNewMap] = useState(false);
  const [workmapNewMapName, setWorkmapNewMapName] = useState('');
  const [creatingWorkmapMap, setCreatingWorkmapMap] = useState(false);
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
      setTreeRoot(root);

      const pickFirstMap = (node: FolderTreeNode): FolderTreeNode | null => {
        for (const child of node.children) {
          if (child.kind === 'map') return child;
          const nested = pickFirstMap(child);
          if (nested) return nested;
        }
        return null;
      };

      const hasMapId = (node: FolderTreeNode, id: string): boolean => {
        for (const child of node.children) {
          if (child.kind === 'map' && child.id === id) return true;
          if (child.kind !== 'map' && hasMapId(child, id)) return true;
        }
        return false;
      };

      const currentSelectedMapId = selectedMapIdRef.current;
      const selectedStillExists = currentSelectedMapId ? hasMapId(root, currentSelectedMapId) : false;
      if (!selectedStillExists) {
        const first = pickFirstMap(root);
        if (first?.id) {
          setSelectedMapId(first.id);
          setSelectedMapName(first.name);
        } else {
          setSelectedMapId(null);
          setSelectedMapName('Mind map');
        }
      }
    } catch (e) {
      setTreeRoot({ id: null, name: 'Root', kind: 'root', children: [] });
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
  }, [workspaceId]);

  useEffect(() => {
    setExpandedFolderIds(new Set());
    setActiveFolderId(null);
    setSelectedMapId(null);
  }, [workspaceId]);

  useEffect(() => {
    void loadWorkmap();
  }, [loadWorkmap]);

  const submitWorkmapFolder = async () => {
    const name = workmapNewFolderName.trim() || 'Untitled folder';
    setCreatingWorkmapFolder(true);
    try {
      await createWorkmapFolder(workspaceId, name, workmapCurrentFolderId, session.user.id);
      message.success('Folder created.');
      setShowWorkmapNewFolder(false);
      setShowWorkmapNewMap(false);
      setWorkmapNewFolderName('');
      await loadWorkmap();
    } catch (e) {
      setError(toErrorMessage(e, 'Could not create folder.'));
    } finally {
      setCreatingWorkmapFolder(false);
    }
  };

  const submitWorkmapMindMap = async () => {
    const name = workmapNewMapName.trim() || 'Untitled mind map';
    setCreatingWorkmapMap(true);
    try {
      const doc = defaultMindMapDocument(name);
      const row = await createMindMap(workspaceId, name, workmapCurrentFolderId, session.user.id, doc);
      message.success('Mind map created.');
      setShowWorkmapNewMap(false);
      setShowWorkmapNewFolder(false);
      setWorkmapNewMapName('');
      setSelectedMapId(row.id);
      setSelectedMapName(row.name);
      await loadWorkmap();
    } catch (e) {
      setError(toErrorMessage(e, 'Could not create mind map.'));
    } finally {
      setCreatingWorkmapMap(false);
    }
  };

  const removeWorkmapFolder = (f: WorkmapFolder) => {
    if (!window.confirm(`Delete folder "${f.name}" and its contents?`)) return;
    void (async () => {
      try {
        await deleteWorkmapFolder(f.id);
        message.success('Folder deleted.');
        setActiveFolderId(null);
        await loadWorkmap();
      } catch (e) {
        setError(toErrorMessage(e, 'Could not delete folder.'));
      }
    })();
  };

  const removeWorkmapMindMap = (m: WorkmapMindMap) => {
    if (!window.confirm(`Delete mind map "${m.name}"?`)) return;
    void (async () => {
      try {
        await deleteMindMap(m.id);
        message.success('Mind map deleted.');
        if (selectedMapId === m.id) {
          setSelectedMapId(null);
          setSelectedMapName('Mind map');
        }
        await loadWorkmap();
      } catch (e) {
        setError(toErrorMessage(e, 'Could not delete mind map.'));
      }
    })();
  };

  const toggleFolder = (folderId: string) => {
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const renderTree = (node: FolderTreeNode, depth = 0): JSX.Element[] => {
    const rows: JSX.Element[] = [];
    const children = node.kind === 'root' ? node.children : [node];
    for (const child of children) {
      if (child.kind === 'map') {
        rows.push(
          <li
            key={`map-${child.id}`}
            className={`ant4-sidebar-menu project-map-tree__menu project-map-tree__menu--map${selectedMapId === child.id ? ' ant4-sidebar-menu-selected' : ''}`}
          >
            <div
              className="ant4-sidebar-menu-wrapper"
              role="button"
              tabIndex={0}
              style={{ paddingLeft: `${16 + depth * 16}px` }}
              onClick={() => {
                if (!child.id) return;
                setSelectedMapId(child.id);
                setSelectedMapName(child.name);
              }}
              onKeyDown={(ev) => {
                if (ev.key === 'Enter' || ev.key === ' ') {
                  ev.preventDefault();
                  if (!child.id) return;
                  setSelectedMapId(child.id);
                  setSelectedMapName(child.name);
                }
              }}
            >
              <FileText size={14} className="ant4-sidebar-menu-icon" />
              <div className="ant4-sidebar-menu-title ant4-ellipsis">{child.name}</div>
            </div>
          </li>,
        );
        continue;
      }
      const isOpen = child.id ? expandedFolderIds.has(child.id) : true;
      rows.push(
        <li
          key={`folder-${child.id}`}
          className={`ant4-sidebar-menu project-map-tree__menu project-map-tree__menu--folder${activeFolderId === child.id ? ' ant4-sidebar-menu-selected' : ''}`}
        >
          <div
            className="ant4-sidebar-menu-wrapper"
            role="button"
            tabIndex={0}
            style={{ paddingLeft: `${16 + depth * 16}px` }}
            onClick={() => {
              if (child.id) toggleFolder(child.id);
              setActiveFolderId(child.id);
            }}
            onKeyDown={(ev) => {
              if (ev.key === 'Enter' || ev.key === ' ') {
                ev.preventDefault();
                if (child.id) toggleFolder(child.id);
                setActiveFolderId(child.id);
              }
            }}
          >
            {isOpen ? <FolderOpen size={14} className="ant4-sidebar-menu-icon" /> : <Folder size={14} className="ant4-sidebar-menu-icon" />}
            <div className="ant4-sidebar-menu-title ant4-ellipsis">{child.name}</div>
          </div>
        </li>,
      );
      if (isOpen) rows.push(...renderTree({ ...child, kind: 'root' }, depth + 1));
    }
    return rows;
  };

  return (
    <div className="ant4-task project-map-page">
      {workmapLoading ? <div className="project-map-loading">Loading...</div> : null}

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
        <div className={`ant4-drawer ant4-drawer-static project-map-drawer ${!drawerOpen ? 'ant4-drawer-hidden' : ''}`}>
          <button
            type="button"
            className="ant4-drawer-collapse"
            onClick={() => setDrawerOpen((v) => !v)}
            title={drawerOpen ? 'Collapse sidebar' : 'Expand sidebar'}
            aria-expanded={drawerOpen}
          >
            <span className="ant4-drawer-collapse-icon" aria-hidden>
              ‹
            </span>
          </button>
          <div className="ant4-drawer-static-panel">
            <div className="ant4-project-left">
              <nav className="ant4-sidebar project-map-sidebar" aria-label="Work Map folders">
                <div className="project-map-sidebar__head">
                  <div className="project-map-sidebar__head-actions">
                    <button
                      type="button"
                      className={`btn-icon btn-icon--sidebar${showWorkmapNewFolder ? ' btn-icon--sidebar-active' : ''}`}
                      aria-pressed={showWorkmapNewFolder}
                      title={showWorkmapNewFolder ? 'Close new folder form' : 'New folder'}
                      onClick={() => {
                        if (showWorkmapNewFolder) {
                          setShowWorkmapNewFolder(false);
                          setWorkmapNewFolderName('');
                          return;
                        }
                        setShowWorkmapNewFolder(true);
                        setShowWorkmapNewMap(false);
                        setWorkmapNewFolderName('');
                      }}
                    >
                      <Folder size={14} />
                      <span>New Folder</span>
                    </button>
                    <button
                      type="button"
                      className={`btn-icon btn-icon--sidebar${showWorkmapNewMap ? ' btn-icon--sidebar-active' : ''}`}
                      aria-pressed={showWorkmapNewMap}
                      title={showWorkmapNewMap ? 'Close new map form' : 'New map'}
                      onClick={() => {
                        if (showWorkmapNewMap) {
                          setShowWorkmapNewMap(false);
                          setWorkmapNewMapName('');
                          return;
                        }
                        setShowWorkmapNewMap(true);
                        setShowWorkmapNewFolder(false);
                        setWorkmapNewMapName('');
                      }}
                    >
                      <FileText size={14} />
                      <span>New Map</span>
                    </button>
                  </div>
                </div>
                {(showWorkmapNewFolder || showWorkmapNewMap) ? (
                  <div className="new-item-form project-map-sidebar__new-item-form">
                    <input
                      type="text"
                      placeholder={showWorkmapNewFolder ? 'Folder name' : 'Mind map name'}
                      value={showWorkmapNewFolder ? workmapNewFolderName : workmapNewMapName}
                      onChange={(e) => {
                        if (showWorkmapNewFolder) setWorkmapNewFolderName(e.target.value);
                        else setWorkmapNewMapName(e.target.value);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          if (showWorkmapNewFolder) void submitWorkmapFolder();
                          if (showWorkmapNewMap) void submitWorkmapMindMap();
                        }
                        if (e.key === 'Escape') {
                          setShowWorkmapNewFolder(false);
                          setShowWorkmapNewMap(false);
                          setWorkmapNewFolderName('');
                          setWorkmapNewMapName('');
                        }
                      }}
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => {
                        if (showWorkmapNewFolder) void submitWorkmapFolder();
                        if (showWorkmapNewMap) void submitWorkmapMindMap();
                      }}
                      disabled={
                        (showWorkmapNewFolder && (creatingWorkmapFolder || !workmapNewFolderName.trim()))
                        || (showWorkmapNewMap && (creatingWorkmapMap || !workmapNewMapName.trim()))
                      }
                    >
                      Create
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setShowWorkmapNewFolder(false);
                        setShowWorkmapNewMap(false);
                        setWorkmapNewFolderName('');
                        setWorkmapNewMapName('');
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                ) : null}
                <ul className="ant4-sidebar-wrapper project-map-tree">{renderTree(treeRoot)}</ul>
                <div className="project-map-sidebar__actions">
                  {activeFolderId ? (
                    <button
                      type="button"
                      className="item-action"
                      onClick={() => {
                        const target = treeRoot.children.find((n) => n.id === activeFolderId);
                        if (target && target.kind === 'folder') removeWorkmapFolder({ id: target.id!, name: target.name } as WorkmapFolder);
                      }}
                      title="Delete selected folder"
                    >
                      <Trash2 size={14} /> Folder
                    </button>
                  ) : null}
                  {selectedMapId ? (
                    <button
                      type="button"
                      className="item-action"
                      onClick={() => removeWorkmapMindMap({ id: selectedMapId, name: selectedMapName } as WorkmapMindMap)}
                      title="Delete selected mind map"
                    >
                      <Trash2 size={14} /> Map
                    </button>
                  ) : null}
                </div>
              </nav>
            </div>
          </div>
        </div>

        <section className="project-map-main">
          <div className="project-map-main__head">
            <h3>{selectedMapName}</h3>
          </div>
          {selectedMapId ? (
            <div className="project-map-main__editor">
              <ReactFlowProvider>
                <MindMapEditorPage key={selectedMapId} mindMapId={selectedMapId} embedded />
              </ReactFlowProvider>
            </div>
          ) : (
            <div className="empty-state">
              <p>No map selected.</p>
              <p>Select a map from the left tree to open it here.</p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
