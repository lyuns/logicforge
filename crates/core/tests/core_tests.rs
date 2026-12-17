use std::collections::BTreeMap;
use std::sync::Arc;
use std::thread;

use logicforge_core::{
    analyze_machine_health, ActionList, CoreError, CreateIdeaInput, HealthIssueCode, HealthStatus,
    IdeaDocument, IdeaStore, LastModifiedBy, StateMachineConfig, StateMeta, StateNodeConfig,
    StateNodeType, TransitionDef, TransitionTarget, UpdateIdeaInput,
};
use tempfile::TempDir;

fn transition(target: &str) -> TransitionDef {
    TransitionDef(vec![TransitionTarget {
        target: Some(target.to_string()),
        ..Default::default()
    }])
}

fn guarded_transition(target: &str, guard: &str) -> TransitionDef {
    TransitionDef(vec![TransitionTarget {
        target: Some(target.to_string()),
        guard: Some(guard.to_string()),
        ..Default::default()
    }])
}

#[test]
fn parses_and_validates_payment_retry_document_fixture() {
    let raw = r#"{
      "id": "idea-001",
      "title": "订单支付重试闭环",
      "rawIdea": "用户发起订单支付后进入异步扣款阶段，含退避重试与终态收敛。",
      "updatedAt": "2026-12-15T10:00:00.000Z",
      "lastModifiedBy": "user",
      "machine": {
        "id": "payment_retry",
        "initial": "IDLE",
        "states": {
          "IDLE": {
            "type": "atomic",
            "meta": { "isAsync": false },
            "on": {
              "START_PAY": { "target": "PAYING", "guard": "hasBalance", "actions": "logStart" },
              "CANCEL": "CANCELLED"
            }
          },
          "PAYING": {
            "type": "atomic",
            "meta": { "isAsync": true, "timeoutMs": 5000 },
            "on": {
              "PAY_SUCCESS": "PAID",
              "PAY_ERROR": [
                { "target": "RETRY_BACKOFF", "guard": "canRetry" },
                { "target": "FAILED" }
              ],
              "PAY_TIMEOUT": [
                { "target": "RETRY_BACKOFF", "guard": "canRetry" },
                { "target": "FAILED" }
              ]
            }
          },
          "RETRY_BACKOFF": {
            "type": "atomic",
            "on": {
              "RETRY_NOW": { "target": "PAYING", "guard": "canRetry" },
              "CANCEL": "CANCELLED"
            }
          },
          "PAID": { "type": "final" },
          "FAILED": { "type": "final" },
          "CANCELLED": { "type": "final" }
        }
      }
    }"#;

    let doc: IdeaDocument = serde_json::from_str(raw).expect("parse idea fixture");
    doc.validate().expect("validate idea fixture");

    let health = analyze_machine_health(&doc.machine);
    assert_eq!(health.status, HealthStatus::Healthy);
    assert_eq!(health.score, 100);
    assert!(health.issues.is_empty());
    assert_eq!(health.metrics.total_states, 6);
    assert_eq!(health.metrics.final_states, 3);
    assert_eq!(health.metrics.async_states, 1);
    assert_eq!(health.metrics.cycle_count, 1);
}

#[test]
fn schema_supports_xstate_shorthand_object_and_array_transitions() {
    let raw = r#"{
      "id": "demo_sm",
      "initial": "IDLE",
      "states": {
        "IDLE": {
          "type": "atomic",
          "on": {
            "QUICK": "DONE",
            "DETAILED": { "target": "RUNNING", "guard": "isReady", "actions": ["a1", "a2"] },
            "BRANCHED": [
              { "target": "RUNNING", "guard": "canStart", "actions": "logStart" },
              "DONE"
            ]
          }
        },
        "RUNNING": {
          "type": "atomic",
          "meta": { "isAsync": true, "timeoutMs": 3000, "customTag": "v1" },
          "on": {
            "SUCCESS": "DONE",
            "ERROR": "DONE"
          },
          "after": {
            "3000": "DONE"
          }
        },
        "DONE": { "type": "final" }
      }
    }"#;

    let machine: StateMachineConfig = serde_json::from_str(raw).expect("parse xstate json");
    assert_eq!(
        machine.states["IDLE"].on["DETAILED"].targets()[0].actions,
        ActionList(vec!["a1".to_string(), "a2".to_string()])
    );
    assert_eq!(machine.states["IDLE"].on["BRANCHED"].targets().len(), 2);

    let report = analyze_machine_health(&machine);
    assert_eq!(report.status, HealthStatus::Healthy);
    assert_eq!(report.score, 100);
}

