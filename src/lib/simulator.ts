import { createActor, setup, type AnyActorRef, type Snapshot } from 'xstate';
import type { StateMachineConfig, StateNodeConfig, TransitionDef } from '../types';
import { normalizeActions, normalizeTransitionList } from '../types';
import {
  collectStateIndex,
  effectiveNodeType,
  resolveTargetPath,
  shortStateName,
  type StateIndex,
} from './stateTree';

export interface SimLogEntry {
  step: number;
  timestamp: string;
  event: string;
  from: string;
  to: string;
  actions: string[];
  guardUsed?: string;
  onDoneNote?: string;
}

export interface AvailableEvent {
  event: string;
  kind: 'event' | 'after';
  sourcePath: string;
  regionLabel?: string;
  regionPath?: string;
  targets: Array<{
    target: string;
    resolvedTargetPath: string;
    guard?: string;
    guardSatisfied: boolean;
  }>;
}

export interface SimOnDoneEvent {
  containerPath: string;
  targetPath: string;
}

export interface SimCheckpoint {
  persistedSnapshot: Snapshot<unknown>;
  visited: string[];
  logs: SimLogEntry[];
  lastOnDone: SimOnDoneEvent | null;
}

/**
 * Extracts all unique guard names declared across the entire statechart (recursively).
 */
export function extractGuardNames(machine: StateMachineConfig): string[] {
  const guards = new Set<string>();
  const index = collectStateIndex(machine);
  for (const info of index.nodes.values()) {
    const node = info.node;
    const defs: Array<TransitionDef | undefined> = [
      ...Object.values(node.on ?? {}),
      ...Object.values(node.after ?? {}),
      node.onDone,
    ];
    for (const def of defs) {
      for (const tr of normalizeTransitionList(def)) {
        if (tr.guard) guards.add(tr.guard);
      }
    }
  }
  return Array.from(guards).sort();
}

/**
 * Extracts all unique action names declared across the entire statechart (recursively).
 */
export function extractActionNames(machine: StateMachineConfig): string[] {
  const actions = new Set<string>();
  const index = collectStateIndex(machine);
  for (const info of index.nodes.values()) {
    const node = info.node;
    for (const a of normalizeActions(node.entry)) actions.add(a);
    for (const a of normalizeActions(node.exit)) actions.add(a);
    const defs: Array<TransitionDef | undefined> = [
      ...Object.values(node.on ?? {}),
      ...Object.values(node.after ?? {}),
      node.onDone,
    ];
    for (const def of defs) {
      for (const tr of normalizeTransitionList(def)) {
        for (const a of normalizeActions(tr.actions)) actions.add(a);
      }
    }
  }
  return Array.from(actions).sort();
}

/**
 * Flattens an XState v5 state value (flat string OR nested parallel/compound object)
 * into leaf paths, all active ancestor+leaf paths, and a crisp human-readable string.
 */
export function flattenStateValue(value: unknown): {
  leafPaths: string[];
  allActivePaths: Set<string>;
  formatted: string;
} {
  const leafPaths: string[] = [];
  const allActivePaths = new Set<string>();

  const walk = (val: unknown, prefix: string | null): string => {
    if (typeof val === 'string') {
      const path = prefix ? `${prefix}.${val}` : val;
      leafPaths.push(path);
      allActivePaths.add(path);
      return val;
    }
    if (val && typeof val === 'object') {
      const entries = Object.entries(val as Record<string, unknown>);
      const parts: string[] = [];
      for (const [k, v] of entries) {
        const path = prefix ? `${prefix}.${k}` : k;
        allActivePaths.add(path);
        const childStr = walk(v, path);
        parts.push(`${k}: ${childStr}`);
      }
      if (entries.length === 1) {
        const [k] = entries[0]!;
        const v = (val as Record<string, unknown>)[k];
        if (typeof v === 'string') {
          return `${k}.${v}`;
        }
        return `${k} { ${walkObjectInner(v as Record<string, unknown>)} }`;
      }
      return `{ ${parts.join(', ')} }`;
    }
    return String(val ?? '');
  };

  const walkObjectInner = (obj: Record<string, unknown>): string => {
    return Object.entries(obj)
      .map(([k, v]) => (typeof v === 'string' ? `${k}: ${v}` : `${k}: ${walkObjectInner(v as Record<string, unknown>)}`))
      .join(', ');
  };

  const formatted = walk(value, null);
  return { leafPaths, allActivePaths, formatted };
}

