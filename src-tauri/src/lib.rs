mod watcher;

use std::collections::BTreeMap;

use logicforge_core::{
    analyze_machine_health, resolve_default_data_dir, ActionList, CreateIdeaInput, HealthReport,
    IdeaDocument, IdeaSnapshot, IdeaSnapshotMeta, IdeaStore, IdeaSummary, IdeaWithHealth,
    LastModifiedBy, StateMachineConfig, StateMeta, StateNodeConfig, StateNodeType, TransitionDef,
    TransitionTarget, UpdateIdeaInput,
};
use serde::Serialize;
use tauri::{
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Manager, State,
};
use tauri_plugin_global_shortcut::{Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState};

pub struct AppState {
    pub store: IdeaStore,
}

#[derive(Debug, Serialize)]
pub struct WorkspaceInfo {
    #[serde(rename = "ideasDir")]
    pub ideas_dir: String,
    #[serde(rename = "mcpBinaryHint")]
    pub mcp_binary_hint: String,
}

/// Seeds one clean starter state machine when `~/.logicforge/ideas` is empty on first launch.
fn ensure_starter_idea(store: &IdeaStore) {
    if let Ok(existing) = store.list_ideas() {
        if !existing.is_empty() {
            return;
        }
    }
    let machine = StateMachineConfig {
        id: "payment_retry".to_string(),
        machine_type: None,
        initial: "IDLE".to_string(),
        description: Some("订单支付与退避重试状态机".to_string()),
        context: None,
        states: BTreeMap::from([
            (
                "IDLE".to_string(),
                StateNodeConfig {
                    node_type: StateNodeType::Atomic,
                    description: Some("等待发起支付".to_string()),
                    meta: Some(StateMeta::default()),
                    on: BTreeMap::from([
                        (
                            "START_PAY".to_string(),
                            TransitionDef(vec![TransitionTarget {
                                target: Some("PAYING".to_string()),
                                guard: Some("hasBalance".to_string()),
                                actions: ActionList(vec!["logStart".to_string()]),
                                description: None,
                            }]),
                        ),
                        (
                            "CANCEL".to_string(),
                            TransitionDef(vec![TransitionTarget {
                                target: Some("CANCELLED".to_string()),
                                ..Default::default()
                            }]),
                        ),
                    ]),
                    ..Default::default()
                },
            ),
            (
                "PAYING".to_string(),
                StateNodeConfig {
                    node_type: StateNodeType::Atomic,
                    description: Some("调用第三方支付网关扣款（异步）".to_string()),
                    meta: Some(StateMeta {
                        is_async: true,
                        timeout_ms: Some(5000),
                        ..Default::default()
                    }),
                    on: BTreeMap::from([
                        (
                            "PAY_SUCCESS".to_string(),
                            TransitionDef(vec![TransitionTarget {
                                target: Some("PAID".to_string()),
                                actions: ActionList(vec!["recordReceipt".to_string()]),
                                ..Default::default()
                            }]),
                        ),
                        (
                            "PAY_ERROR".to_string(),
                            TransitionDef(vec![
                                TransitionTarget {
                                    target: Some("RETRY_BACKOFF".to_string()),
                                    guard: Some("canRetry".to_string()),
                                    actions: ActionList(vec!["incrementRetryCount".to_string()]),
                                    description: None,
                                },
                                TransitionTarget {
                                    target: Some("FAILED".to_string()),
                                    actions: ActionList(vec!["notifyFailure".to_string()]),
                                    ..Default::default()
                                },
                            ]),
                        ),
                        (
                            "PAY_TIMEOUT".to_string(),
                            TransitionDef(vec![
                                TransitionTarget {
                                    target: Some("RETRY_BACKOFF".to_string()),
                                    guard: Some("canRetry".to_string()),
                                    actions: ActionList(vec!["incrementRetryCount".to_string()]),
                                    description: None,
                                },
                                TransitionTarget {
                                    target: Some("FAILED".to_string()),
                                    actions: ActionList(vec!["notifyTimeout".to_string()]),
                                    ..Default::default()
                                },
                            ]),
                        ),
                    ]),
                    ..Default::default()
                },
            ),
            (
                "RETRY_BACKOFF".to_string(),
                StateNodeConfig {
                    node_type: StateNodeType::Atomic,
                    description: Some("退避等待后再次发起扣款".to_string()),
                    meta: Some(StateMeta::default()),
                    on: BTreeMap::from([
                        (
                            "RETRY_NOW".to_string(),
                            TransitionDef(vec![TransitionTarget {
                                target: Some("PAYING".to_string()),
                                guard: Some("canRetry".to_string()),
                                ..Default::default()
                            }]),
                        ),
                        (
                            "CANCEL".to_string(),
                            TransitionDef(vec![TransitionTarget {
                                target: Some("CANCELLED".to_string()),
                                ..Default::default()
                            }]),
                        ),
                    ]),
                    ..Default::default()
                },
            ),
            (
                "PAID".to_string(),
                StateNodeConfig {
                    node_type: StateNodeType::Final,
                    description: Some("支付成功终态".to_string()),
                    ..Default::default()
                },
            ),
            (
                "FAILED".to_string(),
                StateNodeConfig {
                    node_type: StateNodeType::Final,
                    description: Some("重试耗尽或风控拒绝，支付失败终态".to_string()),
                    ..Default::default()
                },
            ),
            (
                "CANCELLED".to_string(),
                StateNodeConfig {
                    node_type: StateNodeType::Final,
                    description: Some("用户取消支付终态".to_string()),
                    ..Default::default()
                },
            ),
        ]),
    };

    let _ = store.create_idea(CreateIdeaInput {
        id: Some("idea-001".to_string()),
        title: "订单支付重试闭环".to_string(),
        raw_idea: "用户发起订单支付后进入异步扣款阶段。若余额不足则直接拒绝；若支付网关返回瞬时错误或超时，则在重试次数未达上限时进入退避等待后自动重试，超过上限或风控拦截则进入支付失败终态。".to_string(),
        last_modified_by: LastModifiedBy::User,
        machine,
    });
}