#[test]
fn analyzer_detects_islands_dead_ends_broken_targets_and_async_gaps() {
    let mut states = BTreeMap::new();
    states.insert(
        "START".to_string(),
        StateNodeConfig {
            node_type: StateNodeType::Atomic,
            on: BTreeMap::from([
                ("FETCH".to_string(), transition("LOADING")),
                ("BROKEN".to_string(), transition("MISSING_STATE")),
            ]),
            ..Default::default()
        },
    );
    states.insert(
        "LOADING".to_string(),
        StateNodeConfig {
            node_type: StateNodeType::Atomic,
            meta: Some(StateMeta {
                is_async: true,
                ..Default::default()
            }),
            on: BTreeMap::from([("DONE".to_string(), transition("STUCK"))]),
            ..Default::default()
        },
    );
    states.insert(
        "STUCK".to_string(),
        StateNodeConfig {
            node_type: StateNodeType::Atomic,
            ..Default::default()
        },
    );
    states.insert(
        "ORPHAN".to_string(),
        StateNodeConfig {
            node_type: StateNodeType::Atomic,
            on: BTreeMap::from([("BACK".to_string(), transition("START"))]),
            ..Default::default()
        },
    );

    let machine = StateMachineConfig {
        id: "buggy_flow".to_string(),
        machine_type: None,
        initial: "START".to_string(),
        description: None,
        context: None,
        states,
    };

    let report = analyze_machine_health(&machine);
    let has = |code: HealthIssueCode| report.issues.iter().any(|i| i.code == code);

    assert!(has(HealthIssueCode::BrokenTransitionTarget));
    assert!(has(HealthIssueCode::UnreachableState));
    assert!(has(HealthIssueCode::DeadEndState));
    assert!(has(HealthIssueCode::AsyncMissingErrorHandler));
    assert!(has(HealthIssueCode::AsyncMissingTimeout));
    assert!(has(HealthIssueCode::NoFinalState));
    assert_eq!(report.status, HealthStatus::Critical);
    assert_eq!(report.node_issues["LOADING"].len(), 2);
    assert_eq!(
        report.node_issues["ORPHAN"][0].code,
        HealthIssueCode::UnreachableState
    );
    assert_eq!(
        report.node_issues["STUCK"][0].code,
        HealthIssueCode::DeadEndState
    );
}

#[test]
fn analyzer_detects_trap_infinite_loops_and_unguarded_cycles_via_tarjan_scc() {
    let trap_machine = StateMachineConfig {
        id: "trap_loop".to_string(),
        machine_type: None,
        initial: "A".to_string(),
        description: None,
        context: None,
        states: BTreeMap::from([
            (
                "A".to_string(),
                StateNodeConfig {
                    on: BTreeMap::from([("NEXT".to_string(), transition("B"))]),
                    ..Default::default()
                },
            ),
            (
                "B".to_string(),
                StateNodeConfig {
                    on: BTreeMap::from([("BACK".to_string(), transition("A"))]),
                    ..Default::default()
                },
            ),
        ]),
    };

    let trap_report = analyze_machine_health(&trap_machine);
    assert!(trap_report
        .issues
        .iter()
        .any(|i| i.code == HealthIssueCode::PotentialInfiniteLoop));
    assert_eq!(trap_report.status, HealthStatus::Critical);

    let unguarded_retry = StateMachineConfig {
        id: "unguarded_retry".to_string(),
        machine_type: None,
        initial: "A".to_string(),
        description: None,
        context: None,
        states: BTreeMap::from([
            (
                "A".to_string(),
                StateNodeConfig {
                    on: BTreeMap::from([
                        ("NEXT".to_string(), transition("B")),
                        ("FINISH".to_string(), transition("DONE")),
                    ]),
                    ..Default::default()
                },
            ),
            (
                "B".to_string(),
                StateNodeConfig {
                    on: BTreeMap::from([("RETRY".to_string(), transition("A"))]),
                    ..Default::default()
                },
            ),
            (
                "DONE".to_string(),
                StateNodeConfig {
                    node_type: StateNodeType::Final,
                    ..Default::default()
                },
            ),
        ]),
    };

    let retry_report = analyze_machine_health(&unguarded_retry);
    assert!(retry_report
        .issues
        .iter()
        .any(|i| i.code == HealthIssueCode::UnguardedCycle));
    assert_eq!(retry_report.status, HealthStatus::Warning);

    let mut guarded = unguarded_retry;
    guarded
        .states
        .get_mut("B")
        .unwrap()
        .on
        .insert("RETRY".to_string(), guarded_transition("A", "canRetry"));
    let guarded_report = analyze_machine_health(&guarded);
    assert_eq!(guarded_report.status, HealthStatus::Healthy);
    assert_eq!(guarded_report.score, 100);
}