/**
 * Builds and runs a genuine XState v5 actor from a local StateMachineConfig.
 * Supports flat machines as well as nested compound states, parallel multi-region statecharts,
 * `onDone` joins, `#id` / `.child` / `Parent.Child` target resolution, live guard toggling,
 * and persisted-snapshot step-back.
 */
export class XStateSandbox {
  private machineConfig: StateMachineConfig;
  private stateIndex: StateIndex;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private compiledMachine: any = null;
  private actor: AnyActorRef | null = null;
  private guardValues: Record<string, boolean>;
  private lastFiredActions: string[] = [];
  private historyStack: SimCheckpoint[] = [];
  private forwardStack: SimCheckpoint[] = [];
  public stateValue: unknown = '';
  public currentState: string;
  public activeLeafPaths: string[] = [];
  public activeStatePaths: Set<string> = new Set();
  public lastOnDone: SimOnDoneEvent | null = null;
  public isDone = false;
  public visitedStates: Set<string>;
  public logs: SimLogEntry[] = [];
  public error: string | null = null;

  constructor(config: StateMachineConfig, initialGuards?: Record<string, boolean>) {
    this.machineConfig = config;
    this.stateIndex = collectStateIndex(config);
    const names = extractGuardNames(config);
    this.guardValues = {};
    for (const name of names) {
      this.guardValues[name] = initialGuards?.[name] ?? true;
    }
    this.currentState = config.initial;
    this.visitedStates = new Set([config.initial]);
    this.start();
  }

  public get canStepBack(): boolean {
    return this.historyStack.length > 0;
  }

  public get canStepForward(): boolean {
    return this.forwardStack.length > 0;
  }

  public getGuardValues(): Record<string, boolean> {
    return { ...this.guardValues };
  }

  public setGuardValue(name: string, value: boolean): void {
    this.guardValues[name] = value;
  }

  private convertTransitionList(
    sourcePath: string,
    sourceParent: string | null,
    def: TransitionDef | undefined,
  ): Array<Record<string, unknown>> {
    return normalizeTransitionList(def)
      .filter((tr) => {
        if (!tr.target) return true;
        return (
          resolveTargetPath(
            this.machineConfig.id,
            sourcePath,
            sourceParent,
            tr.target,
            this.stateIndex.pathSet,
            this.stateIndex.idMap,
          ) !== null
        );
      })
      .map((tr) => {
        const out: Record<string, unknown> = {};
        if (tr.target) {
          // XState v5 supports `#id`, `.child`, and sibling names directly.
          // For multi-segment dotted paths like `Parent.Child`, convert to `#machineId.Parent.Child`
          // so XState v5 resolves them cleanly from any nested scope.
          const raw = tr.target.trim();
          if (raw.startsWith('#') || raw.startsWith('.')) {
            out.target = raw;
          } else {
            const resolved = resolveTargetPath(
              this.machineConfig.id,
              sourcePath,
              sourceParent,
              raw,
              this.stateIndex.pathSet,
              this.stateIndex.idMap,
            );
            // If resolved target is a direct sibling in the same parent scope, keep short name;
            // otherwise use `#<machineId>.<canonicalPath>` so cross-border transitions always resolve.
            const expectedSibling = sourceParent ? `${sourceParent}.${raw}` : raw;
            if (resolved && resolved === expectedSibling && !raw.includes('.')) {
              out.target = raw;
            } else if (resolved) {
              out.target = `#${this.machineConfig.id || 'sandbox_machine'}.${resolved}`;
            }
          }
        }
        if (tr.guard) out.guard = tr.guard;
        const acts = normalizeActions(tr.actions);
        if (acts.length > 0) out.actions = acts;
        return out;
      });
  }

