use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};

use chrono::Utc;

use crate::model::{
    HealthIssue, HealthIssueCode, HealthMetrics, HealthReport, HealthSeverity, HealthStatus,
    IdeaHealthSummary, StateMachineConfig, StateNodeConfig, StateNodeType,
};

#[derive(Debug, Clone)]
struct NormalizedEdge {
    source: String,
    raw_target: String,
    resolved_target: Option<String>,
    event: String,
    guard: Option<String>,
}

struct IndexedNode<'a> {
    parent: Option<String>,
    eff_type: StateNodeType,
    node: &'a StateNodeConfig,
}

struct MachineGraph<'a> {
    state_paths: Vec<String>,
    state_set: BTreeSet<String>,
    nodes: BTreeMap<String, IndexedNode<'a>>,
    edges_by_state: BTreeMap<String, Vec<NormalizedEdge>>,
    all_edges: Vec<NormalizedEdge>,
}

fn collect_nodes<'a>(
    prefix: Option<&str>,
    states: &'a BTreeMap<String, StateNodeConfig>,
    nodes: &mut BTreeMap<String, IndexedNode<'a>>,
    id_map: &mut HashMap<String, String>,
) {
    for (key, node) in states {
        let path = match prefix {
            Some(p) => format!("{p}.{key}"),
            None => key.clone(),
        };
        if let Some(custom_id) = node.id.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            id_map.insert(custom_id.to_string(), path.clone());
        }
        let eff_type = node.effective_type();
        nodes.insert(
            path.clone(),
            IndexedNode {
                parent: prefix.map(str::to_string),
                eff_type,
                node,
            },
        );
        if !node.states.is_empty() {
            collect_nodes(Some(&path), &node.states, nodes, id_map);
        }
    }
}

/// Resolves XState v5 transition target syntax:
/// - `#customId` or `#customId.child` (or `#machineId.path`)
/// - `.child` or `.child.grandchild` (relative child of `source_path`)
/// - sibling or ancestor-scoped paths (`Retrying`, `Parent.Child`, `Published`)
fn resolve_target(
    machine_id: &str,
    source_path: &str,
    source_parent: Option<&str>,
    raw_target: &str,
    state_set: &BTreeSet<String>,
    id_map: &HashMap<String, String>,
) -> Option<String> {
    let trimmed = raw_target.trim();
    if trimmed.is_empty() {
        return Some(source_path.to_string());
    }

    // 1. Absolute ID reference: `#id` or `#id.sub.path`
    if let Some(after_hash) = trimmed.strip_prefix('#') {
        let (id_head, rest) = match after_hash.split_once('.') {
            Some((h, r)) => (h, Some(r)),
            None => (after_hash, None),
        };
        if id_head == machine_id {
            if let Some(r) = rest {
                if state_set.contains(r) {
                    return Some(r.to_string());
                }
            }
        }
        if let Some(base_path) = id_map.get(id_head) {
            let candidate = match rest {
                Some(r) => format!("{base_path}.{r}"),
                None => base_path.clone(),
            };
            if state_set.contains(&candidate) {
                return Some(candidate);
            }
        }
        return None;
    }

    // 2. Relative child reference: `.child` or `.child.grandchild`
    if let Some(child_rel) = trimmed.strip_prefix('.') {
        let candidate = format!("{source_path}.{child_rel}");
        if state_set.contains(&candidate) {
            return Some(candidate);
        }
        return None;
    }

    // 3. Walk up scopes from `source_parent` to root
    let mut scope: Option<&str> = source_parent;
    loop {
        let candidate = match scope {
            Some(p) => format!("{p}.{trimmed}"),
            None => trimmed.to_string(),
        };
        if state_set.contains(&candidate) {
            return Some(candidate);
        }
        match scope {
            Some(p) => {
                scope = p.rsplit_once('.').map(|(parent, _)| parent);
            }
            None => break,
        }
    }

    None
}