#[test]
fn storage_crud_snapshots_restore_and_path_traversal_guard() {
    let dir = TempDir::new().expect("create temp dir");
    let store = IdeaStore::new(dir.path()).expect("init store");

    let initial_machine = StateMachineConfig {
        id: "order_flow".to_string(),
        machine_type: None,
        initial: "CREATED".to_string(),
        description: None,
        context: None,
        states: BTreeMap::from([
            (
                "CREATED".to_string(),
                StateNodeConfig {
                    on: BTreeMap::from([("PAY".to_string(), transition("DONE"))]),
                    ..Default::default()
                },
            ),
            (
                "DONE".to_string(),
                StateNodeConfig {
                    node_type: StateNodeType::Final,
                    ..Default::default()
                },
            ),
        ]),
    };

    let created = store
        .create_idea(CreateIdeaInput {
            id: None,
            title: "订单主流程".to_string(),
            raw_idea: "初始版本需求描述".to_string(),
            last_modified_by: LastModifiedBy::User,
            machine: initial_machine.clone(),
        })
        .expect("create idea");
    assert_eq!(created.id, "idea-001");

    let mut v2_machine = initial_machine.clone();
    v2_machine.states.get_mut("CREATED").unwrap().meta = Some(StateMeta {
        is_async: true,
        ..Default::default()
    });
    let updated = store
        .update_idea_machine("idea-001", v2_machine, LastModifiedBy::ClaudeMcp)
        .expect("update machine");
    assert_eq!(updated.last_modified_by, LastModifiedBy::ClaudeMcp);

    let snapshots = store.list_snapshots("idea-001").expect("list snapshots");
    assert_eq!(snapshots.len(), 1);
    assert_eq!(snapshots[0].reason, "auto-before-claude-mcp-update");
    assert_eq!(snapshots[0].health_score, 100);

    let restored = store
        .restore_snapshot("idea-001", &snapshots[0].snapshot_id, LastModifiedBy::User)
        .expect("restore snapshot");
    assert_eq!(restored.machine, initial_machine);
    assert_eq!(store.list_snapshots("idea-001").expect("list").len(), 2);

    let pruned = store.prune_snapshots("idea-001", 1).expect("prune");
    assert_eq!(pruned, 1);
    assert_eq!(store.list_snapshots("idea-001").expect("list").len(), 1);

    assert!(matches!(
        store.get_idea("../etc/passwd"),
        Err(CoreError::InvalidId { .. })
    ));
    assert!(matches!(
        store.get_idea("foo/bar"),
        Err(CoreError::InvalidId { .. })
    ));

    store.delete_idea("idea-001").expect("delete idea");
    assert!(matches!(
        store.get_idea("idea-001"),
        Err(CoreError::NotFound(_))
    ));
}

#[test]
fn storage_is_thread_safe_under_concurrent_updates() {
    let dir = TempDir::new().expect("create temp dir");
    let store = Arc::new(IdeaStore::new(dir.path()).expect("init store"));

    let machine = StateMachineConfig {
        id: "concurrent_sm".to_string(),
        machine_type: None,
        initial: "S0".to_string(),
        description: None,
        context: None,
        states: BTreeMap::from([(
            "S0".to_string(),
            StateNodeConfig {
                node_type: StateNodeType::Final,
                ..Default::default()
            },
        )]),
    };

    store
        .create_idea(CreateIdeaInput {
            id: Some("idea-concurrent".to_string()),
            title: "Concurrency Test".to_string(),
            raw_idea: "v0".to_string(),
            last_modified_by: LastModifiedBy::User,
            machine,
        })
        .expect("create base idea");

    let mut handles = Vec::new();
    for i in 0..8 {
        let s = Arc::clone(&store);
        handles.push(thread::spawn(move || {
            s.update_idea(
                "idea-concurrent",
                UpdateIdeaInput {
                    raw_idea: Some(format!("revision-{i}")),
                    last_modified_by: LastModifiedBy::ClaudeMcp,
                    ..Default::default()
                },
            )
            .expect("concurrent update succeeds");
        }));
    }

    for h in handles {
        h.join().expect("thread join");
    }

    let final_doc = store.get_idea("idea-concurrent").expect("read final doc");
    assert!(final_doc.raw_idea.starts_with("revision-"));
    assert_eq!(
        store.list_snapshots("idea-concurrent").expect("snaps").len(),
        8
    );
}

