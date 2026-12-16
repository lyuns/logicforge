import { createActor, setup, type AnyActorRef } from 'xstate';
import type { StateMachineConfig } from '../types';
import { normalizeActions, normalizeTransitionList } from '../types';

export interface SimLogEntry {
  step: number;
  timestamp: string;
  event: string;
  from: string;
  to: string;
  actions: string[];
  guardUsed?: string;
}

export interface AvailableEvent {
  event: string;
  kind: 'event' | 'after';
  targets: Array<{ target: string; guard?: string; guardSatisfied: boolean }>;
}

/**
 * Extracts all unique guard names declared across the state machine.
 */
export function extractGuardNames(machine: StateMachineConfig): string[] {
  const guards = new Set<string>();
  for (const node of Object.values(machine.states ?? {})) {
    for (const def of [...Object.values(node.on ?? {}), ...Object.values(node.after ?? {})]) {
      for (const tr of normalizeTransitionList(def)) {
        if (tr.guard) guards.add(tr.guard);
      }
    }
  }
  return Array.from(guards).sort();
}

/**
 * Extracts all unique action names declared across the state machine.
 */
export function extractActionNames(machine: StateMachineConfig): string[] {
  const actions = new Set<string>();
  for (const node of Object.values(machine.states ?? {})) {
    for (const a of normalizeActions(node.entry)) actions.add(a);
    for (const a of normalizeActions(node.exit)) actions.add(a);
    for (const def of [...Object.values(node.on ?? {}), ...Object.values(node.after ?? {})]) {
      for (const tr of normalizeTransitionList(def)) {
        for (const a of normalizeActions(tr.actions)) actions.add(a);
      }
    }
  }
  return Array.from(actions).sort();
}

/**
 * Builds and runs a genuine XState v5 actor from a local StateMachineConfig.
 * Supports toggling guard boolean evaluations in real time and recording action executions.
 */
export class XStateSandbox {
  private machineConfig: StateMachineConfig;
  private actor: AnyActorRef | null = null;
  private guardValues: Record<string, boolean>;
  private lastFiredActions: string[] = [];
  public currentState: string;
  public isDone = false;
  public visitedStates: Set<string>;
  public logs: SimLogEntry[] = [];
  public error: string | null = null;

  constructor(config: StateMachineConfig, initialGuards?: Record<string, boolean>) {
    this.machineConfig = config;
    const names = extractGuardNames(config);
    this.guardValues = {};
    for (const name of names) {
      this.guardValues[name] = initialGuards?.[name] ?? true;
    }
    this.currentState = config.initial;
    this.visitedStates = new Set([config.initial]);
    this.start();
  }

  public getGuardValues(): Record<string, boolean> {
    return { ...this.guardValues };
  }

  public setGuardValue(name: string, value: boolean): void {
    this.guardValues[name] = value;
  }