  private buildNodeDefinition(
    path: string,
    parentPath: string | null,
    node: StateNodeConfig,
    overrideInitialMap?: Map<string, string>,
  ): Record<string, unknown> {
    const xNode: Record<string, unknown> = {};
    const effType = effectiveNodeType(node);

    if (node.id && node.id.trim().length > 0) {
      xNode.id = node.id.trim();
    }
    if (effType === 'final') {
      xNode.type = 'final';
    } else if (effType === 'parallel') {
      xNode.type = 'parallel';
    } else if (effType === 'compound') {
      const init = overrideInitialMap?.get(path) ?? node.initial;
      if (init) xNode.initial = init;
    }

    const entry = normalizeActions(node.entry);
    if (entry.length > 0) xNode.entry = entry;
    const exit = normalizeActions(node.exit);
    if (exit.length > 0) xNode.exit = exit;

    const onMap: Record<string, unknown> = {};
    for (const [ev, def] of Object.entries(node.on ?? {})) {
      const normalized = this.convertTransitionList(path, parentPath, def);
      if (normalized.length > 0) onMap[ev] = normalized;
    }

    // Map `after` delays into deterministic synthetic events `__AFTER_<delay>`
    for (const [delay, def] of Object.entries(node.after ?? {})) {
      const normalized = this.convertTransitionList(path, parentPath, def);
      if (normalized.length > 0) onMap[`__AFTER_${delay}`] = normalized;
    }

    if (Object.keys(onMap).length > 0) {
      xNode.on = onMap;
    }

    const onDoneList = this.convertTransitionList(path, parentPath, node.onDone);
    if (onDoneList.length > 0) {
      xNode.onDone = onDoneList;
    }

    if (node.states && Object.keys(node.states).length > 0) {
      const childStates: Record<string, unknown> = {};
      for (const [childKey, childNode] of Object.entries(node.states)) {
        const childPath = `${path}.${childKey}`;
        childStates[childKey] = this.buildNodeDefinition(
          childPath,
          path,
          childNode,
          overrideInitialMap,
        );
      }
      xNode.states = childStates;
    }

    return xNode;
  }

  private buildXStateDefinition(overridePath?: string): Record<string, unknown> {
    const overrideInitialMap = new Map<string, string>();
    let rootInitial = this.machineConfig.initial;

    if (overridePath && this.stateIndex.pathSet.has(overridePath)) {
      const segments = overridePath.split('.');
      rootInitial = segments[0]!;
      let acc = segments[0]!;
      for (let i = 1; i < segments.length; i++) {
        const seg = segments[i]!;
        const parentInfo = this.stateIndex.nodes.get(acc);
        if (parentInfo && parentInfo.effType === 'compound') {
          overrideInitialMap.set(acc, seg);
        }
        acc = `${acc}.${seg}`;
      }
    }

    const states: Record<string, unknown> = {};
    for (const [key, node] of Object.entries(this.machineConfig.states ?? {})) {
      states[key] = this.buildNodeDefinition(key, null, node, overrideInitialMap);
    }

    const def: Record<string, unknown> = {
      id: this.machineConfig.id || 'sandbox_machine',
      states,
    };
    if (this.machineConfig.type === 'parallel') {
      def.type = 'parallel';
    } else {
      def.initial = rootInitial;
    }
    return def;
  }

  private compileMachine(overridePath?: string) {
    const guards: Record<string, () => boolean> = {};
    for (const name of extractGuardNames(this.machineConfig)) {
      guards[name] = () => this.guardValues[name] ?? true;
    }

    const actions: Record<string, () => void> = {};
    for (const name of extractActionNames(this.machineConfig)) {
      actions[name] = () => {
        this.lastFiredActions.push(name);
      };
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return setup({ guards: guards as any, actions: actions as any }).createMachine(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      this.buildXStateDefinition(overridePath) as any,
    );
  }

  private applySnapshotState(snap: { value: unknown; status: string }): void {
    this.stateValue = snap.value;
    const flat = flattenStateValue(snap.value);
    this.activeLeafPaths = flat.leafPaths;
    this.activeStatePaths = flat.allActivePaths;
    this.currentState = flat.formatted;
    this.isDone = snap.status === 'done';
  }

  private mountActor(overridePath?: string, restoredSnapshot?: Snapshot<unknown>): boolean {
    this.stop();
    this.error = null;
    this.lastFiredActions = [];

    const isRootParallel = this.machineConfig.type === 'parallel';
    const rootInitial = overridePath?.split('.')[0] ?? this.machineConfig.initial;
    if (!isRootParallel && !this.machineConfig.states?.[rootInitial]) {
      this.error = `初始状态 "${rootInitial}" 不存在，无法启动 XState v5 仿真。`;
      return false;
    }

    try {
      const machine = this.compileMachine(overridePath);
      this.compiledMachine = machine;
      this.actor = restoredSnapshot
        ? createActor(machine, { snapshot: restoredSnapshot })
        : createActor(machine);
      this.actor.start();

      const snap = this.actor.getSnapshot();
      this.applySnapshotState(snap);
      return true;
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err);
      return false;
    }
  }

