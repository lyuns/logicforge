import type {
  HealthIssue,
  HealthReport,
  IdeaHealthSummary,
  StateMachineConfig,
} from '../types';
import { normalizeTransitionList } from '../types';

interface NormalizedEdge {
  source: string;
  target: string;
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

/**
 * Full TypeScript parity implementation of Rust `crates/core/src/analyzer.rs`
 * (BFS reachability + Tarjan SCC trap/unguarded cycles + async ERROR/TIMEOUT checks)
 * so GitHub Pages Browser Mode runs the exact same engineering topology analysis.
 */
export function analyzeMachineClient(machine: StateMachineConfig): HealthReport {
  const issues: HealthIssue[] = [];
  const stateIds = Object.keys(machine.states ?? {}).sort();
  const stateSet = new Set(stateIds);
  const edgesByState = new Map<string, NormalizedEdge[]>();
  const allEdges: NormalizedEdge[] = [];

  for (const stateId of stateIds) {
    const node = machine.states[stateId]!;
    const edges: NormalizedEdge[] = [];

    for (const [ev, def] of Object.entries(node.on ?? {})) {
      for (const tr of normalizeTransitionList(def)) {
        edges.push({
          source: stateId,
          target: tr.target && tr.target.length > 0 ? tr.target : stateId,
          event: ev,
          guard: tr.guard,
        });
      }
    }
    for (const [delay, def] of Object.entries(node.after ?? {})) {
      for (const tr of normalizeTransitionList(def)) {
        edges.push({
          source: stateId,
          target: tr.target && tr.target.length > 0 ? tr.target : stateId,
          event: delay,
          guard: tr.guard,
        });
      }
    }
    edgesByState.set(stateId, edges);
    allEdges.push(...edges);
  }

  // 1. Empty states
  if (stateIds.length === 0) {
    issues.push({
      code: 'EMPTY_STATES',
      severity: 'error',
      message: '状态机未定义任何状态节点（states 为空）。',
      suggestion: '至少添加一个初始状态节点及后续流转状态。',
    });
  }

  // 2. Initial state validity
  if (!stateSet.has(machine.initial)) {
    issues.push({
      code: 'INVALID_INITIAL_STATE',
      severity: 'error',
      message: `初始状态 "${machine.initial}" 不存在于 states 定义中。`,
      suggestion: `请将 initial 修改为已存在的状态名称，或在 states 中补全 "${machine.initial}"。`,
    });
  }

  // 3. Broken transition targets
  for (const edge of allEdges) {
    if (!stateSet.has(edge.target)) {
      issues.push({
        code: 'BROKEN_TRANSITION_TARGET',
        severity: 'error',
        stateId: edge.source,
        event: edge.event,
        message: `状态 "${edge.source}" 在事件 "${edge.event}" 下指向了不存在的目标状态 "${edge.target}"。`,
        suggestion: `检查目标状态名拼写，或在 states 中创建 "${edge.target}" 节点。`,
      });
    }
  }

  // 4. BFS Reachability
  const reachable = new Set<string>();
  if (stateSet.has(machine.initial)) {
    const queue = [machine.initial];
    reachable.add(machine.initial);
    while (queue.length > 0) {
      const curr = queue.shift()!;
      for (const edge of edgesByState.get(curr) ?? []) {
        if (stateSet.has(edge.target) && !reachable.has(edge.target)) {
          reachable.add(edge.target);
          queue.push(edge.target);
        }
      }
    }
    for (const stateId of stateIds) {
      if (!reachable.has(stateId)) {
        issues.push({
          code: 'UNREACHABLE_STATE',
          severity: 'warning',
          stateId,
          message: `状态 "${stateId}" 是不可达孤岛状态，无法从初始状态 "${machine.initial}" 到达。`,
          suggestion: `添加指向 "${stateId}" 的入边事件，或删除该冗余状态。`,
        });
      }
    }
  }

  // 5. Per-state dead-end, final integrity & async resilience
  let finalStates = 0;
  let asyncStates = 0;

  for (const stateId of stateIds) {
    const node = machine.states[stateId]!;
    const outgoing = edgesByState.get(stateId) ?? [];
    const validOutgoing = outgoing.filter((e) => stateSet.has(e.target)).length;

    if (node.type === 'final') {
      finalStates += 1;
      if (outgoing.length > 0) {
        issues.push({
          code: 'FINAL_STATE_HAS_TRANSITIONS',
          severity: 'warning',
          stateId,
          message: `终态 "${stateId}" (type: "final") 不应包含向外流转的事件（当前有 ${outgoing.length} 条出边）。`,
          suggestion: '移除终态上的 on/after 转移，或将其 type 改为 "atomic"。',
        });
      }
      continue;
    }

    if (validOutgoing === 0) {
      issues.push({
        code: 'DEAD_END_STATE',
        severity: 'warning',
        stateId,
        message: `非终态 "${stateId}" 是死胡同状态，没有任何有效的向外流转事件。`,
        suggestion: `如果 "${stateId}" 表示流程结束，请将其 type 标记为 "final"；否则请补充流转事件。`,
      });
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
          stateId,
          message: `异步状态 "${stateId}" (meta.isAsync: true) 缺少异常兜底分支（如 ERROR / FAIL / REJECT）。`,
          suggestion: `在 "${stateId}.on" 中补充失败/错误事件，引导至重试或失败处理状态。`,
        });
      }
      if (!hasTimeout) {
        issues.push({
          code: 'ASYNC_MISSING_TIMEOUT',
          severity: 'warning',
          stateId,
          message: `异步状态 "${stateId}" (meta.isAsync: true) 缺少超时兜底（TIMEOUT 事件或 after 延迟转移）。`,
          suggestion: `在 "${stateId}.on" 中增加 TIMEOUT 事件，或配置 after 延迟转移。`,
        });
      }
    }
  }

  // 6. Tarjan's SCC for trap infinite loops & unguarded retry cycles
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
      const w = edge.target;
      if (!stateSet.has(w)) continue;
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
        if ((edgesByState.get(single) ?? []).some((e) => e.target === single)) {
          cyclicSccs.push(component);
        }
      }
    }
  };

  for (const id of stateIds) {
    if (!indices.has(id)) strongConnect(id);
  }

  for (const scc of cyclicSccs) {
    const sccSet = new Set(scc);
    const internalEdges: NormalizedEdge[] = [];
    const exitEdges: NormalizedEdge[] = [];

    for (const u of scc) {
      for (const edge of edgesByState.get(u) ?? []) {
        if (!stateSet.has(edge.target)) continue;
        if (sccSet.has(edge.target)) internalEdges.push(edge);
        else exitEdges.push(edge);
      }
    }

    const cycleLabel = scc.join(' -> ');
    if (exitEdges.length === 0) {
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

  // 7. No final state
  if (stateIds.length > 0 && finalStates === 0) {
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
      totalStates: stateIds.length,
      reachableStates: reachable.size,
      unreachableStates: Math.max(0, stateIds.length - reachable.size),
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
