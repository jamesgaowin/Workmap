import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Copy, MoreHorizontal, Pencil, Plus, Trash2, X } from 'lucide-react';
import {
  DownOutlined,
  RightOutlined,
  PlusOutlined,
  ArrowUpOutlined,
} from '@ant-design/icons';
import { message, Spin } from 'antd';
import { generateWorkMapFromGemini } from '@/lib/gemini-work-map-wbs';
import { ReactFlowProvider } from '@xyflow/react';
import { useWorkspace } from '@/context/WorkspaceContext';
import {
  alignMapDocuments,
  packWorkMapFile,
  publishMapSnapshot,
  storedWorkMapPair,
  takeMapSnapshot,
} from '@/lib/map-view-align';
import { toErrorMessage } from '@/lib/supabase-error';
import { FlowchartEditor } from '@/components/flowchart/FlowchartEditor';
import { MindMapEditorPage } from '@/pages/mind-map/MindMapEditorPage';
import {
  createFolder as createWorkmapFolder,
  createMindMap,
  deleteFolder,
  deleteMindMap,
  getFolders,
  getMindMapById,
  getMindMapsInFolder,
  getWorkspaceMembersForMindMap,
  isWorkmapSchemaError,
  moveFolder,
  moveMindMap,
  persistMindMapDocument,
  renameFolder,
  renameMindMap,
  type WorkmapMapKind,
} from '@/lib/workmap';
import { isKeyboardEventFromImeComposition } from '@/lib/keyboard-ime';
import { insertMindMapAiTurn, insertMindMapAiVersion } from '@/lib/workmap-mind-map-ai-thread';
import folderClosedIcon from '@/assets/workmap-icons/folder-closed.svg';
import folderOpenIcon from '@/assets/workmap-icons/folder-open.svg';
import mapFileIcon from '@/assets/workmap-icons/mindmap-file.svg';
import flowchartFileIcon from '@/assets/workmap-icons/flowchart-file.svg';
import newFileIcon from '@/assets/workmap-icons/new-file.svg';
import newFolderIcon from '@/assets/workmap-icons/new-folder.svg';
type FolderTreeNode = {
  id: string | null;
  name: string;
  kind: 'root' | 'folder' | 'map';
  mapKind?: WorkmapMapKind;
  children: FolderTreeNode[];
};

type PendingCreate = {
  kind: 'folder' | 'map';
  mapKind?: WorkmapMapKind;
  parentId: string | null;
  value: string;
};

function iconForMap(kind: WorkmapMapKind | undefined): string {
  return kind === 'flowchart' ? flowchartFileIcon : mapFileIcon;
}

function patchMapKind(node: FolderTreeNode, mapId: string, kind: WorkmapMapKind): FolderTreeNode {
  return {
    ...node,
    mapKind: node.kind === 'map' && node.id === mapId ? kind : node.mapKind,
    children: node.children.map((child) => patchMapKind(child, mapId, kind)),
  };
}

const RECYCLE_BIN_INTERNAL_NAME = '__system_recycle_bin__';

const MIND_MAP_QUERY_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidMindMapQueryParam(raw: string | null): raw is string {
  const t = raw?.trim();
  return !!t && MIND_MAP_QUERY_UUID_RE.test(t);
}

type MindMapDeepLinkPlacement = {
  name: string;
  mapKind: WorkmapMapKind;
  parentFolderId: string | null;
  folderChainToExpand: string[];
  folderNameChain: string[];
  inRecycle: boolean;
};

function findMindMapPlacementInWorkmapTree(
  tree: FolderTreeNode,
  recycleBin: FolderTreeNode | null,
  mapId: string,
): MindMapDeepLinkPlacement | null {
  const visit = (
    node: FolderTreeNode,
    parentFolderId: string | null,
    chain: string[],
    nameChain: string[],
    inRecycle: boolean,
  ): MindMapDeepLinkPlacement | null => {
    for (const child of node.children) {
      if (child.kind === 'map' && child.id === mapId) {
        return {
          name: child.name,
          mapKind: child.mapKind === 'flowchart' ? 'flowchart' : 'mind',
          parentFolderId,
          folderChainToExpand: chain,
          folderNameChain: nameChain,
          inRecycle,
        };
      }
      if (child.kind === 'folder' && child.id) {
        const hit = visit(
          child,
          child.id,
          [...chain, child.id],
          [...nameChain, child.name],
          inRecycle,
        );
        if (hit) return hit;
      }
    }
    return null;
  };

  const main = visit(tree, null, [], [], false);
  if (main) return main;
  if (!recycleBin?.id) return null;
  return visit(recycleBin, recycleBin.id, [recycleBin.id], ['Recycle Bin'], true);
}