// ---------------------------------------------------------------------------
// Tauri Commands (100% Open-Source, Full-Featured Local-First API)
// ---------------------------------------------------------------------------

#[tauri::command]
fn get_workspace_info(state: State<'_, AppState>) -> WorkspaceInfo {
    let ideas_dir = state.store.ideas_dir().display().to_string();
    WorkspaceInfo {
        ideas_dir,
        mcp_binary_hint: "logicforge".to_string(),
    }
}

#[tauri::command]
fn list_ideas(state: State<'_, AppState>) -> Result<Vec<IdeaSummary>, String> {
    state.store.list_ideas().map_err(|e| e.to_string())
}

#[tauri::command]
fn get_idea(id: String, state: State<'_, AppState>) -> Result<IdeaWithHealth, String> {
    state
        .store
        .get_idea_with_health(&id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn create_idea(
    input: CreateIdeaInput,
    state: State<'_, AppState>,
) -> Result<IdeaWithHealth, String> {
    let doc = state.store.create_idea(input).map_err(|e| e.to_string())?;
    let health = analyze_machine_health(&doc.machine);
    Ok(IdeaWithHealth { idea: doc, health })
}

#[tauri::command]
fn update_idea(
    id: String,
    input: UpdateIdeaInput,
    state: State<'_, AppState>,
) -> Result<IdeaWithHealth, String> {
    let doc = state
        .store
        .update_idea(&id, input)
        .map_err(|e| e.to_string())?;
    let health = analyze_machine_health(&doc.machine);
    Ok(IdeaWithHealth { idea: doc, health })
}

#[tauri::command]
fn delete_idea(id: String, state: State<'_, AppState>) -> Result<(), String> {
    state.store.delete_idea(&id).map_err(|e| e.to_string())
}

#[tauri::command]
fn analyze_machine(machine: StateMachineConfig) -> HealthReport {
    analyze_machine_health(&machine)
}

#[tauri::command]
fn list_snapshots(id: String, state: State<'_, AppState>) -> Result<Vec<IdeaSnapshotMeta>, String> {
    state.store.list_snapshots(&id).map_err(|e| e.to_string())
}

#[tauri::command]
fn get_snapshot(
    idea_id: String,
    snapshot_id: String,
    state: State<'_, AppState>,
) -> Result<IdeaSnapshot, String> {
    state
        .store
        .get_snapshot(&idea_id, &snapshot_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn create_snapshot(
    id: String,
    reason: String,
    state: State<'_, AppState>,
) -> Result<IdeaSnapshotMeta, String> {
    state
        .store
        .create_snapshot(&id, &reason)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn restore_snapshot(
    idea_id: String,
    snapshot_id: String,
    state: State<'_, AppState>,
) -> Result<IdeaWithHealth, String> {
    let doc: IdeaDocument = state
        .store
        .restore_snapshot(&idea_id, &snapshot_id, LastModifiedBy::User)
        .map_err(|e| e.to_string())?;
    let health = analyze_machine_health(&doc.machine);
    Ok(IdeaWithHealth { idea: doc, health })
}

fn toggle_main_window(app: &tauri::AppHandle) {
    if let Some(win) = app.get_webview_window("main") {
        let visible = win.is_visible().unwrap_or(false);
        if visible {
            let _ = win.hide();
        } else {
            let _ = win.show();
            let _ = win.set_focus();
        }
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let data_dir = resolve_default_data_dir();
    let store = IdeaStore::new(&data_dir).expect("failed to initialize LogicForge data store");
    ensure_starter_idea(&store);
    let watcher_store = store.clone();

    tauri::Builder::default()
        .manage(AppState { store })
        .plugin(
            tauri_plugin_global_shortcut::Builder::new()
                .with_handler(|app, _shortcut, event| {
                    if event.state == ShortcutState::Pressed {
                        toggle_main_window(app);
                    }
                })
                .build(),
        )
        .setup(move |app| {
            // 1. Start `notify` directory watcher -> millisecond Tauri `idea-file-changed` event
            watcher::start_ideas_watcher(app.handle().clone(), watcher_store);

            // 2. Register global shortcut (Cmd/Ctrl + Shift + Space) to summon LogicForge
            let summon = Shortcut::new(Some(Modifiers::SUPER | Modifiers::SHIFT), Code::Space);
            if let Err(err) = app.global_shortcut().register(summon) {
                eprintln!("[shortcut] global shortcut unavailable ({err}); continuing without it");
            }

            // 3. Configure System Tray (Show/Hide + Quit)
            let show_item =
                MenuItem::with_id(app, "toggle", "显示 / 隐藏 LogicForge", true, None::<&str>)?;
            let quit_item = MenuItem::with_id(app, "quit", "退出 LogicForge", true, None::<&str>)?;
            let menu = Menu::with_items(app, &[&show_item, &quit_item])?;

            let mut tray_builder = TrayIconBuilder::new()
                .menu(&menu)
                .tooltip("LogicForge")
                .on_menu_event(|app, event| match event.id.as_ref() {
                    "toggle" => toggle_main_window(app),
                    "quit" => app.exit(0),
                    _ => {}
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click {
                        button: MouseButton::Left,
                        button_state: MouseButtonState::Up,
                        ..
                    } = event
                    {
                        toggle_main_window(tray.app_handle());
                    }
                });

            if let Some(icon) = app.default_window_icon() {
                tray_builder = tray_builder.icon(icon.clone());
            }
            let _ = tray_builder.build(app);

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_workspace_info,
            list_ideas,
            get_idea,
            create_idea,
            update_idea,
            delete_idea,
            analyze_machine,
            list_snapshots,
            get_snapshot,
            create_snapshot,
            restore_snapshot,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LogicForge");
}