  public start(overridePath?: string): void {
    this.logs = [];
    this.historyStack = [];
    this.forwardStack = [];
    this.lastOnDone = null;
    if (this.mountActor(overridePath)) {
      this.visitedStates = new Set(this.activeStatePaths);
    }
  }

  public startFrom(statePath: string): void {
    this.start(statePath);
  }

  /**
   * Updates the underlying machine config (e.g. after editing node AI prompts/questions or metadata)
   * while preserving the active simulation state, visited trail, logs, and step-back history
   * whenever the machine ID matches and all currently active leaf paths still exist.
   */
  public syncMachineConfig(nextConfig: StateMachineConfig): void {
    const sameMachine = nextConfig.id === this.machineConfig.id;
    const prevVisited = new Set(this.visitedStates);
    const prevLogs = [...this.logs];
    const prevHistory = [...this.historyStack];
    const prevForward = [...this.forwardStack];
    const prevOnDone = this.lastOnDone;
    const prevPersisted = this.actor?.getPersistedSnapshot();
    const prevLeafPaths = [...this.activeLeafPaths];

    this.machineConfig = nextConfig;
    this.stateIndex = collectStateIndex(nextConfig);
    const nextGuards: Record<string, boolean> = {};
    for (const name of extractGuardNames(nextConfig)) {
      nextGuards[name] = this.guardValues[name] ?? true;
    }
    this.guardValues = nextGuards;

    const allLeavesExist =
      prevLeafPaths.length > 0 && prevLeafPaths.every((p) => this.stateIndex.pathSet.has(p));

    if (sameMachine && allLeavesExist && prevPersisted) {
      if (this.mountActor(undefined, prevPersisted)) {
        this.visitedStates = prevVisited;
        this.logs = prevLogs;
        this.historyStack = prevHistory;
        this.forwardStack = prevForward;
        this.lastOnDone = prevOnDone;
        return;
      }
    }
    this.start();
  }

  private captureCheckpoint(): SimCheckpoint | null {
    if (!this.actor) return null;
    return {
      persistedSnapshot: this.actor.getPersistedSnapshot(),
      visited: Array.from(this.visitedStates),
      logs: [...this.logs],
      lastOnDone: this.lastOnDone,
    };
  }

  public stepBack(): boolean {
    const prev = this.historyStack.pop();
    if (!prev) return false;
    const current = this.captureCheckpoint();
    if (!this.mountActor(undefined, prev.persistedSnapshot)) {
      this.historyStack.push(prev);
      return false;
    }
    if (current) {
      this.forwardStack.push(current);
      if (this.forwardStack.length > 60) {
        this.forwardStack.shift();
      }
    }
    this.visitedStates = new Set(prev.visited);
    this.logs = [...prev.logs];
    this.lastOnDone = prev.lastOnDone;
    return true;
  }

  public stepForward(): boolean {
    const next = this.forwardStack.pop();
    if (!next) return false;
    const current = this.captureCheckpoint();
    if (!this.mountActor(undefined, next.persistedSnapshot)) {
      this.forwardStack.push(next);
      return false;
    }
    if (current) {
      this.historyStack.push(current);
      if (this.historyStack.length > 60) {
        this.historyStack.shift();
      }
    }
    this.visitedStates = new Set(next.visited);
    this.logs = [...next.logs];
    this.lastOnDone = next.lastOnDone;
    return true;
  }

