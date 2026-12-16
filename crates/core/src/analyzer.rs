use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};

use chrono::Utc;

use crate::model::{
    HealthIssue, HealthIssueCode, HealthMetrics, HealthReport, HealthSeverity, HealthStatus,
    IdeaHealthSummary, StateMachineConfig, StateNodeType,
};

#[derive(Debug, Clone)]
struct NormalizedEdge {
    source: String,
    target: String,
    event: String,
    guard: Option<String>,
}

struct MachineGraph {
    state_ids: Vec<String>,
    state_set: BTreeSet<String>,
    edges_by_state: BTreeMap<String, Vec<NormalizedEdge>>,
    all_edges: Vec<NormalizedEdge>,
}

fn build_graph(machine: &StateMachineConfig) -> MachineGraph {
    let state_ids: Vec<String> = machine.states.keys().cloned().collect();
    let state_set: BTreeSet<String> = state_ids.iter().cloned().collect();
    let mut edges_by_state: BTreeMap<String, Vec<NormalizedEdge>> = BTreeMap::new();
    let mut all_edges = Vec::new();

    for (state_id, node) in &machine.states {
        let mut edges = Vec::new();

        for (event, def) in &node.on {
            for tr in def.targets() {
                let target = tr
                    .target
                    .as_deref()
                    .filter(|t| !t.is_empty())
                    .unwrap_or(state_id.as_str())
                    .to_string();
                edges.push(NormalizedEdge {
                    source: state_id.clone(),
                    target,
                    event: event.clone(),
                    guard: tr.guard.clone(),
                });
            }
        }

        for (delay, def) in &node.after {
            for tr in def.targets() {
                let target = tr
                    .target
                    .as_deref()
                    .filter(|t| !t.is_empty())
                    .unwrap_or(state_id.as_str())
                    .to_string();
                edges.push(NormalizedEdge {
                    source: state_id.clone(),
                    target,
                    event: delay.clone(),
                    guard: tr.guard.clone(),
                });
            }
        }

        all_edges.extend(edges.iter().cloned());
        edges_by_state.insert(state_id.clone(), edges);
    }

    MachineGraph {
        state_ids,
        state_set,
        edges_by_state,
        all_edges,
    }
}

/// BFS reachability starting from `machine.initial` over valid state targets.
fn find_reachable(initial: &str, graph: &MachineGraph) -> BTreeSet<String> {
    let mut visited = BTreeSet::new();
    if !graph.state_set.contains(initial) {
        return visited;
    }

    let mut queue = VecDeque::new();
    visited.insert(initial.to_string());
    queue.push_back(initial.to_string());

    while let Some(curr) = queue.pop_front() {
        if let Some(outgoing) = graph.edges_by_state.get(&curr) {
            for edge in outgoing {
                if graph.state_set.contains(&edge.target) && visited.insert(edge.target.clone()) {
                    queue.push_back(edge.target.clone());
                }
            }
        }
    }

    visited
}

struct TarjanState<'a> {
    graph: &'a MachineGraph,
    index: usize,
    indices: HashMap<&'a str, usize>,
    lowlink: HashMap<&'a str, usize>,
    on_stack: BTreeSet<&'a str>,
    stack: Vec<&'a str>,
    cyclic_sccs: Vec<Vec<String>>,
}

impl<'a> TarjanState<'a> {
    fn new(graph: &'a MachineGraph) -> Self {
        Self {
            graph,
            index: 0,
            indices: HashMap::new(),
            lowlink: HashMap::new(),
            on_stack: BTreeSet::new(),
            stack: Vec::new(),
            cyclic_sccs: Vec::new(),
        }
    }

    fn run(mut self) -> Vec<Vec<String>> {
        for state_id in &self.graph.state_ids {
            let v = state_id.as_str();
            if !self.indices.contains_key(v) {
                self.strong_connect(v);
            }
        }
        self.cyclic_sccs
    }

