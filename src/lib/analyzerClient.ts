import type {
  HealthIssue,
  HealthReport,
  IdeaHealthSummary,
  StateMachineConfig,
} from '../types';
import { normalizeTransitionList } from '../types';
import { collectStateIndex, resolveTargetPath, type StateIndex } from './stateTree';

interface NormalizedEdge {
  source: string;
  rawTarget: string;
  resolvedTarget: string | null;
  event: string;
  guard?: string;
}

function isErrorEvent(event: string): boolean {
  return event
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean)
    .some(
      (tok) =>
        tok === 'ERR' ||
        tok.includes('ERROR') ||
        tok.includes('FAIL') ||
        tok.includes('REJECT') ||
        tok.includes('ABORT') ||
        tok.includes('CANCEL') ||
        tok.includes('EXCEPTION') ||
        tok.includes('FAULT'),
    );
}

function isTimeoutEvent(event: string): boolean {
  const upper = event.toUpperCase();
  if (upper.includes('TIMEOUT') || upper.includes('TIME_OUT')) return true;
  return upper
    .split(/[^A-Z0-9]+/)
    .filter(Boolean)
    .some((tok) => tok.includes('EXPIRE') || tok.includes('DEADLINE'));
}

function regionCanReachFinal(
  path: string,
  index: StateIndex,
  reachable: Set<string>,
): boolean {
  if (!reachable.has(path)) return false;
  const info = index.nodes.get(path);
  if (!info) return false;
  if (info.effType === 'final') return true;
  if (info.effType === 'atomic') return false;
  if (info.effType === 'compound') {
    return Object.keys(info.node.states ?? {}).some((childKey) => {
      const childPath = `${path}.${childKey}`;
      return reachable.has(childPath) && index.nodes.get(childPath)?.effType === 'final';
    });
  }
  const childKeys = Object.keys(info.node.states ?? {});
  return (
    childKeys.length > 0 &&
    childKeys.every((childKey) => regionCanReachFinal(`${path}.${childKey}`, index, reachable))
  );
}

/**
 * Full TypeScript parity implementation of Rust `crates/core/src/analyzer.rs`
 * supporting flat, nested compound, and parallel statecharts (onDone join checks,
 * compound initial checks, region reachability, XState target resolution, Tarjan SCC,
 * and async ERROR/TIMEOUT resilience checks).
 */