#[test]
fn node_ai_questions_queue_and_mcp_answer_roundtrip() {
    use logicforge_core::{NodeAiQuestion, NodeQuestionStatus};

    let tmp = TempDir::new().expect("temp dir");
    let store = IdeaStore::new(tmp.path()).expect("init store");

    let mut machine = StateMachineConfig {
        id: "payment_qa".to_string(),
        machine_type: None,
        initial: "PAYING".to_string(),
        description: None,
        context: None,
        states: BTreeMap::from([
            (
                "PAYING".to_string(),
                StateNodeConfig {
                    description: Some("Initial payment processing".to_string()),
                    meta: Some(StateMeta {
                        is_async: true,
                        ..Default::default()
                    }),
                    on: BTreeMap::from([
                        ("SUCCESS".to_string(), transition("PAID")),
                        ("ERROR".to_string(), transition("PAID")),
                        ("TIMEOUT".to_string(), transition("PAID")),
                    ]),
                    ..Default::default()
                },
            ),
            (
                "PAID".to_string(),
                StateNodeConfig {
                    node_type: StateNodeType::Final,
                    ..Default::default()
                },
            ),
        ]),
    };
    if let Some(paying) = machine.states.get_mut("PAYING") {
        let meta = paying.meta.get_or_insert_with(StateMeta::default);
        meta.ai_questions.push(NodeAiQuestion {
            id: "q-001".to_string(),
            question: "Should timeout trigger idempotent reconciliation first?".to_string(),
            answer: None,
            status: NodeQuestionStatus::Pending,
            created_at: "2026-12-16T08:00:00Z".to_string(),
            answered_at: None,
            answered_by: None,
        });
    }

    store
        .create_idea(CreateIdeaInput {
            id: Some("idea-qa".to_string()),
            title: "Payment Q&A".to_string(),
            raw_idea: "Test MCP Q&A".to_string(),
            last_modified_by: LastModifiedBy::User,
            machine,
        })
        .expect("create idea");

    let pending = store
        .list_pending_questions(Some("idea-qa"))
        .expect("list pending");
    assert_eq!(pending.len(), 1);
    assert_eq!(pending[0].state_id, "PAYING");
    assert_eq!(pending[0].question.id, "q-001");

    let updated = store
        .answer_node_question(
            "idea-qa",
            "PAYING",
            Some("q-001"),
            "Yes, query payment gateway by idempotencyKey before retrying.".to_string(),
            Some("等待支付通道返回（超时需幂等查单）".to_string()),
            Some("必须先幂等查单再决定是否重试".to_string()),
        )
        .expect("answer question");

    assert_eq!(updated.last_modified_by, LastModifiedBy::ClaudeMcp);
    let paying = &updated.machine.states["PAYING"];
    assert_eq!(
        paying.description.as_deref(),
        Some("等待支付通道返回（超时需幂等查单）")
    );
    let meta = paying.meta.as_ref().expect("meta exists");
    assert_eq!(
        meta.ai_prompt.as_deref(),
        Some("必须先幂等查单再决定是否重试")
    );
    assert_eq!(meta.ai_questions[0].status, NodeQuestionStatus::Answered);
    assert!(meta.ai_questions[0]
        .answer
        .as_deref()
        .unwrap_or("")
        .contains("idempotencyKey"));

    let remaining = store
        .list_pending_questions(Some("idea-qa"))
        .expect("list pending after answer");
    assert!(remaining.is_empty());
}

