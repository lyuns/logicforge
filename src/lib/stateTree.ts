import type { StateMachineConfig, StateNodeConfig, StateNodeType } from '../types';

export interface IndexedStateNode {
  path: string;
  key: string;
  parent: string | null;
  depth: number;
  effType: StateNodeType;
  isRegion: boolean;
  node: StateNodeConfig;
}

export interface StateIndex {
  paths: string[];
  pathSet: Set<string>;
  nodes: Map<string, IndexedStateNode>;
  idMap: Map<string, string>;
}

/**
 * Returns the effective XState v5 node type:
 * if `states` is non-empty and `type` is omitted (or 'atomic'), it acts as `'compound'`.
 */
export function effectiveNodeType(node: StateNodeConfig): StateNodeType {
  if (node.type === 'parallel') return 'parallel';
  if (node.type === 'final') return 'final';
  if (node.type === 'compound') return 'compound';
  if (node.states && Object.keys(node.states).length > 0) return 'compound';
  return 'atomic';
}

export function isContainerType(t: StateNodeType): boolean {
  return t === 'compound' || t === 'parallel';
}

export function hasNestedStates(machine: StateMachineConfig): boolean {
  for (const node of Object.values(machine.states ?? {})) {
    const t = effectiveNodeType(node);
    if (t === 'compound' || t === 'parallel' || (node.states && Object.keys(node.states).length > 0)) {
      return true;
    }
  }
  return machine.type === 'parallel';
}

export function collectStateIndex(machine: StateMachineConfig): StateIndex {
  const nodes = new Map<string, IndexedStateNode>();
  const idMap = new Map<string, string>();
  const paths: string[] = [];

  const walk = (
    states: Record<string, StateNodeConfig> | undefined,
    parentPath: string | null,
    parentEffType: StateNodeType | null,
    depth: number,
  ) => {
    if (!states) return;
    for (const [key, node] of Object.entries(states)) {
      const path = parentPath ? `${parentPath}.${key}` : key;
      const effType = effectiveNodeType(node);
      if (node.id && node.id.trim().length > 0) {
        idMap.set(node.id.trim(), path);
      }
      paths.push(path);
      nodes.set(path, {
        path,
        key,
        parent: parentPath,
        depth,
        effType,
        isRegion: parentEffType === 'parallel',
        node,
      });
      if (node.states && Object.keys(node.states).length > 0) {
        walk(node.states, path, effType, depth + 1);
      }
    }
  };

  walk(machine.states, null, machine.type ?? null, 0);
  return {
    paths,
    pathSet: new Set(paths),
    nodes,
    idMap,
  };
}

/**
 * Resolves XState v5 transition target syntax (parity with Rust `crates/core/src/analyzer.rs`):
 * - `#customId` or `#customId.sub.path` (or `#machineId.path`)
 * - `.child` or `.child.grandchild`
 * - sibling / ancestor-scoped paths (`Retrying`, `Parent.Child`, `Published`)
 */
export function resolveTargetPath(
  machineId: string,
  sourcePath: string,
  sourceParent: string | null,
  rawTarget: string | undefined,
  stateSet: Set<string>,
  idMap: Map<string, string>,
): string | null {
  const trimmed = (rawTarget ?? '').trim();
  if (!trimmed) return sourcePath;

  if (trimmed.startsWith('#')) {
    const afterHash = trimmed.slice(1);
    const dotIdx = afterHash.indexOf('.');
    const idHead = dotIdx >= 0 ? afterHash.slice(0, dotIdx) : afterHash;
    const rest = dotIdx >= 0 ? afterHash.slice(dotIdx + 1) : null;

    if (idHead === machineId && rest && stateSet.has(rest)) {
      return rest;
    }
    const basePath = idMap.get(idHead);
    if (basePath) {
      const candidate = rest ? `${basePath}.${rest}` : basePath;
      if (stateSet.has(candidate)) return candidate;
    }
    return null;
  }

  if (trimmed.startsWith('.')) {
    const candidate = `${sourcePath}.${trimmed.slice(1)}`;
    return stateSet.has(candidate) ? candidate : null;
  }

  let scope: string | null = sourceParent;
  while (true) {
    const candidate = scope ? `${scope}.${trimmed}` : trimmed;
    if (stateSet.has(candidate)) return candidate;
    if (!scope) break;
    const lastDot = scope.lastIndexOf('.');
    scope = lastDot >= 0 ? scope.slice(0, lastDot) : null;
  }

  return null;
}

/**
 * Retrieves a state node by canonical dot-path (e.g. `"Releasing.Build.Compiling"` or `"IDLE"`).
 */
export function getStateByPath(
  machine: StateMachineConfig,
  path: string,
): StateNodeConfig | null {
  const parts = path.split('.');
  let currMap: Record<string, StateNodeConfig> | undefined = machine.states;
  let currNode: StateNodeConfig | undefined;
  for (const part of parts) {
    currNode = currMap?.[part];
    if (!currNode) return null;
    currMap = currNode.states;
  }
  return currNode ?? null;
}

/**
 * Returns the parent `states` map, parent node (or null for root), and local key for a canonical dot-path.
 */
export function getParentEntryByPath(
  machine: StateMachineConfig,
  path: string,
): { parentStates: Record<string, StateNodeConfig>; parentNode: StateNodeConfig | null; key: string } | null {
  const parts = path.split('.');
  if (parts.length === 0) return null;
  if (parts.length === 1) {
    const key = parts[0]!;
    if (!machine.states[key]) return null;
    return { parentStates: machine.states, parentNode: null, key };
  }
  const parentPath = parts.slice(0, -1).join('.');
  const key = parts[parts.length - 1]!;
  const parentNode = getStateByPath(machine, parentPath);
  if (!parentNode?.states?.[key]) return null;
  return { parentStates: parentNode.states, parentNode, key };
}

export function countAllStates(machine: StateMachineConfig): number {
  return collectStateIndex(machine).paths.length;
}

/**
 * Extracts a short display name (the leaf key segment) from a canonical path.
 */
export function shortStateName(path: string): string {
  const idx = path.lastIndexOf('.');
  return idx >= 0 ? path.slice(idx + 1) : path;
}

/**
 * Formats an optional `meta.capacity` value cleanly for badges.
 */
export function formatCapacity(capacity: number | string | undefined): string | null {
  if (capacity === undefined || capacity === null) return null;
  if (typeof capacity === 'number') return `max ${capacity}`;
  const trimmed = capacity.trim();
  return trimmed.length > 0 ? trimmed : null;
}
