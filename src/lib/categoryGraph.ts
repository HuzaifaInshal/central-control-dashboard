import type { Edge, Node } from '@xyflow/react';
import {
  fileCategoryIds,
  type CategoryFileIndex,
  type CategoryGraph,
  type CategoryNode,
  type FileIndexEntry,
} from '../../shared/categories.js';

export interface CategoryFlowNodeData extends Record<string, unknown> {
  kind: 'category';
  category: CategoryNode;
  parentIds: string[];
  childIds: string[];
  fileCount: number;
  parentNames: string[];
}

export interface FileFlowNodeData extends Record<string, unknown> {
  kind: 'file';
  fileId: string;
  entry?: FileIndexEntry;
  categoryIds: string[];
}

export type CategoryFlowNode =
  | Node<CategoryFlowNodeData, 'category'>
  | Node<FileFlowNodeData, 'file'>;

export type CategoryFlowEdge = Edge<Record<string, unknown>, 'smoothstep'>;

const CATEGORY_WIDTH = 238;
const CATEGORY_HEIGHT = 88;
const FILE_WIDTH = 288;
const H_GAP = 30;
const ROW_GAP = 64;

export function categoryNodeId(id: string): string {
  return `category:${id}`;
}

export function fileNodeId(id: string): string {
  return `file:${id}`;
}

function estimatedFileHeight(entry?: FileIndexEntry): number {
  if (!entry) return 94;
  const tabCount = entry.tabs.length;
  if (tabCount === 0) return 100;
  return 112 + Math.ceil(Math.min(tabCount, 4) / 2) * 22;
}

interface LayoutItem {
  id: string;
  kind: 'category' | 'file';
  rank: number;
  width: number;
  height: number;
  order: number;
}

function computeRanks(graph: CategoryGraph): Map<string, number> {
  const ranks = new Map<string, number>();
  const indegree = new Map<string, number>();
  const children = new Map<string, string[]>();

  for (const category of graph.categories) {
    indegree.set(category.id, 0);
    children.set(category.id, []);
  }
  for (const edge of graph.edges) {
    if (edge.targetType !== 'category') continue;
    if (!indegree.has(edge.source) || !indegree.has(edge.target)) continue;
    indegree.set(edge.target, (indegree.get(edge.target) ?? 0) + 1);
    children.get(edge.source)!.push(edge.target);
  }

  const queue: string[] = [];
  for (const category of graph.categories) {
    if ((indegree.get(category.id) ?? 0) === 0) {
      ranks.set(category.id, 0);
      queue.push(category.id);
    }
  }

  let cursor = 0;
  while (cursor < queue.length) {
    const current = queue[cursor++];
    const currentRank = ranks.get(current) ?? 0;
    for (const child of children.get(current) ?? []) {
      const nextRank = Math.max(ranks.get(child) ?? 0, currentRank + 1);
      ranks.set(child, nextRank);
      const nextIndegree = (indegree.get(child) ?? 1) - 1;
      indegree.set(child, nextIndegree);
      if (nextIndegree === 0) queue.push(child);
    }
  }

  // Defensive fallback if malformed data ever contains a cycle.
  for (const category of graph.categories) {
    if (!ranks.has(category.id)) ranks.set(category.id, 0);
  }
  return ranks;
}