fn build_graph(machine: &StateMachineConfig) -> MachineGraph<'_> {
    let mut nodes: BTreeMap<String, IndexedNode<'_>> = BTreeMap::new();
    let mut id_map: HashMap<String, String> = HashMap::new();
    collect_nodes(None, &machine.states, &mut nodes, &mut id_map);

    let state_paths: Vec<String> = nodes.keys().cloned().collect();
    let state_set: BTreeSet<String> = state_paths.iter().cloned().collect();
    let mut edges_by_state: BTreeMap<String, Vec<NormalizedEdge>> = BTreeMap::new();
    let mut all_edges = Vec::new();

    for (path, info) in &nodes {
        let mut edges = Vec::new();
        let node = info.node;

        for (event, def) in &node.on {
            for tr in def.targets() {
                let raw = tr.target.as_deref().unwrap_or("");
                let resolved = resolve_target(
                    &machine.id,
                    path,
                    info.parent.as_deref(),
                    raw,
                    &state_set,
                    &id_map,
                );
                edges.push(NormalizedEdge {
                    source: path.clone(),
                    raw_target: if raw.is_empty() {
                        path.clone()
                    } else {
                        raw.to_string()
                    },
                    resolved_target: resolved,
                    event: event.clone(),
                    guard: tr.guard.clone(),
                });
            }
        }

        for (delay, def) in &node.after {
            for tr in def.targets() {
                let raw = tr.target.as_deref().unwrap_or("");
                let resolved = resolve_target(
                    &machine.id,
                    path,
                    info.parent.as_deref(),
                    raw,
                    &state_set,
                    &id_map,
                );
                edges.push(NormalizedEdge {
                    source: path.clone(),
                    raw_target: if raw.is_empty() {
                        path.clone()
                    } else {
                        raw.to_string()
                    },
                    resolved_target: resolved,
                    event: delay.clone(),
                    guard: tr.guard.clone(),
                });
            }
        }

        for tr in node.on_done.targets() {
            let raw = tr.target.as_deref().unwrap_or("");
            let resolved = resolve_target(
                &machine.id,
                path,
                info.parent.as_deref(),
                raw,
                &state_set,
                &id_map,
            );
            edges.push(NormalizedEdge {
                source: path.clone(),
                raw_target: if raw.is_empty() {
                    path.clone()
                } else {
                    raw.to_string()
                },
                resolved_target: resolved,
                event: "onDone".to_string(),
                guard: tr.guard.clone(),
            });
        }

        all_edges.extend(edges.iter().cloned());
        edges_by_state.insert(path.clone(), edges);
    }

    MachineGraph {
        state_paths,
        state_set,
        nodes,
        edges_by_state,
        all_edges,
    }
}

/// Checks whether a state (or region) can reach at least one `Final` state within its subtree.
fn region_can_reach_final(
    path: &str,
    graph: &MachineGraph<'_>,
    reachable: &BTreeSet<String>,
) -> bool {
    if !reachable.contains(path) {
        return false;
    }
    let Some(info) = graph.nodes.get(path) else {
        return false;
    };
    match info.eff_type {
        StateNodeType::Final => true,
        StateNodeType::Atomic => false,
        StateNodeType::Compound => info.node.states.keys().any(|child_key| {
            let child_path = format!("{path}.{child_key}");
            reachable.contains(&child_path)
                && graph
                    .nodes
                    .get(&child_path)
                    .map(|c| c.eff_type == StateNodeType::Final)
                    .unwrap_or(false)
        }),
        StateNodeType::Parallel => {
            !info.node.states.is_empty()
                && info.node.states.keys().all(|child_key| {
                    let child_path = format!("{path}.{child_key}");
                    region_can_reach_final(&child_path, graph, reachable)
                })
        }
    }
}