export function WorkMapPage() {
  const { workspaceId, session, workMapAiEnabled } = useWorkspace();
  const [drawerOpen, setDrawerOpen] = useState(true);

  const [treeRoot, setTreeRoot] = useState<FolderTreeNode>({ id: null, name: 'Root', kind: 'root', children: [] });
  const [expandedFolderIds, setExpandedFolderIds] = useState<Set<string>>(new Set());
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [selectedMapId, setSelectedMapId] = useState<string | null>(null);
  const [selectedMapKind, setSelectedMapKind] = useState<WorkmapMapKind>('mind');
  const [selectedMapName, setSelectedMapName] = useState<string>('Work Map');
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  /** Initial `true` so `?map=` deep-link effect never runs against an empty tree before the first `loadWorkmap` completes (avoids false "not found" + stripped query). */
  const [workmapLoading, setWorkmapLoading] = useState(true);
  const [workmapSchemaHint, setWorkmapSchemaHint] = useState<string | null>(null);
  const [recycleBinNode, setRecycleBinNode] = useState<FolderTreeNode | null>(null);
  const [pendingCreate, setPendingCreate] = useState<PendingCreate | null>(null);
  const [pendingRename, setPendingRename] = useState<{ id: string; kind: 'folder' | 'map'; value: string } | null>(null);
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [recycleOpen, setRecycleOpen] = useState(false);
  const [chatHomeDraft, setChatHomeDraft] = useState('');
  const [viewSwitching, setViewSwitching] = useState(false);
  const [wbsGenerating, setWbsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const workmapCurrentFolderId = activeFolderId;
  const selectedMapIdRef = useRef<string | null>(null);
  /** Only reset Work Map UI when `workspaceId` actually changes (avoid churn on auth/session refresh). */
  const prevWorkspaceIdRef = useRef<string | null>(null);
  const recycleOpenRef = useRef(false);
  const recyclePanelRef = useRef<HTMLDivElement | null>(null);
  const createMenuRef = useRef<HTMLDivElement | null>(null);
  const recycleIdleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    selectedMapIdRef.current = selectedMapId;
  }, [selectedMapId]);

  useEffect(() => {
    if (!createMenuOpen) return;
    const onDown = (event: MouseEvent) => {
      if (!createMenuRef.current?.contains(event.target as Node)) setCreateMenuOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setCreateMenuOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [createMenuOpen]);

  useEffect(() => {
    recycleOpenRef.current = recycleOpen;
  }, [recycleOpen]);

  const RECYCLE_IDLE_MS = 10_000;

  const bumpRecycleIdleTimer = useCallback(() => {
    if (recycleIdleTimerRef.current) {
      clearTimeout(recycleIdleTimerRef.current);
      recycleIdleTimerRef.current = null;
    }
    if (!recycleOpenRef.current) return;
    recycleIdleTimerRef.current = setTimeout(() => {
      recycleIdleTimerRef.current = null;
      if (!recycleOpenRef.current) return;
      setRecycleOpen(false);
      setRowMenuId(null);
      setPendingCreate(null);
      setPendingRename(null);
    }, RECYCLE_IDLE_MS);
  }, []);

  useEffect(() => {
    if (!recycleOpen) {
      if (recycleIdleTimerRef.current) {
        clearTimeout(recycleIdleTimerRef.current);
        recycleIdleTimerRef.current = null;
      }
      return;
    }
    bumpRecycleIdleTimer();
    return () => {
      if (recycleIdleTimerRef.current) {
        clearTimeout(recycleIdleTimerRef.current);
        recycleIdleTimerRef.current = null;
      }
    };
  }, [recycleOpen, bumpRecycleIdleTimer]);

  useEffect(() => {
    if (!recycleOpen) return;
    const onActivityInRecycle = (e: Event) => {
      if (!recycleOpenRef.current) return;
      const el = e.target;
      if (!(el instanceof Node)) return;
      if (!recyclePanelRef.current?.contains(el)) return;
      bumpRecycleIdleTimer();
    };
    const opts = { capture: true } as AddEventListenerOptions;
    window.addEventListener('mousedown', onActivityInRecycle, opts);
    window.addEventListener('touchstart', onActivityInRecycle, opts);
    window.addEventListener('keydown', onActivityInRecycle, opts);
    window.addEventListener('wheel', onActivityInRecycle, opts);
    return () => {
      window.removeEventListener('mousedown', onActivityInRecycle, opts);
      window.removeEventListener('touchstart', onActivityInRecycle, opts);
      window.removeEventListener('keydown', onActivityInRecycle, opts);
      window.removeEventListener('wheel', onActivityInRecycle, opts);
    };
  }, [recycleOpen, bumpRecycleIdleTimer]);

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
          name: m.name?.trim() || (m.map_kind === 'flowchart' ? 'Untitled flow map' : 'Untitled WBS map'),
          kind: 'map',
          mapKind: m.map_kind === 'flowchart' ? 'flowchart' : 'mind',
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
        setError(toErrorMessage(e, 'Could not load workspace maps.'));
      }
    } finally {
      setWorkmapLoading(false);
    }
  }, [session.user.id, workspaceId]);

  useEffect(() => {
    const prev = prevWorkspaceIdRef.current;
    prevWorkspaceIdRef.current = workspaceId;
    if (prev !== null && prev !== workspaceId) {
      setExpandedFolderIds(new Set());
      setActiveFolderId(null);
      setSelectedMapId(null);
      setSelectedMapName('Work Map');
      setRecycleOpen(false);
    }
  }, [workspaceId]);

  useEffect(() => {
    void loadWorkmap();
  }, [loadWorkmap]);

  useEffect(() => {
    const raw = searchParams.get('map');
    if (raw === null || raw === '') return;

    if (!isValidMindMapQueryParam(raw)) {
      message.warning('Invalid map link.');
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('map');
          return next;
        },
        { replace: true },
      );
      return;
    }

    const mapId = raw.trim();
    if (workmapLoading) return;

    const placement = findMindMapPlacementInWorkmapTree(treeRoot, recycleBinNode, mapId);
    if (!placement) {
      message.warning('Map not found in this workspace.');
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete('map');
          return next;
        },
        { replace: true },
      );
      return;
    }

    setSelectedMapId(mapId);
    setSelectedMapKind(placement.mapKind);
    setSelectedMapName(placement.name);
    setExpandedFolderIds((prev) => {
      const next = new Set(prev);
      for (const id of placement.folderChainToExpand) next.add(id);
      return next;
    });
    if (placement.inRecycle) {
      setRecycleOpen(true);
      setActiveFolderId(recycleBinNode?.id ?? null);
    } else {
      setActiveFolderId(placement.parentFolderId);
    }

    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.delete('map');
        return next;
      },
      { replace: true },
    );
  }, [searchParams, treeRoot, recycleBinNode, workmapLoading, setSearchParams]);

  const submitChatHome = useCallback(async () => {
    const q = chatHomeDraft.trim();
    if (!q || wbsGenerating) return;
    if (!workMapAiEnabled) {
      message.warning('Work Map AI is disabled for this workspace.');
      return;
    }
    setWbsGenerating(true);
    setError(null);
    try {
      const memberRows = await getWorkspaceMembersForMindMap(workspaceId);
      const memberMentionNames = memberRows
        .map((r) => (r.name && r.name.trim() ? r.name.trim() : ''))
        .filter(Boolean);
      const aiOptions = { memberMentionNames, workMapAiEnabled, workspaceId };
      const generated = await generateWorkMapFromGemini(q, aiOptions);
      const row = await createMindMap(workspaceId, generated.mapName, workmapCurrentFolderId, session.user.id, generated.document, {
        kind: 'mind',
        flow: generated.flow,
      });
      try {
        const turn = await insertMindMapAiTurn({
          mindMapId: row.id,
          workspaceId,
          userPrompt: q,
        });
        await insertMindMapAiVersion({
          mindMapId: row.id,
          turnId: turn.id,
          modelName: generated.modelUsed,
          outlineText: generated.outlineText,
          mindMapDocument: packWorkMapFile(generated.document, generated.flow),
        });
      } catch (threadErr) {
        console.error(threadErr);
        if (isWorkmapSchemaError(threadErr)) {
          message.warning(
            'AI history requires workmap tables. Deploy migration 20260424103000_workmap_mind_map_ai_threads.sql and expose the workmap schema.',
          );
        } else {
          message.warning(
            toErrorMessage(threadErr, 'The map was created, but the initial prompt was not saved to AI history.'),
          );
        }
      }
      setChatHomeDraft('');
      setSelectedMapId(row.id);
      setSelectedMapKind('mind');
      setSelectedMapName(row.name?.trim() || generated.mapName);
      await loadWorkmap();
      message.success('Work map created from your brief.');
    } catch (e) {
      const msg = toErrorMessage(e, 'Could not generate work map.');
      setError(msg);
      message.error(msg);
    } finally {
      setWbsGenerating(false);
    }
  }, [chatHomeDraft, wbsGenerating, workspaceId, workmapCurrentFolderId, session.user.id, loadWorkmap, workMapAiEnabled]);

  const switchMapView = useCallback(async (next: WorkmapMapKind) => {
    if (!selectedMapId || next === selectedMapKind || viewSwitching) return;
    setViewSwitching(true);
    try {
      const snapshot = takeMapSnapshot(selectedMapId);
      const row = snapshot ? null : await getMindMapById(selectedMapId);
      const title = row?.name?.trim() || selectedMapName;
      const stored = row ? storedWorkMapPair(row, title) : null;
      const aligned = alignMapDocuments({
        mind: snapshot ? snapshot.mind : stored?.mind ?? null,
        flow: snapshot ? snapshot.flow : stored!.flow,
        active: selectedMapKind,
        title,
      });
      await persistMindMapDocument(selectedMapId, {
        mind: aligned.mind,
        flow: aligned.flow,
        mapKind: next,
      });
      publishMapSnapshot(selectedMapId, aligned);
      setSelectedMapKind(next);
      setTreeRoot((prev) => patchMapKind(prev, selectedMapId, next));
      setRecycleBinNode((prev) => (prev ? patchMapKind(prev, selectedMapId, next) : prev));
    } catch (e) {
      message.error(toErrorMessage(e, 'Could not switch map view.'));
    } finally {
      setViewSwitching(false);
    }
  }, [selectedMapId, selectedMapKind, selectedMapName, viewSwitching]);

  const submitPendingCreate = async () => {
    if (!pendingCreate || submitting) return;
    const creatingFlowchart = pendingCreate.kind === 'map' && pendingCreate.mapKind === 'flowchart';
    const name = pendingCreate.value.trim() || (pendingCreate.kind === 'folder' ? 'Untitled folder' : creatingFlowchart ? 'Untitled flow map' : 'Untitled WBS map');
    setSubmitting(true);
    try {
      if (pendingCreate.kind === 'folder') {
        await createWorkmapFolder(workspaceId, name, pendingCreate.parentId, session.user.id);
        message.success('Folder created.');
      } else if (creatingFlowchart) {
        const row = await createMindMap(workspaceId, name, pendingCreate.parentId, session.user.id, undefined, {
          kind: 'flowchart',
        });
        setSelectedMapId(row.id);
        setSelectedMapKind('flowchart');
        setSelectedMapName(row.name);
        message.success('Flow map created.');
      } else {
        const row = await createMindMap(workspaceId, name, pendingCreate.parentId, session.user.id, undefined, {
          kind: 'mind',
        });
        setSelectedMapId(row.id);
        setSelectedMapKind('mind');
        setSelectedMapName(row.name);
        message.success('WBS map created.');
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
      source.mind_map_document as Record<string, unknown>,
      { kind: source.map_kind },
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
          mapSource.mind_map_document as Record<string, unknown>,
          { kind: mapSource.map_kind },
        );
      }
      if (child.kind === 'folder') {
        await duplicateFolderTree(child, copiedFolder.id);
      }
    }
    return copiedFolder;
  };

  const openCreateRow = (kind: 'folder' | 'map', mapKind?: WorkmapMapKind) => {
    setPendingRename(null);
    setRowMenuId(null);
    setCreateMenuOpen(false);
    setPendingCreate({ kind, mapKind, parentId: workmapCurrentFolderId, value: '' });
  };

  const goToChatHome = useCallback(() => {
    setSelectedMapId(null);
    setSelectedMapName('Work Map');
    setRowMenuId(null);
    setPendingCreate(null);
    setPendingRename(null);
    setRecycleOpen(false);
  }, []);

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

  const selectedMapPlacement = useMemo(() => {
    if (!selectedMapId) return null;
    return findMindMapPlacementInWorkmapTree(treeRoot, recycleBinNode, selectedMapId);
  }, [selectedMapId, treeRoot, recycleBinNode]);

  const selectedMapBreadcrumbParts = useMemo(() => {
    if (!selectedMapId) return [] as string[];
    if (!selectedMapPlacement) return ['Work Map'];
    return ['Work Map', ...selectedMapPlacement.folderNameChain];
  }, [selectedMapId, selectedMapPlacement]);

  const selectedMapDisplayName = useMemo(() => {
    if (!selectedMapId) return '';
    return selectedMapPlacement?.name ?? selectedMapName;
  }, [selectedMapId, selectedMapPlacement, selectedMapName]);

  const renderCreateRow = (depth: number): JSX.Element | null => {
    if (!pendingCreate) return null;
    return (
      <li key={`create-${pendingCreate.kind}-${pendingCreate.parentId ?? 'root'}`} className="aimlink-sidebar-menu work-map-tree__menu">
        <div className="aimlink-sidebar-menu-wrapper work-map-tree__row-edit" style={{ paddingLeft: `${16 + depth * 16}px` }}>
          {pendingCreate.kind === 'folder' ? (
            <img src={folderClosedIcon} alt="" className="aimlink-sidebar-menu-icon work-map-icon-img" />
          ) : (
            <img src={iconForMap(pendingCreate.mapKind)} alt="" className="aimlink-sidebar-menu-icon work-map-icon-img" />
          )}
          <input
            className="work-map-tree__input"
            placeholder={pendingCreate.kind === 'folder' ? 'Folder name' : pendingCreate.mapKind === 'flowchart' ? 'Flow map name' : 'WBS map name'}
            value={pendingCreate.value}
            onChange={(e) => setPendingCreate((prev) => (prev ? { ...prev, value: e.target.value } : prev))}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !isKeyboardEventFromImeComposition(e)) void submitPendingCreate();
              if (e.key === 'Escape') setPendingCreate(null);
            }}
            autoFocus
          />
          <button type="button" className="work-map-row-btn" onClick={() => void submitPendingCreate()} title="Confirm"><Check size={14} /></button>
          <button type="button" className="work-map-row-btn" onClick={() => setPendingCreate(null)} title="Cancel"><X size={14} /></button>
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
          <li key={`map-${child.id}`} className={`aimlink-sidebar-menu work-map-tree__menu work-map-tree__menu--map${selectedMapId === child.id ? ' aimlink-sidebar-menu-selected' : ''}`}>
            <div className="aimlink-sidebar-menu-wrapper" style={{ paddingLeft: `${16 + depth * 16}px` }}>
              <button
                type="button"
                className="work-map-tree__main-hit"
                onClick={() => {
                  if (!child.id) return;
                  setSelectedMapId(child.id);
                  setSelectedMapKind(child.mapKind === 'flowchart' ? 'flowchart' : 'mind');
                  setSelectedMapName(child.name);
                }}
              >
                <img src={iconForMap(child.mapKind)} alt="" className="aimlink-sidebar-menu-icon work-map-icon-img" />
                {isRenaming ? (
                  <input
                    className="work-map-tree__input"
                    value={pendingRename.value}
                    onChange={(e) => setPendingRename((prev) => (prev ? { ...prev, value: e.target.value } : prev))}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !isKeyboardEventFromImeComposition(e)) void submitPendingRename();
                      if (e.key === 'Escape') setPendingRename(null);
                    }}
                    autoFocus
                  />
                ) : (
                  <div className="aimlink-sidebar-menu-title aimlink-ellipsis aimlink-sidebar-menu-title aimlink-ellipsis">{child.name}</div>
                )}
              </button>
              <div className="work-map-tree__ops">
                {inRecycleBin ? (
                  <button
                    type="button"
                    className="work-map-row-btn danger"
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
                    <Trash2 size={14} />
                  </button>
                ) : isRenaming ? (
                  <>
                    <button type="button" className="work-map-row-btn" onClick={() => void submitPendingRename()} title="Confirm"><Check size={14} /></button>
                    <button type="button" className="work-map-row-btn" onClick={() => setPendingRename(null)} title="Cancel"><X size={14} /></button>
                  </>
                ) : (
                  <>
                    <button type="button" className="work-map-row-btn" onClick={() => setRowMenuId(isMenuOpen ? null : `map-${child.id}`)} title="Actions"><MoreHorizontal size={14} /></button>
                    {isMenuOpen ? (
                      <div className="work-map-row-menu">
                        <button type="button" onClick={() => { if (child.id) setPendingRename({ id: child.id, kind: 'map', value: child.name }); setRowMenuId(null); }}><Pencil size={13} />Rename</button>
                        <button type="button" onClick={() => { if (!child.id) return; const mapId = child.id; void (async () => { try { const parentFolder = activeFolderId; await duplicateMindMapInPlace(mapId, parentFolder); message.success('Map copied.'); await loadWorkmap(); } catch (e) { setError(toErrorMessage(e, 'Could not copy map.')); }})(); setRowMenuId(null); }}><Copy size={13} />Copy</button>
                        <button type="button" onClick={() => { if (!child.id) return; const mapId = child.id; void (async () => { try { await moveMindMap(mapId, workmapCurrentFolderId); message.success('Map moved.'); await loadWorkmap(); } catch (e) { setError(toErrorMessage(e, 'Could not move map.')); }})(); setRowMenuId(null); }}><img src={folderClosedIcon} alt="" className="work-map-menu-icon-img" />Move to current</button>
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
        <li key={`folder-${child.id}`} className={`aimlink-sidebar-menu work-map-tree__menu work-map-tree__menu--folder${activeFolderId === child.id ? ' aimlink-sidebar-menu-selected' : ''}`}>
          <div className="aimlink-sidebar-menu-wrapper" style={{ paddingLeft: `${16 + depth * 16}px` }}>
            <button
              type="button"
              className="work-map-tree__main-hit"
              onClick={() => { if (child.id) toggleFolder(child.id); setActiveFolderId(child.id); }}
            >
              {isOpen ? <img src={folderOpenIcon} alt="" className="aimlink-sidebar-menu-icon work-map-icon-img" /> : <img src={folderClosedIcon} alt="" className="aimlink-sidebar-menu-icon work-map-icon-img" />}
              {isRenaming ? (
                <input
                  className="work-map-tree__input"
                  value={pendingRename.value}
                  onChange={(e) => setPendingRename((prev) => (prev ? { ...prev, value: e.target.value } : prev))}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !isKeyboardEventFromImeComposition(e)) void submitPendingRename();
                    if (e.key === 'Escape') setPendingRename(null);
                  }}
                  autoFocus
                />
              ) : (
                <div className="aimlink-sidebar-menu-title aimlink-ellipsis aimlink-sidebar-menu-title aimlink-ellipsis">{child.name}</div>
              )}
            </button>
            <div className="work-map-tree__ops">
              {inRecycleBin ? (
                <button
                  type="button"
                  className="work-map-row-btn danger"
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
                  <Trash2 size={14} />
                </button>
              ) : isRenaming ? (
                <>
                  <button type="button" className="work-map-row-btn" onClick={() => void submitPendingRename()} title="Confirm"><Check size={14} /></button>
                  <button type="button" className="work-map-row-btn" onClick={() => setPendingRename(null)} title="Cancel"><X size={14} /></button>
                </>
              ) : (
                <>
                  <button type="button" className="work-map-row-btn" onClick={() => setRowMenuId(isMenuOpen ? null : `folder-${child.id}`)} title="Actions"><MoreHorizontal size={14} /></button>
                  {isMenuOpen ? (
                    <div className="work-map-row-menu">
                      <button type="button" onClick={() => { if (child.id) setPendingRename({ id: child.id, kind: 'folder', value: child.name }); setRowMenuId(null); }}><Pencil size={13} />Rename</button>
                      <button type="button" onClick={() => { if (child.kind !== 'folder') return; void (async () => { try { await duplicateFolderTree(child, parentId); message.success('Folder copied.'); await loadWorkmap(); } catch (e) { setError(toErrorMessage(e, 'Could not copy folder.')); }})(); setRowMenuId(null); }}><Copy size={13} />Copy</button>
                      <button type="button" onClick={() => { if (!child.id) return; setActiveFolderId(child.id); setPendingCreate({ kind: 'folder', parentId: child.id, value: '' }); setRowMenuId(null); }}><Plus size={13} />New child folder</button>
                      <button type="button" onClick={() => { if (!child.id) return; const folderId = child.id; void (async () => { try { await moveFolder(folderId, workmapCurrentFolderId); message.success('Folder moved.'); await loadWorkmap(); } catch (e) { setError(toErrorMessage(e, 'Could not move folder.')); }})(); setRowMenuId(null); }}><img src={folderClosedIcon} alt="" className="work-map-menu-icon-img" />Move to current</button>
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
    <div className="aimlink-task work-map-page" aria-busy={workmapLoading}>
            {workmapSchemaHint ? (
        <div className="work-map-error">
          <strong>Schema setup:</strong> {workmapSchemaHint}
          <button type="button" onClick={() => setWorkmapSchemaHint(null)}>✕</button>
        </div>
      ) : null}

      {error ? (
        <div className="work-map-error">
          <strong>Error:</strong> {error}
          <button type="button" onClick={() => setError(null)}>✕</button>
        </div>
      ) : null}

      <div className="work-map-split">
        <div className={`aimlink-drawer-static work-map-drawer ${!drawerOpen ? 'aimlink-drawer-hidden' : ''}`}>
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
              <div className="aimlink-sidebar-hero">
                <button
                  type="button"
                  className="aimlink-sidebar-hero-cta"
                  title="Work Map — chat home"
                  aria-label="Work Map — chat home"
                  onClick={() => goToChatHome()}
                >
                  <PlusOutlined />
                  <span>AI Work Map</span>
                </button>
              </div>
              <nav className="aimlink-sidebar work-map-sidebar" aria-label="Work Map folders">
                <div className="work-map-sidebar__history">
                  <div className="work-map-history-head">
                    <span className="work-map-section-title work-map-history-head__title">History</span>
                    <div className="work-map-history-head__actions" ref={createMenuRef}>
                      <button
                        type="button"
                        className={`work-map-history-head__icon-btn${pendingCreate?.kind === 'folder' ? ' work-map-history-head__icon-btn--active' : ''}`}
                        aria-pressed={pendingCreate?.kind === 'folder'}
                        title="New folder"
                        onClick={() => openCreateRow('folder')}
                      >
                        <img src={newFolderIcon} alt="" className="work-map-history-head__icon-img" />
                      </button>
                      <button
                        type="button"
                        className={`work-map-history-head__icon-btn${pendingCreate?.kind === 'map' || createMenuOpen ? ' work-map-history-head__icon-btn--active' : ''}`}
                        aria-pressed={pendingCreate?.kind === 'map' || createMenuOpen}
                        aria-expanded={createMenuOpen}
                        title="New map"
                        onClick={() => setCreateMenuOpen((open) => !open)}
                      >
                        <img src={newFileIcon} alt="" className="work-map-history-head__icon-img" />
                      </button>
                      {createMenuOpen ? (
                        <div className="work-map-create-menu" role="menu" aria-label="New map">
                          <button type="button" role="menuitem" onClick={() => openCreateRow('map', 'mind')}>
                            <img src={mapFileIcon} alt="" className="work-map-icon-img" />
                            WBS map
                          </button>
                          <button type="button" role="menuitem" onClick={() => openCreateRow('map', 'flowchart')}>
                            <img src={flowchartFileIcon} alt="" className="work-map-icon-img" />
                            Flow map
                          </button>
                        </div>
                      ) : null}
                    </div>
                  </div>
                  <ul className="aimlink-sidebar-wrapper work-map-tree">{renderChildren(treeRoot.children, 0, null)}</ul>
                </div>
                <div className={`work-map-sidebar__actions${recycleOpen ? ' is-recycle-open' : ''}`}>
                  <div ref={recyclePanelRef} className={`work-map-recycle-panel${recycleOpen ? ' is-open' : ''}`}>
                    <div className="work-map-recycle-header">
                      <button
                        type="button"
                        className={`work-map-trash-trigger${recycleOpen ? ' work-map-trash-trigger--active' : ''}`}
                        aria-expanded={recycleOpen}
                        onClick={() => {
                          setRecycleOpen((prev) => !prev);
                          setRowMenuId(null);
                          setPendingCreate(null);
                          setPendingRename(null);
                        }}
                      >
                        <span className="work-map-section-title work-map-trash-trigger__label">Recycle bin</span>
                        <div className="work-map-trash-trigger__meta">
                          {!recycleOpen ? <em>{recycleBinNode?.children.length ?? 0}</em> : null}
                          {!recycleOpen ? <RightOutlined /> : null}
                        </div>
                      </button>
                      {recycleOpen ? (
                        <>
                          <div className="work-map-recycle-empty-slot">
                            <button
                              type="button"
                              className="work-map-trash-empty-btn"
                              onClick={() => void clearRecycleBin()}
                              disabled={!recycleBinNode?.children.length}
                            >
                              Empty
                            </button>
                          </div>
                          <button
                            type="button"
                            className="work-map-trash-collapse-btn"
                            aria-label="Collapse Recycle Bin"
                            onClick={() => {
                              setRecycleOpen(false);
                              setRowMenuId(null);
                              setPendingCreate(null);
                              setPendingRename(null);
                            }}
                          >
                            <DownOutlined />
                          </button>
                        </>
                      ) : null}
                    </div>
                    {recycleOpen ? (
                      <div className="work-map-trash-list-wrap" onScroll={bumpRecycleIdleTimer}>
                        <ul className="work-map-trash-list">
                          {recycleBinNode ? renderChildren(recycleBinNode.children, 0, recycleBinNode.id, true) : null}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                </div>
              </nav>
            </div>
          </div>
        </div>

        <section className="work-map-main">
          {selectedMapId ? (
            <div className="work-map-main__head">
              <div className="work-map-main__breadcrumb" aria-label="Current map path">
                {selectedMapBreadcrumbParts.map((part, idx) => (
                  <span key={`${part}-${idx}`} className="work-map-main__crumb">
                    {idx > 0 ? <span className="work-map-main__crumb-sep">/</span> : null}
                    <span>{part}</span>
                  </span>
                ))}
                {selectedMapBreadcrumbParts.length ? <span className="work-map-main__crumb-sep">/</span> : null}
              </div>
              <div className="work-map-view-toggle" role="group" aria-label="Map view">
                <button
                  type="button"
                  aria-pressed={selectedMapKind === 'mind'}
                  disabled={viewSwitching}
                  onClick={() => void switchMapView('mind')}
                >
                  WBS map
                </button>
                <button
                  type="button"
                  aria-pressed={selectedMapKind === 'flowchart'}
                  disabled={viewSwitching}
                  onClick={() => void switchMapView('flowchart')}
                >
                  Flow map
                </button>
              </div>
            </div>
          ) : null}
          {selectedMapId ? (
            <div className="work-map-main__editor">
              {selectedMapKind === 'flowchart' ? (
                <FlowchartEditor key={`${selectedMapId}:flowchart`} mindMapId={selectedMapId} title={selectedMapDisplayName} />
              ) : (
                <ReactFlowProvider>
                  <MindMapEditorPage
                    key={`${selectedMapId}:mind`}
                    mindMapId={selectedMapId}
                    embedded
                    titleOverride={selectedMapDisplayName}
                  />
                </ReactFlowProvider>
              )}
            </div>
          ) : (
            <div className="work-map-chat-shell">
              <div className="work-map-chat-shell__recent">
                <div className="work-map-section-title work-map-chat-shell__recent-label">Recent</div>
                {recentMaps.length ? (
                  <div className="work-map-chat-shell__recent-cols">
                    <ul>
                      {recentCols.left.map((mapNode) => (
                        <li key={mapNode.id}>
                          <button
                            type="button"
                            className="work-map-chat-shell__recent-item"
                            onClick={() => {
                              if (!mapNode.id) return;
                              setSelectedMapId(mapNode.id);
                              setSelectedMapKind(mapNode.mapKind === 'flowchart' ? 'flowchart' : 'mind');
                              setSelectedMapName(mapNode.name);
                            }}
                          >
                            <img src={iconForMap(mapNode.mapKind)} alt="" className="work-map-chat-shell__recent-icon" aria-hidden />
                            <span className="work-map-chat-shell__recent-name">{mapNode.name}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                    <ul>
                      {recentCols.right.map((mapNode) => (
                        <li key={mapNode.id}>
                          <button
                            type="button"
                            className="work-map-chat-shell__recent-item"
                            onClick={() => {
                              if (!mapNode.id) return;
                              setSelectedMapId(mapNode.id);
                              setSelectedMapKind(mapNode.mapKind === 'flowchart' ? 'flowchart' : 'mind');
                              setSelectedMapName(mapNode.name);
                            }}
                          >
                            <img src={iconForMap(mapNode.mapKind)} alt="" className="work-map-chat-shell__recent-icon" aria-hidden />
                            <span className="work-map-chat-shell__recent-name">{mapNode.name}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="work-map-chat-shell__recent-empty">No recent maps yet.</div>
                )}
              </div>

              <div className="work-map-chat-shell__composer-anchor">
                <div className="work-map-chat-shell__composer">
                  <textarea
                    className="work-map-chat-shell__textarea"
                    rows={3}
                    placeholder="Describe project goals, constraints, standards, and deliverables…"
                    value={chatHomeDraft}
                    disabled={wbsGenerating || !workMapAiEnabled}
                    onChange={(e) => setChatHomeDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key !== 'Enter' || e.shiftKey) return;
                      if (isKeyboardEventFromImeComposition(e)) return;
                      e.preventDefault();
                      if (!chatHomeDraft.trim() || wbsGenerating || !workMapAiEnabled) return;
                      void submitChatHome();
                    }}
                  />
                  <div className="work-map-chat-shell__composer-row">
                    <span className="work-map-chat-shell__hint-spacer" />
                    <div className="work-map-chat-shell__submit-wrap">
                      <button
                        type="button"
                        className="work-map-chat-shell__submit"
                        title="Generate work map"
                        aria-busy={wbsGenerating}
                        disabled={!chatHomeDraft.trim() || wbsGenerating || !workMapAiEnabled}
                        onClick={() => void submitChatHome()}
                      >
                        {wbsGenerating ? <Spin size="small" /> : <ArrowUpOutlined />}
                      </button>
                    </div>
                  </div>
                  <p className="work-map-chat-shell__disclaimer">
                    {workMapAiEnabled ? (
                      <>
                        Tell the AI your work goals and standards, and the model will quickly expand a full project work plan
                        for you.
                      </>
                    ) : (
                      <>
                        Work Map AI is turned off for this workspace. An owner or admin can enable it under Settings →
                        Feature permissions.
                      </>
                    )}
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
