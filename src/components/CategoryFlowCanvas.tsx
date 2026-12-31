import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useNodesState,
  useReactFlow,
  type Node,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  AlertTriangle,
  FileText,
  RefreshCw,
} from 'lucide-preact';
import { useEffect, useMemo } from 'preact/hooks';
import type {
  CategoryFileIndex,
  CategoryGraph,
  FileIndexEntry,
} from '../../shared/categories.js';
import {
  buildCategoryFlow,
  type CategoryFlowNode,
  type CategoryFlowNodeData,
  type FileFlowNodeData,
} from '../lib/categoryGraph.js';
import { KindIcon } from './Icons.js';

type CategoryOnlyNode = Node<CategoryFlowNodeData, 'category'>;
type FileOnlyNode = Node<FileFlowNodeData, 'file'>;
type AnyFlowNode = Extract<CategoryFlowNode, { type: 'category' | 'file' }>;

function categoryKindLabel(entry?: FileIndexEntry): string {
  if (!entry) return 'File';
  if (entry.kind === 'doc') return 'Google Doc';
  if (entry.kind === 'sheet') return 'Google Sheet';
  if (entry.mimeType === 'application/pdf') return 'PDF';
  if (entry.mimeType.startsWith('image/')) return 'Image';
  return 'File';
}

function CategoryNodeView({ data, selected }: NodeProps<CategoryOnlyNode>) {
  const { category, childIds, parentNames, fileCount } = data;
  const accent = category.color || 'var(--accent)';
  return (
    <div
      class={`cat-node cat-category-node${selected ? ' selected' : ''}`}
      style={{ '--cat-accent': accent }}
    >
      <Handle type="target" position={Position.Top} id="in" class="cat-node-handle" />
      <div class="cat-category-head">
        <span class="cat-category-dot" />
        <span class="cat-category-name">{category.name}</span>
        <span class="cat-category-count" title="Assigned files">
          {fileCount}
        </span>
      </div>
      {category.description && (
        <div class="cat-category-desc">{category.description}</div>
      )}
      <div class="cat-category-meta">
        <span>
          {childIds.length > 0
            ? `${childIds.length} subcategor${childIds.length === 1 ? 'y' : 'ies'}`
            : 'No subcategories'}
        </span>
        {parentNames.length > 1 && <span>· {parentNames.length} parents</span>}
      </div>
      <Handle type="source" position={Position.Bottom} id="out" class="cat-node-handle" />
    </div>
  );
}

function FileNodeView({ data, selected }: NodeProps<FileOnlyNode>) {
  const entry = data.entry;
  const tabs = entry?.tabs ?? [];
  const h1Count = tabs.reduce(
    (sum, tab) => sum + tab.headings.filter((heading) => heading.level === 1).length,
    0,
  );
  const isDoc = entry?.kind === 'doc';
  const pendingOutline = isDoc && !entry?.outlineSyncedAt && !entry?.outlineError;
  const hasError = Boolean(entry?.outlineError);
  const kindLabel = categoryKindLabel(entry);

  return (
    <div
      class={`cat-node cat-file-node${selected ? ' selected' : ''}${hasError ? ' has-error' : ''}`}
    >
      <Handle type="target" position={Position.Top} id="in" class="cat-node-handle" />
      <div class="cat-file-head">
        <span class="cat-file-icon">
          <KindIcon
            kind={entry?.kind ?? 'file'}
            mimeType={entry?.mimeType ?? ''}
            name={entry?.name ?? ''}
            size={15}
          />
        </span>
        <div class="cat-file-title-block">
          <span class="cat-file-name">{entry?.name ?? 'Missing file'}</span>
          <span class="cat-file-kind">{kindLabel}</span>
        </div>
        {data.categoryIds.length > 1 && (
          <span
            class="cat-file-multi"
            title={`Linked from ${data.categoryIds.length} categories`}
          >
            ×{data.categoryIds.length}
          </span>
        )}
      </div>

      <div class="cat-file-tabs">
        {pendingOutline && (
          <span class="cat-tab-note">
            <RefreshCw size={11} class="spin" /> Outline pending
          </span>
        )}
        {hasError && !pendingOutline && (
          <span class="cat-tab-note error">
            <AlertTriangle size={11} /> Outline unavailable
          </span>
        )}
        {tabs.map((tab, index) => (
          <span
            key={tab.tabId ?? `${tab.title}-${index}`}
            class="cat-tab-chip"
            title={tab.title}
          >
            {tab.title}
          </span>
        ))}
        {!pendingOutline && !hasError && tabs.length === 0 && (
          <span class="cat-tab-note">
            {isDoc ? (
              <>
                <FileText size={11} /> No tabs cached
              </>
            ) : (
              kindLabel
            )}
          </span>
        )}
      </div>

      {isDoc && (
        <div class="cat-file-foot">
          <span>
            {tabs.length} tab{tabs.length === 1 ? '' : 's'}
          </span>
          <span class="cat-file-dot">·</span>
          <span>
            {h1Count} H1 heading{h1Count === 1 ? '' : 's'}
          </span>
        </div>
      )}
    </div>
  );
}

const nodeTypes = {
  category: CategoryNodeView,
  file: FileNodeView,
} as unknown as NodeTypes;

interface InnerProps {
  graph: CategoryGraph;
  index: CategoryFileIndex;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
}

function FlowInner({ graph, index, selectedNodeId, onSelectNode }: InnerProps) {
  const flow = useMemo(() => buildCategoryFlow(graph, index), [graph, index]);
  const [nodes, setNodes, onNodesChange] = useNodesState<AnyFlowNode>(flow.nodes);
  const { fitView } = useReactFlow();

  useEffect(() => {
    setNodes(
      flow.nodes.map((node) => ({ ...node, selected: node.id === selectedNodeId })),
    );
  }, [flow.nodes, selectedNodeId, setNodes]);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      void fitView({ padding: 0.2, duration: 180 });
    });
    return () => window.cancelAnimationFrame(frame);
    // Only refit when the graph structure changes, not on outline or selection updates.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph.categories.length, graph.edges.length]);

  const displayEdges = useMemo(
    () =>
      flow.edges.map((edge) => {
        const active =
          selectedNodeId !== null &&
          (edge.source === selectedNodeId || edge.target === selectedNodeId);
        if (!active) return edge;
        return {
          ...edge,
          selected: false,
          style: {
            stroke: 'var(--accent-bright)',
            strokeWidth: 2,
          },
        };
      }),
    [flow.edges, selectedNodeId],
  );

  return (
    <ReactFlow
      nodes={nodes}
      edges={displayEdges}
      nodeTypes={nodeTypes}
      onNodesChange={onNodesChange}
      onNodeClick={(_event: unknown, node: AnyFlowNode) => onSelectNode(node.id)}
      onPaneClick={() => onSelectNode(null)}
      nodesDraggable={false}
      nodesConnectable={false}
      edgesFocusable={false}
      deleteKeyCode={null}
      fitView
      fitViewOptions={{ padding: 0.2 }}
      minZoom={0.15}
      maxZoom={1.8}
      proOptions={{ hideAttribution: false }}
    >
      <Background gap={24} size={1} color="var(--cat-flow-dot)" />
      <Controls showInteractive={false} position="bottom-left" />
    </ReactFlow>
  );
}

interface Props {
  graph: CategoryGraph;
  index: CategoryFileIndex;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
}

export function CategoryFlowCanvas(props: Props) {
  return (
    <ReactFlowProvider>
      <FlowInner {...props} />
    </ReactFlowProvider>
  );
}