/// Hierarchical BFS reachability:
/// - Entering a `compound` state automatically enters its `initial` child
/// - Entering a `parallel` state automatically enters ALL child regions simultaneously
/// - Entering any nested target automatically marks its ancestors as active/reachable
fn find_reachable(machine: &StateMachineConfig, graph: &MachineGraph<'_>) -> BTreeSet<String> {
    let mut visited = BTreeSet::new();
    let mut queue = VecDeque::new();

    let enqueue = |p: String, visited: &mut BTreeSet<String>, queue: &mut VecDeque<String>| {
        if graph.state_set.contains(&p) && visited.insert(p.clone()) {
            queue.push_back(p);
        }
    };

    if machine.machine_type == Some(StateNodeType::Parallel) {
        for top_key in machine.states.keys() {
            enqueue(top_key.clone(), &mut visited, &mut queue);
        }
    } else if graph.state_set.contains(&machine.initial) {
        enqueue(machine.initial.clone(), &mut visited, &mut queue);
    }

    while let Some(curr) = queue.pop_front() {
        // Also ensure ancestors of any directly targeted nested state are marked reachable
        if let Some(info) = graph.nodes.get(&curr) {
            if let Some(parent) = &info.parent {
                enqueue(parent.clone(), &mut visited, &mut queue);
            }

            // Structural entry into child states
            match info.eff_type {
                StateNodeType::Compound => {
                    if let Some(init) = info.node.initial.as_deref() {
                        let child_path = format!("{curr}.{init}");
                        enqueue(child_path, &mut visited, &mut queue);
                    }
                }
                StateNodeType::Parallel => {
                    for child_key in info.node.states.keys() {
                        let child_path = format!("{curr}.{child_key}");
                        enqueue(child_path, &mut visited, &mut queue);
                    }
                }
                _ => {}
            }
        }

        // Explicit outgoing transitions (on, after, onDone)
        if let Some(outgoing) = graph.edges_by_state.get(&curr) {
            for edge in outgoing {
                if let Some(target) = &edge.resolved_target {
                    enqueue(target.clone(), &mut visited, &mut queue);
                }
            }
        }
    }

    visited
}

struct TarjanState<'a> {
    graph: &'a MachineGraph<'a>,
    index: usize,
    indices: HashMap<&'a str, usize>,
    lowlink: HashMap<&'a str, usize>,
    on_stack: BTreeSet<&'a str>,
    stack: Vec<&'a str>,
    cyclic_sccs: Vec<Vec<String>>,
}