  private buildXStateDefinition(initialOverride?: string): Record<string, unknown> {
    const states: Record<string, unknown> = {};
    const validStateSet = new Set(Object.keys(this.machineConfig.states ?? {}));

    for (const [stateId, node] of Object.entries(this.machineConfig.states ?? {})) {
      const xNode: Record<string, unknown> = {};
      if (node.type === 'final') {
        xNode.type = 'final';
      }
      const entry = normalizeActions(node.entry);
      if (entry.length > 0) xNode.entry = entry;
      const exit = normalizeActions(node.exit);
      if (exit.length > 0) xNode.exit = exit;

      if (node.on && Object.keys(node.on).length > 0) {
        const onMap: Record<string, unknown> = {};
        for (const [ev, def] of Object.entries(node.on)) {
          const normalized = normalizeTransitionList(def)
            .filter((tr) => !tr.target || validStateSet.has(tr.target))
            .map((tr) => {
              const out: Record<string, unknown> = {};
              if (tr.target) out.target = tr.target;
              if (tr.guard) out.guard = tr.guard;
              const acts = normalizeActions(tr.actions);
              if (acts.length > 0) out.actions = acts;
              return out;
            });
          if (normalized.length > 0) {
            onMap[ev] = normalized;
          }
        }
        if (Object.keys(onMap).length > 0) {
          xNode.on = onMap;
        }
      }

      // Map `after` delays into manually-triggerable synthetic events `__AFTER_<delay>`
      // so users can step through timeouts deterministically in the sandbox without waiting!
      if (node.after && Object.keys(node.after).length > 0) {
        const onMap = (xNode.on as Record<string, unknown>) ?? {};
        for (const [delay, def] of Object.entries(node.after)) {
          const normalized = normalizeTransitionList(def)
            .filter((tr) => !tr.target || validStateSet.has(tr.target))
            .map((tr) => {
              const out: Record<string, unknown> = {};
              if (tr.target) out.target = tr.target;
              if (tr.guard) out.guard = tr.guard;
              const acts = normalizeActions(tr.actions);
              if (acts.length > 0) out.actions = acts;
              return out;
            });
          if (normalized.length > 0) {
            onMap[`__AFTER_${delay}`] = normalized;
          }
        }
        xNode.on = onMap;
      }

      states[stateId] = xNode;
    }

    return {
      id: this.machineConfig.id || 'sandbox_machine',
      initial: initialOverride ?? this.machineConfig.initial,
      states,
    };
  }

  public start(initialOverride?: string): void {
    this.stop();
    this.error = null;
    this.logs = [];
    this.lastFiredActions = [];

    const startState =
      initialOverride && this.machineConfig.states?.[initialOverride]
        ? initialOverride
        : this.machineConfig.initial;

    if (!this.machineConfig.states?.[startState]) {
      this.error = `初始状态 "${startState}" 不存在，无法启动 XState v5 仿真。`;
      return;
    }

    try {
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
      const machine = setup({ guards: guards as any, actions: actions as any }).createMachine(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        this.buildXStateDefinition(startState) as any,
      );

      this.actor = createActor(machine);
      this.actor.start();

      const snap = this.actor.getSnapshot();
      this.currentState = String(snap.value);
      this.isDone = snap.status === 'done';
      this.visitedStates = new Set([this.currentState]);
    } catch (err) {
      this.error = err instanceof Error ? err.message : String(err);
    }
  }

  public startFrom(stateId: string): void {
    this.start(stateId);
  }

  public send(event: string, displayLabel?: string): void {
    if (!this.actor || this.error) return;
    const prevState = this.currentState;
    this.lastFiredActions = [];

    this.actor.send({ type: event });
    const snap = this.actor.getSnapshot();
    const nextState = String(snap.value);
    this.currentState = nextState;
    this.isDone = snap.status === 'done';
    this.visitedStates.add(nextState);

    this.logs = [
      {
        step: this.logs.length + 1,
        timestamp: new Date().toLocaleTimeString(),
        event: displayLabel ?? event,
        from: prevState,
        to: nextState,
        actions: [...this.lastFiredActions],
      },
      ...this.logs,
    ];
  }

  public getAvailableEvents(): AvailableEvent[] {
    const node = this.machineConfig.states?.[this.currentState];
    if (!node || node.type === 'final') return [];

    const result: AvailableEvent[] = [];

    for (const [ev, def] of Object.entries(node.on ?? {})) {
      result.push({
        event: ev,
        kind: 'event',
        targets: normalizeTransitionList(def).map((tr) => ({
          target: tr.target ?? this.currentState,
          guard: tr.guard,
          guardSatisfied: tr.guard ? Boolean(this.guardValues[tr.guard]) : true,
        })),
      });
    }

    for (const [delay, def] of Object.entries(node.after ?? {})) {
      result.push({
        event: delay,
        kind: 'after',
        targets: normalizeTransitionList(def).map((tr) => ({
          target: tr.target ?? this.currentState,
          guard: tr.guard,
          guardSatisfied: tr.guard ? Boolean(this.guardValues[tr.guard]) : true,
        })),
      });
    }

    return result;
  }

  public stop(): void {
    if (this.actor) {
      this.actor.stop();
      this.actor = null;
    }
  }
}