    fn strong_connect(&mut self, v: &'a str) {
        self.indices.insert(v, self.index);
        self.lowlink.insert(v, self.index);
        self.index += 1;
        self.stack.push(v);
        self.on_stack.insert(v);

        if let Some(edges) = self.graph.edges_by_state.get(v) {
            for edge in edges {
                let w = edge.target.as_str();
                if !self.graph.state_set.contains(w) {
                    continue;
                }
                if !self.indices.contains_key(w) {
                    self.strong_connect(w);
                    let lw = self.lowlink[w];
                    let lv = self.lowlink.get_mut(v).expect("v must exist in lowlink");
                    if lw < *lv {
                        *lv = lw;
                    }
                } else if self.on_stack.contains(w) {
                    let iw = self.indices[w];
                    let lv = self.lowlink.get_mut(v).expect("v must exist in lowlink");
                    if iw < *lv {
                        *lv = iw;
                    }
                }
            }
        }

        if self.lowlink[v] == self.indices[v] {
            let mut component: Vec<String> = Vec::new();
            while let Some(w) = self.stack.pop() {
                self.on_stack.remove(w);
                component.push(w.to_string());
                if w == v {
                    break;
                }
            }
            component.sort();

            if component.len() > 1 {
                self.cyclic_sccs.push(component);
            } else if component.len() == 1 {
                let single = &component[0];
                let has_self_loop = self
                    .graph
                    .edges_by_state
                    .get(single)
                    .map(|edges| edges.iter().any(|e| e.target == *single))
                    .unwrap_or(false);
                if has_self_loop {
                    self.cyclic_sccs.push(component);
                }
            }
        }
    }
}

fn is_error_event(event: &str) -> bool {
    let upper = event.to_ascii_uppercase();
    upper
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|tok| !tok.is_empty())
        .any(|tok| {
            tok == "ERR"
                || tok.contains("ERROR")
                || tok.contains("FAIL")
                || tok.contains("REJECT")
                || tok.contains("ABORT")
                || tok.contains("CANCEL")
                || tok.contains("EXCEPTION")
                || tok.contains("FAULT")
        })
}

fn is_timeout_event(event: &str) -> bool {
    let upper = event.to_ascii_uppercase();
    if upper.contains("TIMEOUT") || upper.contains("TIME_OUT") {
        return true;
    }
    upper
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|tok| !tok.is_empty())
        .any(|tok| tok.contains("EXPIRE") || tok.contains("DEADLINE"))
}