impl<'a> TarjanState<'a> {
    fn new(graph: &'a MachineGraph<'a>) -> Self {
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
        for state_id in &self.graph.state_paths {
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
                let Some(target) = edge.resolved_target.as_deref() else {
                    continue;
                };
                if !self.graph.state_set.contains(target) {
                    continue;
                }
                if !self.indices.contains_key(target) {
                    self.strong_connect(target);
                    let lw = self.lowlink[target];
                    let lv = self.lowlink.get_mut(v).expect("v must exist in lowlink");
                    if lw < *lv {
                        *lv = lw;
                    }
                } else if self.on_stack.contains(target) {
                    let iw = self.indices[target];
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
                    .map(|edges| {
                        edges
                            .iter()
                            .any(|e| e.resolved_target.as_deref() == Some(single.as_str()))
                    })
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

fn has_ancestor_exit(path: &str, graph: &MachineGraph<'_>) -> bool {
    let mut curr = graph.nodes.get(path).and_then(|n| n.parent.as_deref());
    while let Some(ancestor) = curr {
        if let Some(edges) = graph.edges_by_state.get(ancestor) {
            if edges
                .iter()
                .any(|e| e.event != "onDone" && e.resolved_target.is_some())
            {
                return true;
            }
        }
        curr = graph.nodes.get(ancestor).and_then(|n| n.parent.as_deref());
    }
    false
}

fn container_has_escaping_edge(container_path: &str, graph: &MachineGraph<'_>) -> bool {
    let prefix = format!("{container_path}.");
    graph.all_edges.iter().any(|e| {
        if e.source == container_path || e.source.starts_with(&prefix) {
            if let Some(target) = &e.resolved_target {
                return target != container_path && !target.starts_with(&prefix);
            }
        }
        false
    })
}

/// Runs deterministic static graph topology & engineering health analysis on a `StateMachineConfig`
/// (supports flat, nested compound, and parallel statecharts).
pub fn analyze_machine_health(machine: &StateMachineConfig) -> HealthReport {
    let mut issues: Vec<HealthIssue> = Vec::new();
    let graph = build_graph(machine);
    let is_root_parallel = machine.machine_type == Some(StateNodeType::Parallel);

    // 1. Empty states check
    if graph.state_paths.is_empty() {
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

    // 2. Root initial state existence check (unless root machine itself is parallel)
    if !is_root_parallel && !machine.states.contains_key(&machine.initial) {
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

    // 3. Compound / Parallel structural checks (valid initial, non-empty children)
    for (path, info) in &graph.nodes {
        match info.eff_type {
            StateNodeType::Compound => {
                if info.node.states.is_empty() {
                    issues.push(HealthIssue {
                        code: HealthIssueCode::EmptyContainerState,
                        severity: HealthSeverity::Error,
                        message: format!(
                            "复合状态 \"{}\" (type: \"compound\") 未定义任何子状态（states 为空）。",
                            path
                        ),
                        suggestion: format!(
                            "在 \"{}.states\" 中添加子状态并指定 initial，或将其 type 改为 \"atomic\"。",
                            path
                        ),
                        state_id: Some(path.clone()),
                        related_states: Vec::new(),
                        event: None,
                    });
                } else {
                    let init_valid = info
                        .node
                        .initial
                        .as_deref()
                        .map(|i| info.node.states.contains_key(i))
                        .unwrap_or(false);
                    if !init_valid {
                        let shown = info.node.initial.as_deref().unwrap_or("<missing>");
                        issues.push(HealthIssue {
                            code: HealthIssueCode::InvalidCompoundInitial,
                            severity: HealthSeverity::Error,
                            message: format!(
                                "复合状态 \"{}\" 缺少有效的 initial 子状态（当前为 \"{}\"）。",
                                path, shown
                            ),
                            suggestion: format!(
                                "在 \"{}\" 上设置 initial 为其 states 中的某个直接子状态名。",
                                path
                            ),
                            state_id: Some(path.clone()),
                            related_states: Vec::new(),
                            event: None,
                        });
                    }
                }
            }
            StateNodeType::Parallel => {
                if info.node.states.is_empty() {
                    issues.push(HealthIssue {
                        code: HealthIssueCode::EmptyContainerState,
                        severity: HealthSeverity::Error,
                        message: format!(
                            "并行状态 \"{}\" (type: \"parallel\") 未定义任何并行区域（states 为空）。",
                            path
                        ),
                        suggestion: format!(
                            "在 \"{}.states\" 中至少添加两个并行区域（如 RegionA / RegionB）。",
                            path
                        ),
                        state_id: Some(path.clone()),
                        related_states: Vec::new(),
                        event: None,
                    });
                }
            }
            _ => {}
        }
    }

    // 4. Broken transition targets (supporting #, .child, Parent.Child, sibling)
    for edge in &graph.all_edges {
        if edge.resolved_target.is_none() {
            issues.push(HealthIssue {
                code: HealthIssueCode::BrokenTransitionTarget,
                severity: HealthSeverity::Error,
                message: format!(
                    "状态 \"{}\" 在事件 \"{}\" 下指向了不存在的目标状态 \"{}\"。",
                    edge.source, edge.event, edge.raw_target
                ),
                suggestion: format!(
                    "检查目标状态路径拼写（支持同级名、Parent.Child、.child 或 #id），或在对应作用域创建 \"{}\"。",
                    edge.raw_target
                ),
                state_id: Some(edge.source.clone()),
                related_states: Vec::new(),
                event: Some(edge.event.clone()),
            });
        }
    }

    // 5. Hierarchical BFS reachability (covers root + every region & nested compound state)
    let reachable = find_reachable(machine, &graph);
    let root_valid = is_root_parallel || machine.states.contains_key(&machine.initial);
    if root_valid {
        for path in &graph.state_paths {
            if !reachable.contains(path) {
                issues.push(HealthIssue {
                    code: HealthIssueCode::UnreachableState,
                    severity: HealthSeverity::Warning,
                    message: format!("状态 \"{}\" 是不可达孤岛状态，无法从初始入口到达。", path),
                    suggestion: format!("添加指向 \"{}\" 的入边事件，或删除该冗余状态。", path),
                    state_id: Some(path.clone()),
                    related_states: Vec::new(),
                    event: None,
                });
            }
        }
    }

    // 6. Parallel & Compound `onDone` join feasibility checks
    for (path, info) in &graph.nodes {
        if info.node.on_done.is_empty() {
            continue;
        }
        match info.eff_type {
            StateNodeType::Parallel => {
                for region_key in info.node.states.keys() {
                    let region_path = format!("{path}.{region_key}");
                    if !region_can_reach_final(&region_path, &graph, &reachable) {
                        issues.push(HealthIssue {
                            code: HealthIssueCode::ParallelRegionMissingFinal,
                            severity: HealthSeverity::Warning,
                            message: format!(
                                "并行状态 \"{}\" 定义了 onDone，但区域 \"{}\" 缺少可达终态（type: \"final\"），onDone 将永远无法触发。",
                                path, region_key
                            ),
                            suggestion: format!(
                                "在并行区域 \"{}\" 中添加至少一个可达的 final 终态，使所有区域都能汇聚触发 onDone。",
                                region_path
                            ),
                            state_id: Some(region_path),
                            related_states: vec![path.clone()],
                            event: Some("onDone".to_string()),
                        });
                    }
                }
            }
            StateNodeType::Compound => {
                if !region_can_reach_final(path, &graph, &reachable) {
                    issues.push(HealthIssue {
                        code: HealthIssueCode::CompoundMissingFinalForOnDone,
                        severity: HealthSeverity::Warning,
                        message: format!(
                            "复合状态 \"{}\" 定义了 onDone，但其子状态中缺少可达的 final 终态，onDone 无法触发。",
                            path
                        ),
                        suggestion: format!(
                            "在 \"{}.states\" 中添加可达的 type: \"final\" 子状态。",
                            path
                        ),
                        state_id: Some(path.clone()),
                        related_states: Vec::new(),
                        event: Some("onDone".to_string()),
                    });
                }
            }
            _ => {}
        }
    }

    // 7. Per-state dead-end, final-state integrity, and async resilience checks
    let mut final_states = 0usize;
    let mut async_states = 0usize;

    for (path, info) in &graph.nodes {
        let node = info.node;
        let outgoing = graph
            .edges_by_state
            .get(path)
            .map(Vec::as_slice)
            .unwrap_or(&[]);
        let valid_outgoing = outgoing
            .iter()
            .filter(|e| e.resolved_target.is_some())
            .count();

        if info.eff_type == StateNodeType::Final {
            final_states += 1;
            if !outgoing.is_empty() {
                issues.push(HealthIssue {
                    code: HealthIssueCode::FinalStateHasTransitions,
                    severity: HealthSeverity::Warning,
                    message: format!(
                        "终态 \"{}\" (type: \"final\") 不应包含向外流转的事件（当前有 {} 条出边）。",
                        path,
                        outgoing.len()
                    ),
                    suggestion: "移除终态上的 on/after 转移，或将其 type 改为 \"atomic\"。"
                        .to_string(),
                    state_id: Some(path.clone()),
                    related_states: Vec::new(),
                    event: None,
                });
            }
            continue;
        }

        // Dead-end check:
        // - Atomic state: dead-end if 0 valid outgoing edges and no ancestor handles events
        // - Container state (compound/parallel): dead-end only if no valid outgoing/escaping edges
        //   AND it isn't a completing region/container with reachable final children
        match info.eff_type {
            StateNodeType::Atomic => {
                if valid_outgoing == 0 && !has_ancestor_exit(path, &graph) {
                    issues.push(HealthIssue {
                        code: HealthIssueCode::DeadEndState,
                        severity: HealthSeverity::Warning,
                        message: format!(
                            "非终态 \"{}\" 是死胡同状态，没有任何有效的向外流转事件。",
                            path
                        ),
                        suggestion: format!(
                            "如果 \"{}\" 表示流程结束，请将其 type 标记为 \"final\"；否则请补充流转事件。",
                            path
                        ),
                        state_id: Some(path.clone()),
                        related_states: Vec::new(),
                        event: None,
                    });
                }
            }
            StateNodeType::Compound | StateNodeType::Parallel => {
                let is_region_in_parallel = info
                    .parent
                    .as_deref()
                    .and_then(|p| graph.nodes.get(p))
                    .map(|p| p.eff_type == StateNodeType::Parallel)
                    .unwrap_or(false);
                let has_internal_final = region_can_reach_final(path, &graph, &reachable);
                if valid_outgoing == 0
                    && !container_has_escaping_edge(path, &graph)
                    && !has_internal_final
                    && !is_region_in_parallel
                    && !info.node.states.is_empty()
                {
                    issues.push(HealthIssue {
                        code: HealthIssueCode::DeadEndState,
                        severity: HealthSeverity::Warning,
                        message: format!(
                            "容器状态 \"{}\" 既无出口转移（on / onDone），内部也无法到达终态。",
                            path
                        ),
                        suggestion: format!(
                            "为 \"{}\" 添加出口事件或 onDone（并在内部补全 final 子状态）。",
                            path
                        ),
                        state_id: Some(path.clone()),
                        related_states: Vec::new(),
                        event: None,
                    });
                }
            }
            StateNodeType::Final => {}
        }

        // Async resilience checks (ERROR + TIMEOUT)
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
                        path
                    ),
                    suggestion: format!(
                        "在 \"{}.on\" 中补充失败/错误事件，引导至重试或失败处理状态。",
                        path
                    ),
                    state_id: Some(path.clone()),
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
                        path
                    ),
                    suggestion: format!(
                        "在 \"{}.on\" 中增加 TIMEOUT 事件，或配置 after 延迟转移，防止外部调用挂起导致永久卡死。",
                        path
                    ),
                    state_id: Some(path.clone()),
                    related_states: Vec::new(),
                    event: None,
                });
            }
        }
    }