export function analyzeMachineClient(machine: StateMachineConfig): HealthReport {
  const issues: HealthIssue[] = [];
  const stateIndex = collectStateIndex(machine);
  const statePaths = [...stateIndex.paths].sort();
  const stateSet = stateIndex.pathSet;
  const isRootParallel = machine.type === 'parallel';

  const edgesByState = new Map<string, NormalizedEdge[]>();
  const allEdges: NormalizedEdge[] = [];

  for (const path of statePaths) {
    const info = stateIndex.nodes.get(path)!;
    const node = info.node;
    const edges: NormalizedEdge[] = [];

    for (const [ev, def] of Object.entries(node.on ?? {})) {
      for (const tr of normalizeTransitionList(def)) {
        const raw = tr.target ?? '';
        const resolved = resolveTargetPath(
          machine.id,
          path,
          info.parent,
          raw,
          stateSet,
          stateIndex.idMap,
        );
        edges.push({
          source: path,
          rawTarget: raw || path,
          resolvedTarget: resolved,
          event: ev,
          guard: tr.guard,
        });
      }
    }

    for (const [delay, def] of Object.entries(node.after ?? {})) {
      for (const tr of normalizeTransitionList(def)) {
        const raw = tr.target ?? '';
        const resolved = resolveTargetPath(
          machine.id,
          path,
          info.parent,
          raw,
          stateSet,
          stateIndex.idMap,
        );
        edges.push({
          source: path,
          rawTarget: raw || path,
          resolvedTarget: resolved,
          event: delay,
          guard: tr.guard,
        });
      }
    }

    for (const tr of normalizeTransitionList(node.onDone)) {
      const raw = tr.target ?? '';
      const resolved = resolveTargetPath(
        machine.id,
        path,
        info.parent,
        raw,
        stateSet,
        stateIndex.idMap,
      );
      edges.push({
        source: path,
        rawTarget: raw || path,
        resolvedTarget: resolved,
        event: 'onDone',
        guard: tr.guard,
      });
    }

    edgesByState.set(path, edges);
    allEdges.push(...edges);
  }

  const hasAncestorExit = (path: string): boolean => {
    let curr = stateIndex.nodes.get(path)?.parent ?? null;
    while (curr) {
      const ancestorEdges = edgesByState.get(curr) ?? [];
      if (ancestorEdges.some((e) => e.event !== 'onDone' && e.resolvedTarget !== null)) {
        return true;
      }
      curr = stateIndex.nodes.get(curr)?.parent ?? null;
    }
    return false;
  };

  const containerHasEscapingEdge = (containerPath: string): boolean => {
    const prefix = `${containerPath}.`;
    return allEdges.some((e) => {
      if ((e.source === containerPath || e.source.startsWith(prefix)) && e.resolvedTarget) {
        return e.resolvedTarget !== containerPath && !e.resolvedTarget.startsWith(prefix);
      }
      return false;
    });
  };

  // 1. Empty states
  if (statePaths.length === 0) {
    issues.push({
      code: 'EMPTY_STATES',
      severity: 'error',
      message: '状态机未定义任何状态节点（states 为空）。',
      suggestion: '至少添加一个初始状态节点及后续流转状态。',
    });
  }

  // 2. Root initial state validity
  if (!isRootParallel && !(machine.initial in (machine.states ?? {}))) {
    issues.push({
      code: 'INVALID_INITIAL_STATE',
      severity: 'error',
      message: `初始状态 "${machine.initial}" 不存在于 states 定义中。`,
      suggestion: `请将 initial 修改为已存在的状态名称，或在 states 中补全 "${machine.initial}"。`,
    });
  }

  // 3. Compound & parallel container validity
  for (const path of statePaths) {
    const info = stateIndex.nodes.get(path)!;
    const childKeys = Object.keys(info.node.states ?? {});
    if (info.effType === 'compound') {
      if (childKeys.length === 0) {
        issues.push({
          code: 'EMPTY_CONTAINER_STATE',
          severity: 'error',
          stateId: path,
          message: `复合状态 "${path}" (type: "compound") 未定义任何子状态（states 为空）。`,
          suggestion: `在 "${path}.states" 中添加子状态并指定 initial，或将其 type 改为 "atomic"。`,
        });
      } else if (!info.node.initial || !(info.node.initial in (info.node.states ?? {}))) {
        issues.push({
          code: 'INVALID_COMPOUND_INITIAL',
          severity: 'error',
          stateId: path,
          message: `复合状态 "${path}" 缺少有效的 initial 子状态（当前为 "${info.node.initial ?? '<missing>'}"）。`,
          suggestion: `在 "${path}" 上设置 initial 为其 states 中的某个直接子状态名。`,
        });
      }
    } else if (info.effType === 'parallel' && childKeys.length === 0) {
      issues.push({
        code: 'EMPTY_CONTAINER_STATE',
        severity: 'error',
        stateId: path,
        message: `并行状态 "${path}" (type: "parallel") 未定义任何并行区域（states 为空）。`,
        suggestion: `在 "${path}.states" 中至少添加两个并行区域。`,
      });
    }
  }

  // 4. Broken transition targets
  for (const edge of allEdges) {
    if (!edge.resolvedTarget) {
      issues.push({
        code: 'BROKEN_TRANSITION_TARGET',
        severity: 'error',
        stateId: edge.source,
        event: edge.event,
        message: `状态 "${edge.source}" 在事件 "${edge.event}" 下指向了不存在的目标状态 "${edge.rawTarget}"。`,
        suggestion: `检查目标状态路径拼写（支持同级名、Parent.Child、.child 或 #id），或在对应作用域创建 "${edge.rawTarget}"。`,
      });
    }
  }

  // 5. Hierarchical BFS Reachability
  const reachable = new Set<string>();
  const queue: string[] = [];
  const enqueue = (p: string) => {
    if (stateSet.has(p) && !reachable.has(p)) {
      reachable.add(p);
      queue.push(p);
    }
  };

  if (isRootParallel) {
    for (const k of Object.keys(machine.states ?? {})) enqueue(k);
  } else if (stateSet.has(machine.initial)) {
    enqueue(machine.initial);
  }

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const info = stateIndex.nodes.get(curr);
    if (info) {
      if (info.parent) enqueue(info.parent);
      if (info.effType === 'compound' && info.node.initial) {
        enqueue(`${curr}.${info.node.initial}`);
      } else if (info.effType === 'parallel') {
        for (const childKey of Object.keys(info.node.states ?? {})) {
          enqueue(`${curr}.${childKey}`);
        }
      }
    }
    for (const edge of edgesByState.get(curr) ?? []) {
      if (edge.resolvedTarget) enqueue(edge.resolvedTarget);
    }
  }

  const rootValid = isRootParallel || stateSet.has(machine.initial);
  if (rootValid) {
    for (const path of statePaths) {
      if (!reachable.has(path)) {
        issues.push({
          code: 'UNREACHABLE_STATE',
          severity: 'warning',
          stateId: path,
          message: `状态 "${path}" 是不可达孤岛状态，无法从初始入口到达。`,
          suggestion: `添加指向 "${path}" 的入边事件，或删除该冗余状态。`,
        });
      }
    }
  }

  // 6. Parallel & Compound onDone reachability checks
  for (const path of statePaths) {
    const info = stateIndex.nodes.get(path)!;
    if (normalizeTransitionList(info.node.onDone).length === 0) continue;
    if (info.effType === 'parallel') {
      for (const regionKey of Object.keys(info.node.states ?? {})) {
        const regionPath = `${path}.${regionKey}`;
        if (!regionCanReachFinal(regionPath, stateIndex, reachable)) {
          issues.push({
            code: 'PARALLEL_REGION_MISSING_FINAL',
            severity: 'warning',
            stateId: regionPath,
            relatedStates: [path],
            event: 'onDone',
            message: `并行状态 "${path}" 定义了 onDone，但区域 "${regionKey}" 缺少可达终态（type: "final"），onDone 将永远无法触发。`,
            suggestion: `在并行区域 "${regionPath}" 中添加至少一个可达的 final 终态，使所有区域都能汇聚触发 onDone。`,
          });
        }
      }
    } else if (info.effType === 'compound') {
      if (!regionCanReachFinal(path, stateIndex, reachable)) {
        issues.push({
          code: 'COMPOUND_MISSING_FINAL_FOR_ON_DONE',
          severity: 'warning',
          stateId: path,
          event: 'onDone',
          message: `复合状态 "${path}" 定义了 onDone，但其子状态中缺少可达的 final 终态，onDone 无法触发。`,
          suggestion: `在 "${path}.states" 中添加可达的 type: "final" 子状态。`,
        });
      }
    }
  }

  // 7. Per-state dead-end, final integrity & async resilience
  let finalStates = 0;
  let asyncStates = 0;

  for (const path of statePaths) {
    const info = stateIndex.nodes.get(path)!;
    const node = info.node;
    const outgoing = edgesByState.get(path) ?? [];
    const validOutgoing = outgoing.filter((e) => e.resolvedTarget !== null).length;

    if (info.effType === 'final') {
      finalStates += 1;
      if (outgoing.length > 0) {
        issues.push({
          code: 'FINAL_STATE_HAS_TRANSITIONS',
          severity: 'warning',
          stateId: path,
          message: `终态 "${path}" (type: "final") 不应包含向外流转的事件（当前有 ${outgoing.length} 条出边）。`,
          suggestion: '移除终态上的 on/after 转移，或将其 type 改为 "atomic"。',
        });
      }
      continue;
    }

    if (info.effType === 'atomic') {
      if (validOutgoing === 0 && !hasAncestorExit(path)) {
        issues.push({
          code: 'DEAD_END_STATE',
          severity: 'warning',
          stateId: path,
          message: `非终态 "${path}" 是死胡同状态，没有任何有效的向外流转事件。`,
          suggestion: `如果 "${path}" 表示流程结束，请将其 type 标记为 "final"；否则请补充流转事件。`,
        });
      }
    } else if (info.effType === 'compound' || info.effType === 'parallel') {
      const hasChildren = Object.keys(node.states ?? {}).length > 0;
      const hasInternalFinal = regionCanReachFinal(path, stateIndex, reachable);
      if (
        hasChildren &&
        validOutgoing === 0 &&
        !containerHasEscapingEdge(path) &&
        !hasInternalFinal &&
        !info.isRegion
      ) {
        issues.push({
          code: 'DEAD_END_STATE',
          severity: 'warning',
          stateId: path,
          message: `容器状态 "${path}" 既无出口转移（on / onDone），内部也无法到达终态。`,
          suggestion: `为 "${path}" 添加出口事件或 onDone（并在内部补全 final 子状态）。`,
        });
      }
    }

    if (node.meta?.isAsync) {
      asyncStates += 1;
      const eventNames = Object.keys(node.on ?? {});
      const hasError = eventNames.some(isErrorEvent);
      const hasTimeout =
        Object.keys(node.after ?? {}).length > 0 || eventNames.some(isTimeoutEvent);

      if (!hasError) {
        issues.push({
          code: 'ASYNC_MISSING_ERROR_HANDLER',
          severity: 'error',
          stateId: path,
          message: `异步状态 "${path}" (meta.isAsync: true) 缺少异常兜底分支（如 ERROR / FAIL / REJECT）。`,
          suggestion: `在 "${path}.on" 中补充失败/错误事件，引导至重试或失败处理状态。`,
        });
      }
      if (!hasTimeout) {
        issues.push({
          code: 'ASYNC_MISSING_TIMEOUT',
          severity: 'warning',
          stateId: path,
          message: `异步状态 "${path}" (meta.isAsync: true) 缺少超时兜底（TIMEOUT 事件或 after 延迟转移）。`,
          suggestion: `在 "${path}.on" 中增加 TIMEOUT 事件，或配置 after 延迟转移。`,
        });
      }
    }
  }

  // 8. Tarjan's SCC for trap infinite loops & unguarded retry cycles
  let index = 0;
  const indices = new Map<string, number>();
  const lowlink = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const cyclicSccs: string[][] = [];

  const strongConnect = (v: string) => {
    indices.set(v, index);
    lowlink.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);

    for (const edge of edgesByState.get(v) ?? []) {
      const w = edge.resolvedTarget;
      if (!w || !stateSet.has(w)) continue;
      if (!indices.has(w)) {
        strongConnect(w);
        lowlink.set(v, Math.min(lowlink.get(v)!, lowlink.get(w)!));
      } else if (onStack.has(w)) {
        lowlink.set(v, Math.min(lowlink.get(v)!, indices.get(w)!));
      }
    }

    if (lowlink.get(v) === indices.get(v)) {
      const component: string[] = [];
      while (stack.length > 0) {
        const w = stack.pop()!;
        onStack.delete(w);
        component.push(w);
        if (w === v) break;
      }
      component.sort();
      if (component.length > 1) {
        cyclicSccs.push(component);
      } else if (component.length === 1) {
        const single = component[0]!;
        if ((edgesByState.get(single) ?? []).some((e) => e.resolvedTarget === single)) {
          cyclicSccs.push(component);
        }
      }
    }
  };

  for (const id of statePaths) {
    if (!indices.has(id)) strongConnect(id);
  }

  for (const scc of cyclicSccs) {
    const sccSet = new Set(scc);
    const internalEdges: NormalizedEdge[] = [];
    const exitEdges: NormalizedEdge[] = [];

    for (const u of scc) {
      for (const edge of edgesByState.get(u) ?? []) {
        if (!edge.resolvedTarget || !stateSet.has(edge.resolvedTarget)) continue;
        if (sccSet.has(edge.resolvedTarget)) internalEdges.push(edge);
        else exitEdges.push(edge);
      }
    }

    const ancestorEscape = scc.some((u) => hasAncestorExit(u));
    const cycleLabel = scc.join(' -> ');

    if (exitEdges.length === 0 && !ancestorEscape) {
      for (const stateId of scc) {
        issues.push({
          code: 'POTENTIAL_INFINITE_LOOP',
          severity: 'error',
          stateId,
          relatedStates: scc,
          message:
            scc.length === 1
              ? `状态 "${stateId}" 仅存在自循环，没有任何跳出路径，将陷入死循环。`
              : `状态集合 [${cycleLabel}] 构成无出口陷阱环（Trap Cycle），一旦进入将永远无法离开。`,
          suggestion: '为该环路中的至少一个状态增加出口转移（例如超过最大重试次数后转入 FAILED 终态）。',
        });
      }
    } else if (scc.length > 1) {
      const hasGuard = internalEdges.some((e) => Boolean(e.guard?.trim()));
      if (!hasGuard) {
        for (const stateId of scc) {
          issues.push({
            code: 'UNGUARDED_CYCLE',
            severity: 'warning',
            stateId,
            relatedStates: scc,
            message: `循环路径 [${cycleLabel}] 中的回退/重试转移均未声明 guard 守卫条件，存在潜在无限重试风险。`,
            suggestion: '为重试或回环转移添加 guard 守卫（例如 "canRetry"），确保循环具备明确收敛边界。',
          });
        }
      }
    }
  }

  // 9. No final state
  if (statePaths.length > 0 && finalStates === 0) {
    issues.push({
      code: 'NO_FINAL_STATE',
      severity: 'info',
      message: '状态机未定义任何终态（type: "final"）。',
      suggestion: '若是常驻守护流程可忽略；若为有界业务闭环，建议明确标注成功/失败终态。',
    });
  }

  const nodeIssues: Record<string, HealthIssue[]> = {};
  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;

  for (const issue of issues) {
    if (issue.stateId) {
      (nodeIssues[issue.stateId] ??= []).push(issue);
    }
    if (issue.severity === 'error') errorCount += 1;
    else if (issue.severity === 'warning') warningCount += 1;
    else infoCount += 1;
  }

  const score = Math.max(0, 100 - errorCount * 25 - warningCount * 10 - infoCount * 2);
  const status = errorCount > 0 ? 'critical' : warningCount > 0 ? 'warning' : 'healthy';

  return {
    machineId: machine.id,
    status,
    score,
    analyzedAt: new Date().toISOString(),
    issues,
    nodeIssues,
    metrics: {
      totalStates: statePaths.length,
      reachableStates: reachable.size,
      unreachableStates: Math.max(0, statePaths.length - reachable.size),
      finalStates,
      asyncStates,
      totalTransitions: allEdges.length,
      cycleCount: cyclicSccs.length,
    },
  };
}

export function summarizeHealthClient(report: HealthReport): IdeaHealthSummary {
  let errorCount = 0;
  let warningCount = 0;
  let infoCount = 0;
  for (const issue of report.issues) {
    if (issue.severity === 'error') errorCount += 1;
    else if (issue.severity === 'warning') warningCount += 1;
    else infoCount += 1;
  }
  return {
    status: report.status,
    score: report.score,
    errorCount,
    warningCount,
    infoCount,
  };
}