/// Runs deterministic static graph topology & engineering health analysis on a `StateMachineConfig`.
pub fn analyze_machine_health(machine: &StateMachineConfig) -> HealthReport {
    let mut issues: Vec<HealthIssue> = Vec::new();
    let graph = build_graph(machine);

    // 1. Empty states check
    if graph.state_ids.is_empty() {
        issues.push(HealthIssue {
            code: HealthIssueCode::EmptyStates,
            severity: HealthSeverity::Error,
            message: "状态机未定义任何状态节点（states 为空）。".to_string(),
            suggestion: "至少添加一个初始状态节点及后续流转状态。".to_string(),
            state_id: None,
            related_states: Vec::new(),
            event: None,
        });
    }

    // 2. Initial state existence check
    if !graph.state_set.contains(&machine.initial) {
        issues.push(HealthIssue {
            code: HealthIssueCode::InvalidInitialState,
            severity: HealthSeverity::Error,
            message: format!("初始状态 \"{}\" 不存在于 states 定义中。", machine.initial),
            suggestion: format!(
                "请将 initial 修改为已存在的状态名称，或在 states 中补全 \"{}\"。",
                machine.initial
            ),
            state_id: None,
            related_states: Vec::new(),
            event: None,
        });
    }

    // 3. Broken transition targets
    for edge in &graph.all_edges {
        if !graph.state_set.contains(&edge.target) {
            issues.push(HealthIssue {
                code: HealthIssueCode::BrokenTransitionTarget,
                severity: HealthSeverity::Error,
                message: format!(
                    "状态 \"{}\" 在事件 \"{}\" 下指向了不存在的目标状态 \"{}\"。",
                    edge.source, edge.event, edge.target
                ),
                suggestion: format!(
                    "检查目标状态名拼写，或在 states 中创建 \"{}\" 节点。",
                    edge.target
                ),
                state_id: Some(edge.source.clone()),
                related_states: Vec::new(),
                event: Some(edge.event.clone()),
            });
        }
    }

    // 4. Unreachable island states (BFS from initial)
    let reachable = find_reachable(&machine.initial, &graph);
    if graph.state_set.contains(&machine.initial) {
        for state_id in &graph.state_ids {
            if !reachable.contains(state_id) {
                issues.push(HealthIssue {
                    code: HealthIssueCode::UnreachableState,
                    severity: HealthSeverity::Warning,
                    message: format!(
                        "状态 \"{}\" 是不可达孤岛状态，无法从初始状态 \"{}\" 到达。",
                        state_id, machine.initial
                    ),
                    suggestion: format!("添加指向 \"{}\" 的入边事件，或删除该冗余状态。", state_id),
                    state_id: Some(state_id.clone()),
                    related_states: Vec::new(),
                    event: None,
                });
            }
        }
    }

    // 5. Per-state dead-end, final-state integrity, and async resilience checks
    let mut final_states = 0usize;
    let mut async_states = 0usize;

    for (state_id, node) in &machine.states {
        let outgoing = graph
            .edges_by_state
            .get(state_id)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        let valid_outgoing = outgoing
            .iter()
            .filter(|e| graph.state_set.contains(&e.target))
            .count();

        if node.node_type == StateNodeType::Final {
            final_states += 1;
            if !outgoing.is_empty() {
                issues.push(HealthIssue {
                    code: HealthIssueCode::FinalStateHasTransitions,
                    severity: HealthSeverity::Warning,
                    message: format!(
                        "终态 \"{}\" (type: \"final\") 不应包含向外流转的事件（当前有 {} 条出边）。",
                        state_id,
                        outgoing.len()
                    ),
                    suggestion: "移除终态上的 on/after 转移，或将其 type 改为 \"atomic\"。"
                        .to_string(),
                    state_id: Some(state_id.clone()),
                    related_states: Vec::new(),
                    event: None,
                });
            }
            continue;
        }

        // 5a. Dead-end non-final state
        if valid_outgoing == 0 {
            issues.push(HealthIssue {
                code: HealthIssueCode::DeadEndState,
                severity: HealthSeverity::Warning,
                message: format!("非终态 \"{}\" 是死胡同状态，没有任何有效的向外流转事件。", state_id),
                suggestion: format!(
                    "如果 \"{}\" 表示流程结束，请将其 type 标记为 \"final\"；否则请补充流转事件。",
                    state_id
                ),
                state_id: Some(state_id.clone()),
                related_states: Vec::new(),
                event: None,
            });
        }

        // 5b. Async resilience checks (ERROR + TIMEOUT)
        let is_async = node.meta.as_ref().map(|m| m.is_async).unwrap_or(false);
        if is_async {
            async_states += 1;
            let has_error = node.on.keys().any(|ev| is_error_event(ev));
            let has_timeout =
                !node.after.is_empty() || node.on.keys().any(|ev| is_timeout_event(ev));

            if !has_error {
                issues.push(HealthIssue {
                    code: HealthIssueCode::AsyncMissingErrorHandler,
                    severity: HealthSeverity::Error,
                    message: format!(
                        "异步状态 \"{}\" (meta.isAsync: true) 缺少异常兜底分支（如 ERROR / FAIL / REJECT）。",
                        state_id
                    ),
                    suggestion: format!(
                        "在 \"{}.on\" 中补充失败/错误事件，引导至重试或失败处理状态。",
                        state_id
                    ),
                    state_id: Some(state_id.clone()),
                    related_states: Vec::new(),
                    event: None,
                });
            }

            if !has_timeout {
                issues.push(HealthIssue {
                    code: HealthIssueCode::AsyncMissingTimeout,
                    severity: HealthSeverity::Warning,
                    message: format!(
                        "异步状态 \"{}\" (meta.isAsync: true) 缺少超时兜底（TIMEOUT 事件或 after 延迟转移）。",
                        state_id
                    ),
                    suggestion: format!(
                        "在 \"{}.on\" 中增加 TIMEOUT 事件，或配置 after 延迟转移，防止外部调用挂起导致永久卡死。",
                        state_id
                    ),
                    state_id: Some(state_id.clone()),
                    related_states: Vec::new(),
                    event: None,
                });
            }
        }
    }

    // 6. Tarjan SCC analysis for trap infinite loops & unguarded retry cycles
    let cyclic_sccs = TarjanState::new(&graph).run();
    for scc in &cyclic_sccs {
        let scc_set: BTreeSet<&str> = scc.iter().map(String::as_str).collect();
        let mut internal_edges: Vec<&NormalizedEdge> = Vec::new();
        let mut exit_edges: Vec<&NormalizedEdge> = Vec::new();

        for u in scc {
            if let Some(edges) = graph.edges_by_state.get(u) {
                for edge in edges {
                    if !graph.state_set.contains(&edge.target) {
                        continue;
                    }
                    if scc_set.contains(edge.target.as_str()) {
                        internal_edges.push(edge);
                    } else {
                        exit_edges.push(edge);
                    }
                }
            }
        }

        let cycle_label = scc.join(" -> ");

        if exit_edges.is_empty() {
            for state_id in scc {
                let message = if scc.len() == 1 {
                    format!(
                        "状态 \"{}\" 仅存在自循环，没有任何跳出路径，将陷入死循环。",
                        state_id
                    )
                } else {
                    format!(
                        "状态集合 [{}] 构成无出口陷阱环（Trap Cycle），一旦进入将永远无法离开。",
                        cycle_label
                    )
                };
                issues.push(HealthIssue {
                    code: HealthIssueCode::PotentialInfiniteLoop,
                    severity: HealthSeverity::Error,
                    message,
                    suggestion: "为该环路中的至少一个状态增加出口转移（例如超过最大重试次数后转入 FAILED 终态）。"
                        .to_string(),
                    state_id: Some(state_id.clone()),
                    related_states: scc.clone(),
                    event: None,
                });
            }
        } else if scc.len() > 1 {
            let has_guard = internal_edges
                .iter()
                .any(|e| e.guard.as_deref().map(|g| !g.trim().is_empty()).unwrap_or(false));
            if !has_guard {
                for state_id in scc {
                    issues.push(HealthIssue {
                        code: HealthIssueCode::UnguardedCycle,
                        severity: HealthSeverity::Warning,
                        message: format!(
                            "循环路径 [{}] 中的回退/重试转移均未声明 guard 守卫条件，存在潜在无限重试风险。",
                            cycle_label
                        ),
                        suggestion:
                            "为重试或回环转移添加 guard 守卫（例如 \"canRetry\"），确保循环具备明确收敛边界。"
                                .to_string(),
                        state_id: Some(state_id.clone()),
                        related_states: scc.clone(),
                        event: None,
                    });
                }
            }
        }
    }

    // 7. No final state info notice
    if !graph.state_ids.is_empty() && final_states == 0 {
        issues.push(HealthIssue {
            code: HealthIssueCode::NoFinalState,
            severity: HealthSeverity::Info,
            message: "状态机未定义任何终态（type: \"final\"）。".to_string(),
            suggestion: "若是常驻守护流程可忽略；若为有界业务闭环，建议明确标注成功/失败终态。"
                .to_string(),
            state_id: None,
            related_states: Vec::new(),
            event: None,
        });
    }

    // Index issues by stateId for canvas node highlighting
    let mut node_issues: BTreeMap<String, Vec<HealthIssue>> = BTreeMap::new();
    let mut error_count = 0usize;
    let mut warning_count = 0usize;
    let mut info_count = 0usize;

    for issue in &issues {
        if let Some(state_id) = &issue.state_id {
            node_issues
                .entry(state_id.clone())
                .or_default()
                .push(issue.clone());
        }
        match issue.severity {
            HealthSeverity::Error => error_count += 1,
            HealthSeverity::Warning => warning_count += 1,
            HealthSeverity::Info => info_count += 1,
        }
    }

    let penalty = error_count
        .saturating_mul(25)
        .saturating_add(warning_count.saturating_mul(10))
        .saturating_add(info_count.saturating_mul(2));
    let score = 100usize.saturating_sub(penalty) as u8;

    let status = if error_count > 0 {
        HealthStatus::Critical
    } else if warning_count > 0 {
        HealthStatus::Warning
    } else {
        HealthStatus::Healthy
    };

    HealthReport {
        machine_id: machine.id.clone(),
        status,
        score,
        analyzed_at: Utc::now().to_rfc3339(),
        issues,
        node_issues,
        metrics: HealthMetrics {
            total_states: graph.state_ids.len(),
            reachable_states: reachable.len(),
            unreachable_states: graph.state_ids.len().saturating_sub(reachable.len()),
            final_states,
            async_states,
            total_transitions: graph.all_edges.len(),
            cycle_count: cyclic_sccs.len(),
        },
    }
}

/// Builds a compact health summary suitable for sidebar lists and MCP `list_ideas`.
pub fn summarize_health(report: &HealthReport) -> IdeaHealthSummary {
    let mut error_count = 0usize;
    let mut warning_count = 0usize;
    let mut info_count = 0usize;
    for issue in &report.issues {
        match issue.severity {
            HealthSeverity::Error => error_count += 1,
            HealthSeverity::Warning => warning_count += 1,
            HealthSeverity::Info => info_count += 1,
        }
    }
    IdeaHealthSummary {
        status: report.status,
        score: report.score,
        error_count,
        warning_count,
        info_count,
    }
}