    // 8. Tarjan SCC analysis for trap infinite loops & unguarded retry cycles
    let cyclic_sccs = TarjanState::new(&graph).run();
    for scc in &cyclic_sccs {
        let scc_set: BTreeSet<&str> = scc.iter().map(String::as_str).collect();
        let mut internal_edges: Vec<&NormalizedEdge> = Vec::new();
        let mut exit_edges: Vec<&NormalizedEdge> = Vec::new();

        for u in scc {
            if let Some(edges) = graph.edges_by_state.get(u) {
                for edge in edges {
                    let Some(target) = edge.resolved_target.as_deref() else {
                        continue;
                    };
                    if scc_set.contains(target) {
                        internal_edges.push(edge);
                    } else {
                        exit_edges.push(edge);
                    }
                }
            }
        }

        let ancestor_escape = scc.iter().any(|u| has_ancestor_exit(u, &graph));
        let cycle_label = scc.join(" -> ");

        if exit_edges.is_empty() && !ancestor_escape {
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
                    suggestion:
                        "为该环路中的至少一个状态增加出口转移（例如超过最大重试次数后转入 FAILED 终态）。"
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

    // 9. No final state info notice
    if !graph.state_paths.is_empty() && final_states == 0 {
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

    // Index issues by stateId (canonical dot-path) for canvas node highlighting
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
            total_states: graph.state_paths.len(),
            reachable_states: reachable.len(),
            unreachable_states: graph.state_paths.len().saturating_sub(reachable.len()),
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