export function buildCategoryFlow(
  graph: CategoryGraph,
  index: CategoryFileIndex,
): { nodes: CategoryFlowNode[]; edges: CategoryFlowEdge[] } {
  const categoryMap = new Map(graph.categories.map((c) => [c.id, c]));
  const ranks = computeRanks(graph);

  const fileIds: string[] = [];
  const seenFiles = new Set<string>();
  for (const edge of graph.edges) {
    if (edge.targetType === 'file' && !seenFiles.has(edge.target)) {
      seenFiles.add(edge.target);
      fileIds.push(edge.target);
    }
  }

  const items: LayoutItem[] = [];
  let order = 0;
  for (const category of graph.categories) {
    items.push({
      id: categoryNodeId(category.id),
      kind: 'category',
      rank: ranks.get(category.id) ?? 0,
      width: CATEGORY_WIDTH,
      height: CATEGORY_HEIGHT,
      order: order++,
    });
  }
  for (const fileId of fileIds) {
    const parents = fileCategoryIds(graph, fileId);
    const parentRanks = parents
      .map((id) => ranks.get(id))
      .filter((r): r is number => typeof r === 'number');
    const rank = parentRanks.length > 0 ? Math.max(...parentRanks) + 1 : 0;
    const entry = index.files[fileId];
    items.push({
      id: fileNodeId(fileId),
      kind: 'file',
      rank,
      width: FILE_WIDTH,
      height: estimatedFileHeight(entry),
      order: order++,
    });
  }

  const layers = new Map<number, LayoutItem[]>();
  for (const item of items) {
    const layer = layers.get(item.rank);
    if (layer) layer.push(item);
    else layers.set(item.rank, [item]);
  }

  const sortedRanks = [...layers.keys()].sort((a, b) => a - b);
  const positions = new Map<string, { x: number; y: number }>();
  let layerTop = 0;

  for (const rank of sortedRanks) {
    const layer = layers.get(rank)!;
    layer.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'category' ? -1 : 1;
      return a.order - b.order;
    });
    const totalWidth =
      layer.reduce((sum, item) => sum + item.width, 0) + H_GAP * (layer.length - 1);
    const layerHeight = Math.max(...layer.map((item) => item.height));
    let x = -totalWidth / 2;
    for (const item of layer) {
      positions.set(item.id, {
        x,
        y: layerTop + (layerHeight - item.height) / 2,
      });
      x += item.width + H_GAP;
    }
    layerTop += layerHeight + ROW_GAP;
  }

  const parentIdsByCategory = new Map<string, string[]>();
  const childIdsByCategory = new Map<string, string[]>();
  for (const category of graph.categories) {
    parentIdsByCategory.set(category.id, []);
    childIdsByCategory.set(category.id, []);
  }
  for (const edge of graph.edges) {
    if (edge.targetType !== 'category') continue;
    parentIdsByCategory.get(edge.target)?.push(edge.source);
    childIdsByCategory.get(edge.source)?.push(edge.target);
  }

  const fileCountByCategory = new Map<string, number>();
  for (const edge of graph.edges) {
    if (edge.targetType !== 'file') continue;
    fileCountByCategory.set(edge.source, (fileCountByCategory.get(edge.source) ?? 0) + 1);
  }

  const nodes: CategoryFlowNode[] = [];

  for (const category of graph.categories) {
    const parentIds = parentIdsByCategory.get(category.id) ?? [];
    const node: Node<CategoryFlowNodeData, 'category'> = {
      id: categoryNodeId(category.id),
      type: 'category',
      position: positions.get(categoryNodeId(category.id)) ?? { x: 0, y: 0 },
      width: CATEGORY_WIDTH,
      data: {
        kind: 'category',
        category,
        parentIds,
        childIds: childIdsByCategory.get(category.id) ?? [],
        fileCount: fileCountByCategory.get(category.id) ?? 0,
        parentNames: parentIds
          .map((id) => categoryMap.get(id)?.name)
          .filter((name): name is string => Boolean(name)),
      },
    };
    nodes.push(node);
  }

  for (const fileId of fileIds) {
    const entry = index.files[fileId];
    const node: Node<FileFlowNodeData, 'file'> = {
      id: fileNodeId(fileId),
      type: 'file',
      position: positions.get(fileNodeId(fileId)) ?? { x: 0, y: 0 },
      width: FILE_WIDTH,
      data: {
        kind: 'file',
        fileId,
        entry,
        categoryIds: fileCategoryIds(graph, fileId),
      },
    };
    nodes.push(node);
  }

  const edges: CategoryFlowEdge[] = graph.edges.map((edge) => {
    const source = categoryNodeId(edge.source);
    const target =
      edge.targetType === 'category' ? categoryNodeId(edge.target) : fileNodeId(edge.target);
    return {
      id: edge.id,
      source,
      target,
      sourceHandle: 'out',
      targetHandle: 'in',
      type: 'smoothstep',
      className: edge.targetType === 'file' ? 'cat-edge-file' : 'cat-edge-category',
      data: {
        targetType: edge.targetType,
      },
    };
  });

  return { nodes, edges };
}