  public send(event: string, displayLabel?: string): void {
    if (!this.actor || this.error) return;
    const prevState = this.currentState;
    const prevActivePaths = new Set(this.activeStatePaths);
    const persisted = this.actor.getPersistedSnapshot();
    const checkpoint: SimCheckpoint = {
      persistedSnapshot: persisted,
      visited: Array.from(this.visitedStates),
      logs: [...this.logs],
      lastOnDone: this.lastOnDone,
    };
    this.lastFiredActions = [];

    this.actor.send({ type: event });
    const snap = this.actor.getSnapshot();
    this.applySnapshotState(snap);

    // Detect if a compound or parallel container completed and fired `onDone`!
    let firedOnDone: SimOnDoneEvent | null = null;
    for (const path of prevActivePaths) {
      if (this.activeStatePaths.has(path)) continue;
      const info = this.stateIndex.nodes.get(path);
      if (!info) continue;
      const onDoneTargets = normalizeTransitionList(info.node.onDone);
      if (onDoneTargets.length === 0) continue;
      for (const tr of onDoneTargets) {
        const resolved = resolveTargetPath(
          this.machineConfig.id,
          path,
          info.parent,
          tr.target,
          this.stateIndex.pathSet,
          this.stateIndex.idMap,
        );
        if (resolved && this.activeStatePaths.has(resolved)) {
          firedOnDone = { containerPath: path, targetPath: resolved };
          break;
        }
      }
      if (firedOnDone) break;
    }
    this.lastOnDone = firedOnDone;

    this.historyStack.push(checkpoint);
    this.forwardStack = [];
    if (this.historyStack.length > 60) {
      this.historyStack.shift();
    }

    for (const p of this.activeStatePaths) {
      this.visitedStates.add(p);
    }

    this.logs = [
      {
        step: this.logs.length + 1,
        timestamp: new Date().toLocaleTimeString(),
        event: displayLabel ?? event,
        from: prevState,
        to: this.currentState,
        actions: [...this.lastFiredActions],
        onDoneNote: firedOnDone
          ? `${shortStateName(firedOnDone.containerPath)}.onDone → ${shortStateName(firedOnDone.targetPath)}`
          : undefined,
      },
      ...this.logs,
    ];
  }

  /**
   * Collects all triggerable `on` and `after` events across EVERY active region & ancestor container.
   */
  public getAvailableEvents(): AvailableEvent[] {
    if (this.isDone || this.error) return [];

    const result: AvailableEvent[] = [];
    const seenKeys = new Set<string>();

    // Determine region info for a path (the direct child region inside the nearest parallel ancestor)
    const getRegionInfo = (path: string): { label: string; path: string } | undefined => {
      let curr: string | null = path;
      while (curr) {
        const info = this.stateIndex.nodes.get(curr);
        if (info?.isRegion) return { label: info.key, path: info.path };
        curr = info?.parent ?? null;
      }
      return undefined;
    };

    // Walk active leaf paths first (innermost precedence), then active ancestor containers
    const orderedPaths: string[] = [];
    const pushed = new Set<string>();
    for (const leaf of this.activeLeafPaths) {
      let curr: string | null = leaf;
      while (curr) {
        if (!pushed.has(curr)) {
          pushed.add(curr);
          orderedPaths.push(curr);
        }
        curr = this.stateIndex.nodes.get(curr)?.parent ?? null;
      }
    }

    for (const path of orderedPaths) {
      const info = this.stateIndex.nodes.get(path);
      if (!info || info.effType === 'final') continue;
      const node = info.node;
      const regionInfo = getRegionInfo(path);

      const addMap = (
        map: Record<string, TransitionDef> | undefined,
        kind: 'event' | 'after',
      ) => {
        for (const [ev, def] of Object.entries(map ?? {})) {
          const dedupKey = `${path}::${kind}::${ev}`;
          if (seenKeys.has(dedupKey)) continue;
          seenKeys.add(dedupKey);

          const targets = normalizeTransitionList(def).map((tr) => {
            const resolved =
              resolveTargetPath(
                this.machineConfig.id,
                path,
                info.parent,
                tr.target,
                this.stateIndex.pathSet,
                this.stateIndex.idMap,
              ) ?? path;
            return {
              target: tr.target ? shortStateName(resolved) : shortStateName(path),
              resolvedTargetPath: resolved,
              guard: tr.guard,
              guardSatisfied: tr.guard ? Boolean(this.guardValues[tr.guard]) : true,
            };
          });

          result.push({
            event: ev,
            kind,
            sourcePath: path,
            regionLabel: regionInfo?.label,
            regionPath: regionInfo?.path,
            targets,
          });
        }
      };

      addMap(node.on, 'event');
      addMap(node.after, 'after');
    }

    return result;
  }

  public stop(): void {
    if (this.actor) {
      this.actor.stop();
      this.actor = null;
    }
    this.compiledMachine = null;
  }
}