#[test]
fn statechart_parallel_pipeline_roundtrip_and_healthy() {
    let raw = r#"{
      "id": "idea-ci-parallel",
      "title": "CI/CD Parallel Build & Verification Pipeline",
      "rawIdea": "Build and Checks regions run concurrently; Published when all regions reach final.",
      "updatedAt": "2026-12-16T02:30:00Z",
      "lastModifiedBy": "claude-mcp",
      "machine": {
        "id": "ci_release_pipeline",
        "initial": "Releasing",
        "states": {
          "Releasing": {
            "type": "parallel",
            "meta": { "capacity": "max 4 workers" },
            "states": {
              "Checks": {
                "initial": "Linting",
                "states": {
                  "Linting": { "on": { "AUTO_FIX": "Retrying", "PASS": "Checked" } },
                  "Retrying": { "on": { "PASS": "Checked" } },
                  "Checked": { "type": "final" }
                }
              },
              "Build": {
                "initial": "Queued",
                "meta": { "capacity": 4 },
                "states": {
                  "Queued":    { "on": { "RUNNER_READY": "Compiling" } },
                  "Compiling": { "on": { "BUILD_OK": "Packaging", "ERROR": "Failed" } },
                  "Packaging": { "on": { "ARTIFACT_READY": "Done" } },
                  "Done":      { "type": "final" },
                  "Failed":    { "type": "final" }
                }
              }
            },
            "onDone": "Published"
          },
          "Published": {
            "type": "final"
          }
        }
      }
    }"#;

    let doc: IdeaDocument = serde_json::from_str(raw).expect("parse nested parallel statechart");
    doc.validate().expect("validate nested parallel statechart");

    // Round-trip through IdeaStore (same path as MCP create_idea / get_idea / update_idea_machine)
    let tmp = TempDir::new().expect("temp dir");
    let store = IdeaStore::new(tmp.path()).expect("init store");
    store
        .create_idea(CreateIdeaInput {
            id: Some(doc.id.clone()),
            title: doc.title.clone(),
            raw_idea: doc.raw_idea.clone(),
            last_modified_by: LastModifiedBy::ClaudeMcp,
            machine: doc.machine.clone(),
        })
        .expect("store parallel idea");

    let loaded = store
        .get_idea_with_health("idea-ci-parallel")
        .expect("reload parallel idea");
    assert_eq!(loaded.idea.machine, doc.machine);
    assert_eq!(
        loaded.health.status,
        HealthStatus::Healthy,
        "expected healthy statechart, got issues: {:?}",
        loaded.health.issues
    );
    assert_eq!(loaded.health.score, 100);
    assert!(loaded.health.issues.is_empty());
    assert_eq!(loaded.health.metrics.total_states, 12);
    assert_eq!(loaded.health.metrics.reachable_states, 12);
    assert_eq!(loaded.health.metrics.final_states, 4);
}

#[test]
fn analyzer_checks_compound_initial_parallel_ondone_region_final_and_target_syntax() {
    let raw = r##"{
      "id": "nested_checks",
      "initial": "Parent",
      "states": {
        "Parent": {
          "type": "parallel",
          "states": {
            "RegionA": {
              "type": "compound",
              "initial": "MissingInit",
              "states": {
                "Step1": { "on": { "JUMP": "#target_final" } },
                "Orphan": { "on": { "BACK": ".sub" } }
              }
            },
            "RegionB": {
              "initial": "Working",
              "states": {
                "Working": { "on": { "NEXT": "Parent.RegionA.Step1" } }
              }
            }
          },
          "onDone": "Done"
        },
        "Done": {
          "id": "target_final",
          "type": "final"
        }
      }
    }"##;

    let machine: StateMachineConfig = serde_json::from_str(raw).expect("parse nested checks");
    let report = analyze_machine_health(&machine);
    let has = |code: HealthIssueCode| report.issues.iter().any(|i| i.code == code);

    assert!(has(HealthIssueCode::InvalidCompoundInitial));
    assert!(has(HealthIssueCode::ParallelRegionMissingFinal));
    assert!(has(HealthIssueCode::UnreachableState));
    // `#target_final` and `Parent.RegionA.Step1` resolve cleanly; only `.sub` is broken
    let broken: Vec<_> = report
        .issues
        .iter()
        .filter(|i| i.code == HealthIssueCode::BrokenTransitionTarget)
        .collect();
    assert_eq!(broken.len(), 1);
    assert_eq!(broken[0].state_id.as_deref(), Some("Parent.RegionA.Orphan"));
}
