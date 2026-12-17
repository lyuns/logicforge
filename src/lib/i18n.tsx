import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type Locale = 'zh-CN' | 'yue' | 'en';

export const LOCALE_STORAGE_KEY = 'logicforge:locale';

export const LOCALE_OPTIONS: Array<{ id: Locale; shortLabel: string; nativeLabel: string }> = [
  { id: 'zh-CN', shortLabel: '简', nativeLabel: '简体中文' },
  { id: 'yue', shortLabel: '粵', nativeLabel: '廣東話 (粵語)' },
  { id: 'en', shortLabel: 'EN', nativeLabel: 'English' },
];

function detectInitialLocale(): Locale {
  try {
    const saved = localStorage.getItem(LOCALE_STORAGE_KEY);
    if (saved === 'zh-CN' || saved === 'yue' || saved === 'en') {
      return saved;
    }
  } catch {
    // Ignore storage read errors
  }

  let detected: Locale = 'en';
  if (typeof navigator !== 'undefined') {
    const langs = [navigator.language, ...(navigator.languages ?? [])]
      .filter(Boolean)
      .map((l) => l.toLowerCase());

    for (const l of langs) {
      if (l.startsWith('yue') || l.includes('zh-hk') || l.includes('zh-mo') || l.includes('zh-hant-hk')) {
        detected = 'yue';
        break;
      }
      if (l.startsWith('zh')) {
        detected = 'zh-CN';
        break;
      }
      if (l.startsWith('en')) {
        detected = 'en';
        break;
      }
    }
  }

  // Persist the initial detected locale immediately so the first choice is always remembered
  try {
    localStorage.setItem(LOCALE_STORAGE_KEY, detected);
  } catch {
    // Ignore storage write errors
  }
  return detected;
}

export interface Translations {
  // Header & Modes
  desktopSubtitle: string;
  webSubtitle: string;
  navStudio: string;
  navOverview: string;
  modeDesign: string;
  modeSimulate: string;
  modeSimulateTooltip: string;
  toggleLeftPanelCollapse: string;
  toggleLeftPanelExpand: string;
  toggleRightPanelCollapse: string;
  toggleRightPanelExpand: string;
  undoTooltip: string;
  redoTooltip: string;
  navBackTooltip: string;
  navForwardTooltip: string;
  undoBtnAction: string;
  toastUndone: string;
  toastRedone: string;
  toastIdeaRestored: (id: string) => string;
  save: string;
  saveTooltip: string;
  syncToAi: string;
  syncToAiTooltip: string;
  mcpLiveLabel: string;
  mcpConfigLabel: string;
  mcpTooltip: string;
  downloadDesktopCta: string;
  themeToLight: string;
  themeToDark: string;
  aboutTooltip: string;
  supportLabel: string;
  supportTooltip: string;
  languageTooltip: string;

  // Toasts
  toastSaved: (id: string) => string;
  toastSaveFailed: (err: string) => string;
  toastCreated: (id: string) => string;
  toastTemplateImported: (title: string) => string;
  toastDeleted: (id: string) => string;
  toastDemosReset: string;
  toastMcpUpdated: (id: string) => string;
  toastCopiedDiffDesktop: string;
  toastCopiedDiffWeb: string;
  toastSnapshotCreated: string;
  toastSnapshotRestored: string;

  // Sidebar
  sidebarTitle: string;
  sidebarResetDemosTitle: string;
  sidebarNew: string;
  sidebarBlankPlaceholder: string;
  sidebarCreate: string;
  sidebarDefaultNewTitle: string;
  sidebarImportTemplate: string;
  sidebarSearchPlaceholder: string;
  sidebarEmpty: string;
  sidebarStatesUnit: string;
  sidebarDeleteTitle: string;
  sidebarRawNotesTitle: string;
  sidebarTitlePlaceholder: string;
  sidebarRawNotesPlaceholder: string;
  emptyWorkspacePrompt: string;
  emptyWorkspaceBtn: string;
  defaultFirstMachineTitle: string;

  // Canvas Toolbar & Nodes
  addState: string;
  elkRelayout: string;
  elkRelayoutTooltip: string;
  dirVertical: string;
  dirHorizontal: string;
  dirTooltip: string;
  densityFull: string;
  densityCompact: string;
  densityFocus: string;
  densityTooltip: string;
  exportSvgTooltip: string;
  minimapHide: string;
  minimapShow: string;
  healthPill: (score: number) => string;
  healthErrors: (n: number) => string;
  healthWarnings: (n: number) => string;
  nodeFinalFallback: string;
  nodeAtomicFallback: string;
  nodeSimActiveBadge: string;
  nodeStartBadge: string;

  // Add State / Connect / Inspectors
  addStateHeading: string;
  addStatePlaceholder: string;
  addStateAsyncLabel: string;
  addStateSubmit: string;
  connectHeading: string;
  connectEventPlaceholder: string;
  connectGuardPlaceholder: string;
  connectActionsPlaceholder: string;
  cancel: string;
  confirmConnect: string;
  nodeInspectorHeading: string;
  nodeRenameBtn: string;
  nodeDeleteTitle: string;
  nodeTypeLabel: string;
  nodeTypeAtomic: string;
  nodeTypeFinal: string;
  nodeAsyncLabel: string;
  nodeInitialLabel: string;
  nodeCapacityLabel: string;
  nodeCapacityPlaceholder: string;
  nodeDescLabel: string;
  nodeAiPromptLabel: string;
  nodeAiPromptPlaceholder: string;
  nodeInlinePromptPlaceholder: string;
  diffMdSectionAiPrompts: string;
  nodeAddTransitionHeading: string;
  nodeInlineEventPlaceholder: string;
  nodeInlineGuardPlaceholder: string;
  nodeInlineAddBtn: string;
  edgeInspectorHeading: string;
  edgeTargetLabel: string;
  edgeGuardPlaceholder: string;
  edgeActionsPlaceholder: string;
  edgeDeleteBranchTitle: string;

  // Health Drawer
  metricStates: string;
  metricReachable: string;
  metricAsync: string;
  metricFinal: string;
  metricCycles: string;
  collapse: string;
  healthAllGood: string;

  // Simulation HUD
  simHudCurrent: string;
  simAutoPlay: string;
  simPausePlay: string;
  simStepBack: string;
  simStepBackTooltip: string;
  simStepForward: string;
  simStepForwardTooltip: string;
  simReset: string;
  simTrailLabel: string;
  simDoneMessage: (state: string) => string;
  simDoneHint: string;
  simNextEventsHint: string;
  simNextActionsTitle: string;
  simBranchesCount: (n: number) => string;
  simGuardsShortLabel: string;
  simGlobalEventsShortLabel: string;
  aiQaCountBtn: (n: number) => string;
  simGuardBlocked: string;
  simActiveRegionsLabel: string;
  simRegionsActiveBadge: (count: number) => string;
  simJoinProgress: (done: number, total: number, onDoneTarget?: string) => string;
  simParallelStartHint: (count: number) => string;
  simRegionDoneWaiting: string;
  simContainerGlobalEvents: string;
  simOnDoneBanner: (container: string, target: string) => string;
  dockFocusAllRegionsBtn: string;
  dockFocusThisRegionTooltip: string;
  simFromSelectedBtn: string;
  simFromSelectedTooltip: string;
  simNextUnfinishedRegion: string;
  simRegionSelectLabel: string;
  dockResizeTooltip: string;
  containerExpandTooltip: string;
  containerCollapseTooltip: string;
  containerParallelSummary: (regions: number, states: number) => string;
  containerCompoundSummary: (states: number) => string;
  nodeEditBtnTooltip: string;
  edgeEditBtnTooltip: string;
  dockTabSimulate: string;
  dockTabInspectNode: (id: string) => string;
  dockTabInspectEdge: (src: string, dst: string) => string;
  dockTabHealth: string;
  dockExpand: string;
  dockClose: string;
  dockEditNodeBtn: string;
  dockEditEdgeBtn: string;
  dockSwitchDesignToEdit: string;
  dockFocusNodeBtn: string;
  dockFitAllBtn: string;
  dockStepCount: (n: number) => string;
  dockIncomingLabel: string;
  dockOutgoingLabel: string;
  dockNoTransitions: string;
  dockNoDesc: string;
  dockDoneBtn: string;
  dockSimGuardsInline: string;
  dockSimModeHint: string;
  simRightPanelBoundaryHint: string;
  simGuardsEmpty: string;
  aiTargetNodeLabel: string;
  aiAskHeading: string;
  aiAskPlaceholder: string;
  aiAskSubmit: string;
  aiAskPendingBadge: string;
  aiAskAnsweredBadge: string;
  aiAskCopyMcpPrompt: string;
  aiAskCopiedMcpPrompt: string;
  aiAskApplyToDesc: string;
  aiAskDeleteTitle: string;
  aiAskPromptTemplate: (ideaId: string, stateId: string, question: string) => string;

  // Right Panel
  tabJson: string;
  tabSimulate: string;
  tabHistory: string;
  tabCodegen: string;
  jsonSchemaError: string;
  jsonSyntaxError: string;
  simLiveStateHeading: string;
  simGuardsHeading: string;
  simTriggerEventsHeading: string;
  simNoEventsDone: string;
  simNoEventsIdle: string;
  simLogsHeading: (n: number) => string;
  simLogsEmpty: string;
  diffCompareSnapshot: string;
  diffCompareBaseline: string;
  diffBackToBaseline: string;
  diffNone: string;
  diffCopiedBtn: string;
  diffCopyBtn: string;
  snapPlaceholder: string;
  snapCreateBtn: string;
  snapTimelineHeading: (n: number) => string;
  snapEmpty: string;
  snapCompareBtn: string;
  snapCancelCompareBtn: string;
  snapRestoreBtn: string;
  copyBtn: string;
  copiedBtn: string;
  downloadBtn: string;

  // Overview View
  overviewBadge: string;
  overviewIntroPrefix: string;
  overviewModeDesktop: string;
  overviewModeWeb: string;
  overviewIntroSuffix: string;
  overviewEnterStudio: string;
  overviewMcpSetup: string;
  overviewTemplatesHeading: string;
  overviewOpenAndSim: string;
  overviewFeatures: Array<{ title: string; desc: string }>;

  // Modals
  mcpModalTitle: string;
  mcpModalSubtitle: string;
  mcpToolsSummaryLabel: string;
  mcpPathTip: string;
  mcpCodexCliTitle: string;
  mcpCodexCliSub: string;
  mcpCodexTomlTitle: string;
  mcpCcDefaultTitle: string;
  mcpCcDefaultSub: string;
  mcpCcCustomTitle: string;
  mcpCcCustomSub: string;
  mcpClaudeDesktopTitle: string;
  mcpCursorTitle: string;
  mcpCursorSub: string;
  mcpVscodeTitle: string;
  mcpWindsurfTitle: string;

  supportTitle: string;
  supportSubtitle: string;
  supportBody: string;
  supportAlipayBadge: string;
  supportKofiBtn: string;
  supportQrHint: string;

  // AI MCP Onboarding & Prompt Guide Modal
  guideBtnLabel: string;
  guideBtnTooltip: string;
  guideModalTitle: string;
  guideModalSubtitle: string;
  guideSupportedToolsLabel: string;
  guideQuickConnectTitle: string;
  guideQuickConnectDesc: string;
  guideCopyPrimaryBtn: string;
  guideCopiedBtn: string;
  guideQuickConnectPrompt: (dataDir: string) => string;
  guideScenariosHeading: string;
  guideScenarioPrompts: (dataDir: string) => Array<{
    id: string;
    title: string;
    tools: string;
    prompt: string;
  }>;
  guideOpenManualConfigBtn: string;
  guideStartUsingBtn: string;

  aboutLicenseHeading: string;
  aboutLicenseBodyPrefix: string;
  aboutLicenseXstateHighlight: string;
  aboutLicenseBodySuffix: string;
  aboutDataDirHeading: string;
  aboutDataDirEnvHint: string;
  aboutReleasesBtn: string;
  aboutCheckUpdateBtn: string;
  aboutCheckingUpdate: string;
  aboutUpToDate: (version: string) => string;
  aboutUpdateAvailableBtn: (version: string) => string;

  // Updater & Session Restoration
  updateBadgeLabel: (version: string) => string;
  updateBadgeTooltip: (version: string) => string;
  updateModalTitle: string;
  updatePreserveSessionHint: string;
  updateNotesHeading: string;
  updateNowRestartBtn: string;
  updateDownloadOpenBtn: string;
  updateWebReloadBtn: string;
  updateLaterBtn: string;
  updateViewReleaseBtn: string;
  updateDownloadingHint: string;
  updateReloadingHint: string;
  updateRestartingHint: string;
  updateInstallerOpenedHint: (msg: string) => string;
  updateOpenedReleaseHint: string;
  toastSessionRestored: string;
  toastUpdateCheckFailed: string;

  // Diff Markdown formatting
  diffMdHeader: (id: string, title: string) => string;
  diffMdSectionDiff: string;
  diffMdSectionJson: string;
  diffMdNoChanges: string;
}

const ZH_CN: Translations = {
  desktopSubtitle: '桌面端 · ~/.logicforge/ideas',
  webSubtitle: 'Web 工作台 · LocalStorage',
  navStudio: '工作台',
  navOverview: '概览与下载',
  modeDesign: '设计',
  modeSimulate: '仿真推演',
  modeSimulateTooltip: '切换沙盒仿真模式 (Cmd/Ctrl+Shift+M)',
  toggleLeftPanelCollapse: '收起左侧思路库',
  toggleLeftPanelExpand: '展开左侧思路库',
  toggleRightPanelCollapse: '收起右侧编辑器/仿真面板',
  toggleRightPanelExpand: '展开右侧编辑器/仿真面板',
  undoTooltip: '撤销画布修改：节点、连线、区域与删除 (Cmd/Ctrl+Z 或 Alt+←)',
  redoTooltip: '重做画布修改 (Cmd/Ctrl+Shift+Z / Ctrl+Y 或 Alt+→)',
  navBackTooltip: '返回上一个节点 / 思路',
  navForwardTooltip: '前进到下一个节点 / 思路',
  undoBtnAction: '撤销',
  toastUndone: '已撤销上一步修改',
  toastRedone: '已重做修改',
  toastIdeaRestored: (id) => `已恢复误删的思路 ${id}`,
  save: '保存',
  saveTooltip: '保存更改并自动归档快照 (Cmd/Ctrl+S)',
  syncToAi: '同步给 AI',
  syncToAiTooltip: '一键复制当前修改 Diff 与最终 JSON，直接粘贴给 Codex / Claude',
  mcpLiveLabel: 'MCP 实时监听',
  mcpConfigLabel: 'MCP 配置',
  mcpTooltip: '查看 Codex CLI / Claude / Cursor / VS Code MCP 挂载配置',
  downloadDesktopCta: '下载桌面端 (支持本地 MCP)',
  themeToLight: '切换浅色主题',
  themeToDark: '切换暗黑主题',
  aboutTooltip: '关于 LogicForge',
  supportLabel: '赞赏',
  supportTooltip: '赞赏支持开源维护',
  languageTooltip: '切换界面语言（简体中文 / 粵語 / English）',

  toastSaved: (id) => `已保存 ${id}（已自动归档历史快照）`,
  toastSaveFailed: (err) => `保存失败：${err}`,
  toastCreated: (id) => `已创建思路 ${id}`,
  toastTemplateImported: (title) => `已导入工程模板：${title}`,
  toastDeleted: (id) => `已删除 ${id}`,
  toastDemosReset: '已恢复 4 个预设工程模板',
  toastMcpUpdated: (id) => `AI MCP 刚刚更新了 ${id}，画布已实时同步`,
  toastCopiedDiffDesktop: '已复制 Diff 与最终 JSON；保存后本机 Codex/Claude 也可通过 MCP 直接读取',
  toastCopiedDiffWeb: '已复制修改 Diff 与最终 JSON，直接粘贴给 Codex / Claude 即可同步',
  toastSnapshotCreated: '已创建本地快照',
  toastSnapshotRestored: '已回滚至选定历史快照',

  sidebarTitle: '思路库',
  sidebarResetDemosTitle: '恢复 4 个预设工程模板',
  sidebarNew: '新建',
  sidebarBlankPlaceholder: '输入空白思路标题...',
  sidebarCreate: '创建',
  sidebarDefaultNewTitle: '新建思路状态机',
  sidebarImportTemplate: '从工程模板导入',
  sidebarSearchPlaceholder: '搜索思路标题、ID 或笔记...',
  sidebarEmpty: '没有匹配的思路文件',
  sidebarStatesUnit: '态',
  sidebarDeleteTitle: '删除思路',
  sidebarRawNotesTitle: '原始灵感笔记 (Markdown)',
  sidebarTitlePlaceholder: '思路标题...',
  sidebarRawNotesPlaceholder: '记录你的原始架构思路、业务约束或边界条件（供自己回顾及 Codex / Claude 等 MCP 读取）...',
  emptyWorkspacePrompt: '左侧选择一个思路或新建状态机开始设计',
  emptyWorkspaceBtn: '新建空白状态机',
  defaultFirstMachineTitle: '我的第一个状态机',

  addState: '添加状态',
  elkRelayout: 'ELK 重排',
  elkRelayoutTooltip: '使用 ELK 正交布线重新排版（消除交叉与重叠）',
  dirVertical: '纵向',
  dirHorizontal: '横向',
  dirTooltip: '切换画布排版方向（纵向 TB / 横向 LR）',
  densityFull: '完整标签',
  densityCompact: '精简标签',
  densityFocus: '聚焦标签',
  densityTooltip: '切换连线标签密度：完整（含Guard）/ 精简（仅事件名）/ 聚焦（悬停展开）',
  exportSvgTooltip: '导出高清矢量 SVG 图表',
  minimapHide: '隐藏小地图',
  minimapShow: '显示小地图',
  healthPill: (score) => `体检 ${score}/100`,
  healthErrors: (n) => `· ${n} 隐患`,
  healthWarnings: (n) => `· ${n} 警告`,
  nodeFinalFallback: '流程终态节点',
  nodeAtomicFallback: '点击编辑节点描述与流转',
  nodeSimActiveBadge: '当前仿真激活状态',
  nodeStartBadge: '起点',

  addStateHeading: '新增状态节点',
  addStatePlaceholder: '例如：VERIFYING_TOKEN',
  addStateAsyncLabel: '标记为异步状态（meta.isAsync）',
  addStateSubmit: '添加到画布',
  connectHeading: '新建状态转移连线',
  connectEventPlaceholder: '事件名称，如 PAY_SUCCESS / RETRY',
  connectGuardPlaceholder: '可选 Guard 守卫，如 canRetry',
  connectActionsPlaceholder: '可选 Actions（逗号分隔），如 logStart, notify',
  cancel: '取消',
  confirmConnect: '确认连线',
  nodeInspectorHeading: '可视化编辑状态（无需手写 JSON）',
  nodeRenameBtn: '改名',
  nodeDeleteTitle: '删除此状态节点',
  nodeTypeLabel: '节点类型',
  nodeTypeAtomic: 'atomic（普通态）',
  nodeTypeFinal: 'final（终态）',
  nodeAsyncLabel: '异步状态 (isAsync)',
  nodeInitialLabel: '设为初始状态',
  nodeCapacityLabel: '并发容量上限 (meta.capacity)',
  nodeCapacityPlaceholder: '例如：max 4 workers 或 4',
  nodeDescLabel: '业务含义描述',
  nodeAiPromptLabel: '给 AI 的节点提示词备注 (meta.aiPrompt)',
  nodeAiPromptPlaceholder: '写下给 Codex / Claude 的具体要求（如：超时必须幂等查单、失败需上报监控告警）...',
  nodeInlinePromptPlaceholder: '给 AI 备注提示词...',
  diffMdSectionAiPrompts: '### 节点 AI 提示词备注',
  nodeAddTransitionHeading: '+ 添加出边事件（或直接拖拽连线）',
  nodeInlineEventPlaceholder: '事件名，如 SUBMIT / TIMEOUT',
  nodeInlineGuardPlaceholder: 'Guard(可选)',
  nodeInlineAddBtn: '添加转移分支',
  edgeInspectorHeading: '可视化编辑连线转移',
  edgeTargetLabel: '目标态',
  edgeGuardPlaceholder: '守卫条件名（可选）',
  edgeActionsPlaceholder: '逗号分隔动作名（可选）',
  edgeDeleteBranchTitle: '删除此转移分支',

  metricStates: '状态',
  metricReachable: '可达',
  metricAsync: '异步',
  metricFinal: '终态',
  metricCycles: '环路',
  collapse: '收起',
  healthAllGood: '静态图拓扑体检全部通过：无不可达孤岛、无死胡同、异步状态均已具备异常与超时兜底、环路收敛边界清晰。',

  simHudCurrent: '当前',
  simAutoPlay: '一键演示主流程',
  simPausePlay: '暂停演示',
  simStepBack: '返回上一步',
  simStepBackTooltip: '退回到上一个仿真状态 (Shift+←)',
  simStepForward: '前进下一步',
  simStepForwardTooltip: '前进到下一步已走过的仿真状态 (Shift+→)',
  simReset: '重来',
  simTrailLabel: '已走路径：',
  simDoneMessage: (state) => `已到达终态「${state}」，本轮闭环推演完成！`,
  simDoneHint: '可在下方或右侧切换 Guard 开关，点击“重来”体验异常/重试分支',
  simNextEventsHint: '下一步可触发事件（点击下方按钮，或直接点击画布上的绿色高亮连线）：',
  simNextActionsTitle: '下一步流转决策',
  simBranchesCount: (n) => `${n} 个分支`,
  simGuardsShortLabel: '守卫',
  simGlobalEventsShortLabel: '全局事件',
  aiQaCountBtn: (n) => `${n} 条问答`,
  simGuardBlocked: '(Guard 拦截)',
  simActiveRegionsLabel: '并发激活区域：',
  simRegionsActiveBadge: (count) => `${count} 个区域并发激活`,
  simJoinProgress: (done, total, onDoneTarget) =>
    onDoneTarget
      ? `汇合进度：已完成 ${done}/${total} 个区域（全部到达 final 后触发 onDone → ${onDoneTarget}）`
      : `并发进度：已完成 ${done}/${total} 个区域`,
  simParallelStartHint: (count) =>
    `并行起点：已同时进入全部 ${count} 个区域的 ▶ 初始节点，可任选区域独立推进`,
  simRegionDoneWaiting: '本区域已完成，等待其他区域汇合',
  simContainerGlobalEvents: '容器级全局事件：',
  simOnDoneBanner: (container, target) => `⚡ onDone 汇合触发：${container} 全部区域完成 → ${target}`,
  dockFocusAllRegionsBtn: '全部区域',
  dockFocusThisRegionTooltip: '放大定位到此区域',
  simFromSelectedBtn: '从此节点仿真',
  simFromSelectedTooltip: '以当前选中节点为起点启动仿真推演',
  simNextUnfinishedRegion: '切到下一个未完成区域',
  simRegionSelectLabel: '当前并行区域',
  dockResizeTooltip: '上下拖拽调整底部面板高度（双击重置默认高度）',
  containerExpandTooltip: '展开容器内的子状态',
  containerCollapseTooltip: '折叠容器以保持大图简洁',
  containerParallelSummary: (regions, states) => `并行容器：${regions} 个并发区域，共 ${states} 个子状态`,
  containerCompoundSummary: (states) => `嵌套容器：包含 ${states} 个子状态`,
  nodeEditBtnTooltip: '编辑此节点',
  edgeEditBtnTooltip: '编辑此连线',
  dockTabSimulate: '仿真控制',
  dockTabInspectNode: (id) => `节点：${id}`,
  dockTabInspectEdge: (src, dst) => `连线：${src} → ${dst}`,
  dockTabHealth: '逻辑体检',
  dockExpand: '展开',
  dockClose: '关闭',
  dockEditNodeBtn: '编辑节点',
  dockEditEdgeBtn: '编辑连线',
  dockSwitchDesignToEdit: '切回设计并编辑',
  dockFocusNodeBtn: '定位当前',
  dockFitAllBtn: '全景视图',
  dockStepCount: (n) => `第 ${n} 步`,
  dockIncomingLabel: '入边来源',
  dockOutgoingLabel: '出边流向',
  dockNoTransitions: '暂无',
  dockNoDesc: '暂无业务含义描述，点击右上角“编辑节点”或节点旁的铅笔图标补充。',
  dockDoneBtn: '完成',
  dockSimGuardsInline: '当前守卫条件（点击直接切换）：',
  dockSimModeHint: '仿真模式只读推演（不改动拓扑，但可随时保留 AI 备注与提问）',
  simRightPanelBoundaryHint: '主流程推演、状态描述与步进控制统一在画布下方操作；此处专注全局守卫开关与完整执行日志。',
  simGuardsEmpty: '当前状态机暂未声明 Guard 守卫条件。',
  aiTargetNodeLabel: '针对节点',
  aiAskHeading: '向 AI 提问 / 备注（MCP 联动）',
  aiAskPlaceholder: '输入关于当前节点的问题或给 AI 的补充说明（回车保存到节点，通过 MCP 获取答复）...',
  aiAskSubmit: '记录并提问',
  aiAskPendingBadge: '待 AI 通过 MCP 回复',
  aiAskAnsweredBadge: 'AI 已通过 MCP 回复',
  aiAskCopyMcpPrompt: '复制 MCP 提问指令',
  aiAskCopiedMcpPrompt: '已复制给 AI',
  aiAskApplyToDesc: '追加到业务描述',
  aiAskDeleteTitle: '删除此条问答',
  aiAskPromptTemplate: (ideaId, stateId, question) =>
    `请使用 logicforge MCP 读取思路 ${ideaId} 的待处理问题（调用 list_pending_questions / get_idea），结合节点 ${stateId} 的上下文回答我的问题：「${question}」，并调用 answer_node_question 将结论写回该节点。`,

  tabJson: 'JSON',
  tabSimulate: '仿真',
  tabHistory: '历史 & Diff',
  tabCodegen: '代码导出',
  jsonSchemaError: 'JSON 必须包含 id、initial 与 states 字段',
  jsonSyntaxError: 'JSON 语法错误',
  simLiveStateHeading: 'XState v5 实时状态',
  simGuardsHeading: '守卫条件模拟开关（Guards）',
  simTriggerEventsHeading: '触发事件（点击推演流转）',
  simNoEventsDone: '已到达流程终态，点击“重来”可重新推演',
  simNoEventsIdle: '当前状态无可用转移事件',
  simLogsHeading: (n) => `流转与 Action 日志（${n}）`,
  simLogsEmpty: '点击事件按钮或一键演示主流程开始推演…',
  diffCompareSnapshot: '与历史快照对比 Diff',
  diffCompareBaseline: '相对基准版本的 Diff',
  diffBackToBaseline: '切回基准对比',
  diffNone: '暂无结构差异',
  diffCopiedBtn: '已复制 Diff 与最终 JSON（可直接发给 Codex / Claude）',
  diffCopyBtn: '复制修改 Diff 与最终 JSON',
  snapPlaceholder: '输入快照备注（如：重构重试环前）...',
  snapCreateBtn: '打快照',
  snapTimelineHeading: (n) => `本地历史快照时间轴（${n}）`,
  snapEmpty: '每次保存或 AI MCP 修改都会自动归档快照，便于随时对比与回滚。',
  snapCompareBtn: '对比 Diff',
  snapCancelCompareBtn: '取消对比',
  snapRestoreBtn: '一键回滚',
  copyBtn: '复制',
  copiedBtn: '已复制',
  downloadBtn: '下载',

  overviewBadge: 'Apache-2.0 开源 · Tauri 2.0 + Rust MCP + XState v5',
  overviewIntroPrefix: '把 AI 生成的模糊架构想法锻造为可体检、可仿真、可与本机 Codex / Claude / Cursor 等 MCP Agent 实时协作的确定性状态机闭环。当前运行在 ',
  overviewModeDesktop: 'Tauri 2.0 原生桌面模式',
  overviewModeWeb: 'GitHub Pages 浏览器满血体验模式',
  overviewIntroSuffix: '，全量功能永久免费开源。',
  overviewEnterStudio: '进入可视化工作台',
  overviewMcpSetup: 'AI 工具 MCP 挂载配置（Codex / Claude / Cursor）',
  overviewTemplatesHeading: '开箱即用的 4 个复杂工程状态机模板（含并行 Statechart，点击立即仿真）',
  overviewOpenAndSim: '打开并仿真推演',
  overviewFeatures: [
    {
      title: '原生 Rust MCP Server 多工具联动',
      desc: '一条 `logicforge mcp` 命令直连 Codex CLI、Claude Code、Claude Desktop、Cursor 与 Windsurf；AI 修改本地状态机后，桌面端毫秒级热更新。',
    },
    {
      title: '图拓扑静态体检引擎',
      desc: '基于 BFS 可达性与 Tarjan 强连通分量，自动揪出孤岛状态、死胡同、异步缺 ERROR/TIMEOUT 兜底及无守卫重试死循环。',
    },
    {
      title: 'XState v5 真实沙盒仿真',
      desc: '基于 MIT 协议的 XState v5 Actor 实时运行状态机，支持一键演示主流程、动态拨动 Guard 守卫开关与追踪 Action 日志。',
    },
    {
      title: '无限本地快照 & Diff 反馈',
      desc: '每次保存与 AI 修改自动归档快照，支持可视化 Diff 对比、一键回滚，以及一键复制修改 Diff 与最终 JSON 反馈给 AI。',
    },
    {
      title: 'ELK 正交排版 + 多语言骨架导出',
      desc: '自动防重叠布线、悬停聚焦隔离与自循环清晰展示，内置高清矢量 SVG 导出及 TypeScript / Rust / Go 代码骨架一键生成。',
    },
    {
      title: 'Local-First + fs2 跨进程文件锁',
      desc: '零外部数据库，纯 JSON 存放在 ~/.logicforge/ideas（支持 LOGICFORGE_DATA_DIR 自定义），fs2 文件锁保障并发零损坏。',
    },
  ],

  mcpModalTitle: 'LogicForge MCP 多 AI 工具挂载指南',
  mcpModalSubtitle: '支持 Codex CLI、Claude Code、Claude Desktop、Cursor、VS Code / Windsurf 等所有标准 MCP 客户端，共享目录',
  mcpToolsSummaryLabel: '暴露的 7 个标准 MCP Tools：',
  mcpPathTip: '提示：从 GitHub Releases 下载 logicforge CLI 并放到 PATH（如 /usr/local/bin/logicforge），或直接填写其绝对路径。',
  mcpCodexCliTitle: '方式一：Codex CLI 一键添加',
  mcpCodexCliSub: '推荐',
  mcpCodexTomlTitle: '方式二：手动写入配置文件',
  mcpCcDefaultTitle: '默认挂载（使用 ~/.logicforge/ideas）',
  mcpCcDefaultSub: '终端执行',
  mcpCcCustomTitle: '自定义数据目录挂载',
  mcpCcCustomSub: '指定 LOGICFORGE_DATA_DIR',
  mcpClaudeDesktopTitle: 'Claude Desktop 配置文件',
  mcpCursorTitle: 'Cursor MCP 配置文件',
  mcpCursorSub: '~/.cursor/mcp.json 或项目根目录 .cursor/mcp.json',
  mcpVscodeTitle: 'VS Code (GitHub Copilot MCP)',
  mcpWindsurfTitle: 'Windsurf MCP 配置',

  supportTitle: '支持开源维护',
  supportSubtitle: '100% 免费开源 · 零付费墙 · 感谢你的认可',
  supportBody: 'LogicForge 的桌面端、Rust 体检引擎与 MCP Server 全部基于 Apache-2.0 协议永久开源免费。如果这款工具帮你省下了架构梳理和排查边界 Bug 的时间，欢迎请作者喝杯咖啡。',
  supportAlipayBadge: '支付宝赞赏',
  supportKofiBtn: '支付宝扫码赞赏',
  supportQrHint: '打开支付宝扫一扫即可赞赏支持，感谢每一位开源同行者！',

  guideBtnLabel: 'AI 接入帮助',
  guideBtnTooltip: '复制提示词给 Codex / Claude / Cursor 一键接入 LogicForge MCP 并创建状态机',
  guideModalTitle: 'AI 工具 MCP 接入与协作提示词指南',
  guideModalSubtitle: '不知从何开始？把下方提示词直接复制发给你的 AI 工具，自动完成 MCP 接入并生成第一个状态机',
  guideSupportedToolsLabel: '通用适配：',
  guideQuickConnectTitle: '第一步：复制以下提示词发给你的 AI 工具（一键接入 + 验证）',
  guideQuickConnectDesc: '适用于 Codex CLI、Claude Code、Claude Desktop、Cursor、VS Code 与 Windsurf，AI 会自动帮你挂载 logicforge MCP 并确认连通',
  guideCopyPrimaryBtn: '复制一键接入提示词',
  guideCopiedBtn: '已复制，去粘贴给 AI',
  guideQuickConnectPrompt: (dataDir) =>
    `请帮我接入本地 LogicForge MCP Server，并验证连通性：
1. LogicForge 是一个本地状态机工作台，它的 MCP 启动命令是 \`logicforge mcp\`（默认共享数据目录：${dataDir}，也可通过环境变量 LOGICFORGE_DATA_DIR 指定）。
2. 请根据你当前所处的客户端环境（Codex CLI / Claude Code / Claude Desktop / Cursor / VS Code / Windsurf），帮我检查 \`logicforge\` 是否已在 PATH 中，并帮我完成 MCP 服务名为 \`logicforge\` 的配置挂载（例如 \`codex mcp add logicforge -- logicforge mcp\` 或 \`claude mcp add logicforge -- logicforge mcp\` 或写入对应 mcp.json）。
3. 挂载完成后，请调用 \`list_ideas\` 确认连通；然后根据我接下来发给你的业务需求，调用 \`create_idea\` 创建结构清晰、包含异步异常与超时兜底的 XState v5 状态机，并调用 \`analyze_machine_health\` 确保体检 100 分。`,
  guideScenariosHeading: '常用日常协作提示词（直接复制发给已挂载 MCP 的 AI）',
  guideScenarioPrompts: (dataDir) => [
    {
      id: 'create',
      title: '1. 把口语化的产品想法变成严谨状态机',
      tools: 'create_idea · analyze_machine_health',
      prompt: `请通过 logicforge MCP（数据目录 ${dataDir}）帮我创建一个新状态机（create_idea）：【在这里贴入你的业务流程或需求描述】。要求每个状态写清完整业务含义 description，异步节点标明 meta.isAsync=true 并补齐 ERROR / TIMEOUT 兜底与有限重试 guard，最后用 analyze_machine_health 校验无隐患。`,
    },
    {
      id: 'optimize',
      title: '2. 体检并重构现有状态机的边界漏洞',
      tools: 'list_ideas · get_idea · update_idea_machine',
      prompt: `请先调用 logicforge MCP 的 list_ideas 找到我正在编辑的状态机，再用 get_idea 与 analyze_machine_health 审查它的死胡同、不可达孤岛、无限循环与异常遗漏，给出优化方案后直接调用 update_idea_machine 写回（画布会自动热更新）。`,
    },
    {
      id: 'qa',
      title: '3. 批量回答我在画布节点上留下的问题',
      tools: 'list_pending_questions · answer_node_question',
      prompt: `请调用 logicforge MCP 的 list_pending_questions 查看我在状态机节点上留下的待回答问题，结合 get_idea 的完整状态机上下文逐一给出可落地的工程建议，并调用 answer_node_question 将答复直接写回对应节点。`,
    },
    {
      id: 'codegen',
      title: '4. 基于审定通过的状态机生成生产代码',
      tools: 'get_idea',
      prompt: `请调用 logicforge MCP 的 get_idea 读取我刚刚在 LogicForge 里确认并仿真通过的状态机，严格按照里面的状态名、事件、Guard 守卫与节点 AI 备注（meta.aiPrompt），为我生成可直接集成到项目的 TypeScript / Rust / Go 实现代码与单元测试。`,
    },
  ],
  guideOpenManualConfigBtn: '查看各工具手动 MCP 配置文件',
  guideStartUsingBtn: '知道了，开始使用',

  aboutLicenseHeading: '开源协议：Apache-2.0 License',
  aboutLicenseBodyPrefix: '本项目采用 Apache-2.0 协议完全开源；核心状态机沙盒仿真引擎基于 ',
  aboutLicenseXstateHighlight: 'MIT 协议的 XState (v5)',
  aboutLicenseBodySuffix: ' 构建，可视化编排采用 React Flow 与 ELKjs，桌面壳与原生 MCP 服务端基于 Tauri 2.0 与 Rust 构建。',
  aboutDataDirHeading: '本地数据存储目录',
  aboutDataDirEnvHint: '可通过环境变量 LOGICFORGE_DATA_DIR 自定义目录',
  aboutReleasesBtn: 'Releases 下载',
  aboutCheckUpdateBtn: '检查更新',
  aboutCheckingUpdate: '正在检查新版本...',
  aboutUpToDate: (v) => `已是最新版本 v${v}`,
  aboutUpdateAvailableBtn: (v) => `发现新版本 v${v} · 立即更新`,

  updateBadgeLabel: (v) => `新版本 v${v}`,
  updateBadgeTooltip: (v) => `发现 LogicForge v${v}，点击查看更新并一键重启（保留当前工作）`,
  updateModalTitle: '发现 LogicForge 新版本',
  updatePreserveSessionHint: '更新并重启前会自动保存你当前打开的思路、未保存的画布草稿与视图状态，重启后自动无缝恢复。',
  updateNotesHeading: '更新日志',
  updateNowRestartBtn: '立即更新并重启',
  updateDownloadOpenBtn: '下载并打开安装包',
  updateWebReloadBtn: '刷新载入新版本',
  updateLaterBtn: '稍后再说',
  updateViewReleaseBtn: '查看 Release 页面',
  updateDownloadingHint: '正在从 GitHub Releases 下载并校验更新包，请稍候...',
  updateReloadingHint: '正在保存当前工作并刷新到最新版本...',
  updateRestartingHint: '更新已就绪，正在自动重启并恢复你的工作现场...',
  updateInstallerOpenedHint: (msg) => `已下载并打开安装包（${msg}），安装完成后重新打开将自动恢复当前内容。`,
  updateOpenedReleaseHint: '已为你打开 GitHub Releases 页面，安装完成后将自动恢复当前工作内容。',
  toastSessionRestored: '已自动恢复重启前的工作内容与未保存草稿',
  toastUpdateCheckFailed: '暂时无法连接 GitHub 检查更新，请稍后再试',

  diffMdHeader: (id, title) => `我在 **LogicForge** 中调整了思路 \`${id}\`（${title}），请基于以下变更继续分析并同步：`,
  diffMdSectionDiff: '### 手动修改 Diff',
  diffMdSectionJson: '### 最终状态机 JSON',
  diffMdNoChanges: '- （画布与基准版本暂无结构性差异）',
};

const YUE: Translations = {
  desktopSubtitle: '桌面版 · ~/.logicforge/ideas',
  webSubtitle: '網頁工作枱 · LocalStorage',
  navStudio: '工作枱',
  navOverview: '概覽同下載',
  modeDesign: '設計',
  modeSimulate: '仿真推演',
  modeSimulateTooltip: '切換沙盒仿真模式 (Cmd/Ctrl+Shift+M)',
  toggleLeftPanelCollapse: '收埋左邊思路庫',
  toggleLeftPanelExpand: '打開左邊思路庫',
  toggleRightPanelCollapse: '收埋右邊編輯/仿真面板',
  toggleRightPanelExpand: '打開右邊編輯/仿真面板',
  undoTooltip: '復原畫布改動：節點、連線、區域同刪除 (Cmd/Ctrl+Z 或 Alt+←)',
  redoTooltip: '重做畫布改動 (Cmd/Ctrl+Shift+Z / Ctrl+Y 或 Alt+→)',
  navBackTooltip: '返去上一個節點 / 思路',
  navForwardTooltip: '去下一個節點 / 思路',
  undoBtnAction: '復原',
  toastUndone: '已經復原上一步改動',
  toastRedone: '已經重做改動',
  toastIdeaRestored: (id) => `已經救返誤刪嘅思路 ${id}`,
  save: '儲存',
  saveTooltip: '儲存改動並自動備份快照 (Cmd/Ctrl+S)',
  syncToAi: '同步畀 AI',
  syncToAiTooltip: '一鍵複製今次改動 Diff 同最終 JSON，直接貼畀 Codex / Claude',
  mcpLiveLabel: 'MCP 即時監聽',
  mcpConfigLabel: 'MCP 設定',
  mcpTooltip: '睇下 Codex CLI / Claude / Cursor / VS Code 點樣掛載 MCP',
  downloadDesktopCta: '下載桌面版 (支援本機 MCP)',
  themeToLight: '轉淺色主題',
  themeToDark: '轉深色主題',
  aboutTooltip: '關於 LogicForge',
  supportLabel: '請飲咖啡',
  supportTooltip: '贊賞支持開源維護',
  languageTooltip: '切換介面語言（简体中文 / 粵語 / English）',

  toastSaved: (id) => `已經儲存咗 ${id}（仲自動留咗歷史快照）`,
  toastSaveFailed: (err) => `儲存失敗：${err}`,
  toastCreated: (id) => `已經開咗新思路 ${id}`,
  toastTemplateImported: (title) => `已經匯入工程範本：${title}`,
  toastDeleted: (id) => `已經刪除 ${id}`,
  toastDemosReset: '已經還原返 4 個預設複雜工程範本',
  toastMcpUpdated: (id) => `AI MCP 啱啱改咗 ${id}，畫布已經即時同步`,
  toastCopiedDiffDesktop: '已經複製 Diff 同最終 JSON；儲存後本機 Codex/Claude 亦可以直接經 MCP 讀取',
  toastCopiedDiffWeb: '已經複製改動 Diff 同最終 JSON，直接貼畀 Codex / Claude 就同步到',
  toastSnapshotCreated: '已經建立本機快照',
  toastSnapshotRestored: '已經還原返去揀定嘅歷史快照',

  sidebarTitle: '思路庫',
  sidebarResetDemosTitle: '還原 4 個預設工程範本',
  sidebarNew: '新增',
  sidebarBlankPlaceholder: '輸入空白思路標題...',
  sidebarCreate: '建立',
  sidebarDefaultNewTitle: '新思路狀態機',
  sidebarImportTemplate: '由工程範本匯入',
  sidebarSearchPlaceholder: '搵思路標題、ID 或者筆記...',
  sidebarEmpty: '搵唔到啱條件嘅思路檔案',
  sidebarStatesUnit: '態',
  sidebarDeleteTitle: '刪除思路',
  sidebarRawNotesTitle: '原始靈感筆記 (Markdown)',
  sidebarTitlePlaceholder: '思路標題...',
  sidebarRawNotesPlaceholder: '寫低你嘅原始架構思路、業務限制或者邊界條件（方便自己睇返，亦畀 Codex / Claude 等 MCP 讀取）...',
  emptyWorkspacePrompt: '喺左邊揀一個思路，或者開個新狀態機開始設計',
  emptyWorkspaceBtn: '開個新空白狀態機',
  defaultFirstMachineTitle: '我第一個狀態機',

  addState: '加個狀態',
  elkRelayout: 'ELK 重排',
  elkRelayoutTooltip: '用 ELK 正交佈線重新排版（避免交叉同重疊）',
  dirVertical: '直向',
  dirHorizontal: '橫向',
  dirTooltip: '切換畫布排版方向（直向 TB / 橫向 LR）',
  densityFull: '完整標籤',
  densityCompact: '精簡標籤',
  densityFocus: '聚焦標籤',
  densityTooltip: '切換連線標籤密度：完整（包 Guard）/ 精簡（淨係事件名）/ 聚焦（指住先顯示）',
  exportSvgTooltip: '匯出高清矢量 SVG 圖表',
  minimapHide: '收埋小地圖',
  minimapShow: '顯示小地圖',
  healthPill: (score) => `體檢 ${score}/100`,
  healthErrors: (n) => `· ${n} 隱患`,
  healthWarnings: (n) => `· ${n} 警告`,
  nodeFinalFallback: '流程終態節點',
  nodeAtomicFallback: '撳一下編輯節點描述同流轉',
  nodeSimActiveBadge: '而家仿真激活緊',
  nodeStartBadge: '起點',

  addStateHeading: '新增狀態節點',
  addStatePlaceholder: '例如：VERIFYING_TOKEN',
  addStateAsyncLabel: '標記做非同步狀態（meta.isAsync）',
  addStateSubmit: '加落畫布',
  connectHeading: '新增狀態轉移連線',
  connectEventPlaceholder: '事件名，例如 PAY_SUCCESS / RETRY',
  connectGuardPlaceholder: '可選 Guard 守衛，例如 canRetry',
  connectActionsPlaceholder: '可選 Actions（逗號分隔），例如 logStart, notify',
  cancel: '取消',
  confirmConnect: '確認連線',
  nodeInspectorHeading: '可視化編輯狀態（唔使手寫 JSON）',
  nodeRenameBtn: '改名',
  nodeDeleteTitle: '刪除呢個狀態節點',
  nodeTypeLabel: '節點類型',
  nodeTypeAtomic: 'atomic（普通態）',
  nodeTypeFinal: 'final（終態）',
  nodeAsyncLabel: '非同步狀態 (isAsync)',
  nodeInitialLabel: '設做初始狀態',
  nodeCapacityLabel: '並發容量上限 (meta.capacity)',
  nodeCapacityPlaceholder: '例如：max 4 workers 或者 4',
  nodeDescLabel: '業務含義描述',
  nodeAiPromptLabel: '畀 AI 嘅節點提示詞備註 (meta.aiPrompt)',
  nodeAiPromptPlaceholder: '寫低畀 Codex / Claude 嘅具體要求（例如：超時一定要冪等查單、失敗要發告警）...',
  nodeInlinePromptPlaceholder: '畀 AI 寫備註提示詞...',
  diffMdSectionAiPrompts: '### 節點 AI 提示詞備註',
  nodeAddTransitionHeading: '+ 加條出邊事件（或者直接拉線）',
  nodeInlineEventPlaceholder: '事件名，例如 SUBMIT / TIMEOUT',
  nodeInlineGuardPlaceholder: 'Guard(可選)',
  nodeInlineAddBtn: '加呢條轉移分支',
  edgeInspectorHeading: '可視化編輯連線轉移',
  edgeTargetLabel: '目標態',
  edgeGuardPlaceholder: '守衛條件名（可選）',
  edgeActionsPlaceholder: '逗號分隔動作名（可選）',
  edgeDeleteBranchTitle: '刪除呢條轉移分支',

  metricStates: '狀態',
  metricReachable: '可到達',
  metricAsync: '非同步',
  metricFinal: '終態',
  metricCycles: '環路',
  collapse: '收埋',
  healthAllGood: '靜態圖拓撲體檢全部過關：冇孤島、冇死胡同、非同步狀態齊晒異常同超時兜底、環路邊界清晰。',

  simHudCurrent: '而家喺',
  simAutoPlay: '一鍵示範主流程',
  simPausePlay: '暫停示範',
  simStepBack: '返上一步',
  simStepBackTooltip: '退返上一個仿真狀態 (Shift+←)',
  simStepForward: '行前一步',
  simStepForwardTooltip: '前進返去下一步仿真狀態 (Shift+→)',
  simReset: '重來',
  simTrailLabel: '行過路徑：',
  simDoneMessage: (state) => `已經去到終態「${state}」，呢轉閉環推演搞掂！`,
  simDoneHint: '可以喺下面或者右邊撥下 Guard 開關，撳「重來」試下異常/重試分支',
  simNextEventsHint: '下一步可以觸發嘅事件（撳下面掣，或者直接撳畫布條綠色高亮連線）：',
  simNextActionsTitle: '下一步流轉決策',
  simBranchesCount: (n) => `${n} 個分支`,
  simGuardsShortLabel: '守衛',
  simGlobalEventsShortLabel: '全局事件',
  aiQaCountBtn: (n) => `${n} 條問答`,
  simGuardBlocked: '(Guard 截住咗)',
  simActiveRegionsLabel: '並發激活區域：',
  simRegionsActiveBadge: (count) => `${count} 個區域並發激活`,
  simJoinProgress: (done, total, onDoneTarget) =>
    onDoneTarget
      ? `匯合進度：搞掂咗 ${done}/${total} 個區域（全部到 final 自動觸發 onDone → ${onDoneTarget}）`
      : `並發進度：搞掂咗 ${done}/${total} 個區域`,
  simParallelStartHint: (count) =>
    `並行起點：已經同時進入全部 ${count} 個區域嘅 ▶ 初始節點，可以隨意揀區域推進`,
  simRegionDoneWaiting: '呢個區域搞掂咗，等緊其他區域匯合',
  simContainerGlobalEvents: '容器級全局事件：',
  simOnDoneBanner: (container, target) => `⚡ onDone 匯合觸發：${container} 所有區域完成 → ${target}`,
  dockFocusAllRegionsBtn: '全部區域',
  dockFocusThisRegionTooltip: '放大定位去呢個區域',
  simFromSelectedBtn: '由呢個節點仿真',
  simFromSelectedTooltip: '以而家揀定嘅節點做起點開始仿真推演',
  simNextUnfinishedRegion: '去下一個未完成區域',
  simRegionSelectLabel: '目前並行區域',
  dockResizeTooltip: '上下拉動調校底部面板高度（撳兩下還原預設高度）',
  containerExpandTooltip: '展開容器入面嘅子狀態',
  containerCollapseTooltip: '摺疊容器等大圖更清晰',
  containerParallelSummary: (regions, states) => `並行容器：${regions} 個並發區域，共 ${states} 個子狀態`,
  containerCompoundSummary: (states) => `嵌套容器：包含 ${states} 個子狀態`,
  nodeEditBtnTooltip: '編輯呢個節點',
  edgeEditBtnTooltip: '編輯呢條連線',
  dockTabSimulate: '仿真控制',
  dockTabInspectNode: (id) => `節點：${id}`,
  dockTabInspectEdge: (src, dst) => `連線：${src} → ${dst}`,
  dockTabHealth: '邏輯體檢',
  dockExpand: '展開',
  dockClose: '關閉',
  dockEditNodeBtn: '編輯節點',
  dockEditEdgeBtn: '編輯連線',
  dockSwitchDesignToEdit: '返去設計再編輯',
  dockFocusNodeBtn: '定位當前',
  dockFitAllBtn: '全景視圖',
  dockStepCount: (n) => `第 ${n} 步`,
  dockIncomingLabel: '入邊來源',
  dockOutgoingLabel: '出邊流向',
  dockNoTransitions: '冇',
  dockNoDesc: '暫時冇業務含義描述，撳「編輯節點」或者節點旁邊枝鉛筆補充。',
  dockDoneBtn: '完成',
  dockSimGuardsInline: '當前守衛條件（撳掣直接切換）：',
  dockSimModeHint: '仿真模式唯讀推演（唔改拓撲，但可以照樣留 AI 備註同提問）',
  simRightPanelBoundaryHint: '主流程推演、狀態描述起步控制統一放喺畫布下面；呢度專注全局守衛開關同完整執行日誌。',
  simGuardsEmpty: '而家呢個狀態機暫時冇設定 Guard 守衛條件。',
  aiTargetNodeLabel: '針對節點',
  aiAskHeading: '問 AI / 留備註（MCP 聯動）',
  aiAskPlaceholder: '輸入關於呢個節點嘅問題或者補充畀 AI（Enter 記低到節點，經 MCP 等 AI 回覆）...',
  aiAskSubmit: '記低並提問',
  aiAskPendingBadge: '等 AI 經 MCP 回覆',
  aiAskAnsweredBadge: 'AI 經 MCP 回覆咗',
  aiAskCopyMcpPrompt: '複製 MCP 提問指令',
  aiAskCopiedMcpPrompt: '已經複製畀 AI',
  aiAskApplyToDesc: '加入去業務描述',
  aiAskDeleteTitle: '刪除呢條問答',
  aiAskPromptTemplate: (ideaId, stateId, question) =>
    `請用 logicforge MCP 讀取思路 ${ideaId} 嘅待處理問題（呼叫 list_pending_questions / get_idea），結合節點 ${stateId} 嘅上下文回答我嘅問題：「${question}」，再用 answer_node_question 將答覆寫返入呢個節點。`,

  tabJson: 'JSON',
  tabSimulate: '仿真',
  tabHistory: '歷史 & Diff',
  tabCodegen: '匯出代碼',
  jsonSchemaError: 'JSON 一定要有 id、initial 同 states 欄位',
  jsonSyntaxError: 'JSON 語法唔啱',
  simLiveStateHeading: 'XState v5 即時狀態',
  simGuardsHeading: '守衛條件模擬開關（Guards）',
  simTriggerEventsHeading: '觸發事件（撳掣推演流轉）',
  simNoEventsDone: '已經去到終態，撳「重來」可以再推演過',
  simNoEventsIdle: '而家呢個狀態冇可用嘅轉移事件',
  simLogsHeading: (n) => `流轉同 Action 日誌（${n}）`,
  simLogsEmpty: '撳事件掣或者「一鍵示範主流程」開始推演…',
  diffCompareSnapshot: '同歷史快照對比 Diff',
  diffCompareBaseline: '對比基準版本嘅 Diff',
  diffBackToBaseline: '轉返基準對比',
  diffNone: '暫時冇結構改動',
  diffCopiedBtn: '已經複製 Diff 同最終 JSON（直接貼畀 Codex / Claude）',
  diffCopyBtn: '複製改動 Diff 同最終 JSON',
  snapPlaceholder: '寫個快照備註（例如：改重試環之前）...',
  snapCreateBtn: '留快照',
  snapTimelineHeading: (n) => `本機歷史快照時間軸（${n}）`,
  snapEmpty: '每次儲存或者 AI MCP 改完都會自動留底快照，隨時對比同還原。',
  snapCompareBtn: '對比 Diff',
  snapCancelCompareBtn: '取消對比',
  snapRestoreBtn: '一鍵還原',
  copyBtn: '複製',
  copiedBtn: '複製咗',
  downloadBtn: '下載',

  overviewBadge: 'Apache-2.0 開源 · Tauri 2.0 + Rust MCP + XState v5',
  overviewIntroPrefix: '將 AI 寫出嚟嘅模糊架構諗法，鍛造成可以做體檢、可以仿真、仲可以同本機 Codex / Claude / Cursor 等 MCP Agent 即時協作嘅確定性狀態機閉環。而家行緊 ',
  overviewModeDesktop: 'Tauri 2.0 原生桌面模式',
  overviewModeWeb: 'GitHub Pages 瀏覽器滿血體驗模式',
  overviewIntroSuffix: '，所有功能永久免費開源。',
  overviewEnterStudio: '入去可視化工作枱',
  overviewMcpSetup: 'AI 工具 MCP 掛載設定（Codex / Claude / Cursor）',
  overviewTemplatesHeading: '即開即用嘅 4 個複雜工程狀態機範本（包並行 Statechart，撳一下即刻仿真）',
  overviewOpenAndSim: '打開兼即刻仿真',
  overviewFeatures: [
    {
      title: '原生 Rust MCP Server 多工具聯動',
      desc: '一條 `logicforge mcp` 指令直連 Codex CLI、Claude Code、Claude Desktop、Cursor 同 Windsurf；AI 改完本機狀態機，桌面版毫秒級自動更新。',
    },
    {
      title: '圖拓撲靜態體檢引擎',
      desc: '用 BFS 可達性同 Tarjan 強連通分量，自動搵出孤島狀態、死胡同、非同步漏 ERROR/TIMEOUT 兜底同冇守衛嘅無限重試環。',
    },
    {
      title: 'XState v5 真實沙盒仿真',
      desc: '基於 MIT 協議嘅 XState v5 Actor 真實運行狀態機，支援一鍵示範主流程、即時撥動 Guard 守衛開關同睇 Action 執行日誌。',
    },
    {
      title: '無限本機快照 & Diff 回饋',
      desc: '每次儲存同 AI 修改自動留底快照，支援可視化 Diff 對比、一鍵還原，仲可以一鍵複製改動 Diff 同最終 JSON 覆返畀 AI。',
    },
    {
      title: 'ELK 正交排版 + 多語言骨架匯出',
      desc: '自動防重疊佈線、指住聚焦隔離同清晰自循環，內置高清 SVG 匯出同 TypeScript / Rust / Go 代碼骨架一鍵生成。',
    },
    {
      title: 'Local-First + fs2 跨進程檔案鎖',
      desc: '零外部數據庫，純 JSON 放喺 ~/.logicforge/ideas（支援 LOGICFORGE_DATA_DIR 自訂），fs2 檔案鎖確保並發讀寫零損壞。',
    },
  ],

  mcpModalTitle: 'LogicForge MCP 多 AI 工具掛載指南',
  mcpModalSubtitle: '支援 Codex CLI、Claude Code、Claude Desktop、Cursor、VS Code / Windsurf 等所有標準 MCP 客戶端，共享目錄',
  mcpToolsSummaryLabel: '提供嘅 7 個標準 MCP Tools：',
  mcpPathTip: '貼士：喺 GitHub Releases 下載 logicforge CLI 放落 PATH（例如 /usr/local/bin/logicforge），或者直接填佢嘅絕對路徑。',
  mcpCodexCliTitle: '方法一：Codex CLI 一鍵加入',
  mcpCodexCliSub: '推薦',
  mcpCodexTomlTitle: '方法二：手動寫入設定檔',
  mcpCcDefaultTitle: '預設掛載（用 ~/.logicforge/ideas）',
  mcpCcDefaultSub: '終端機執行',
  mcpCcCustomTitle: '自訂數據目錄掛載',
  mcpCcCustomSub: '指定 LOGICFORGE_DATA_DIR',
  mcpClaudeDesktopTitle: 'Claude Desktop 設定檔',
  mcpCursorTitle: 'Cursor MCP 設定檔',
  mcpCursorSub: '~/.cursor/mcp.json 或者專案根目錄 .cursor/mcp.json',
  mcpVscodeTitle: 'VS Code (GitHub Copilot MCP)',
  mcpWindsurfTitle: 'Windsurf MCP 設定',

  supportTitle: '支持開源維護',
  supportSubtitle: '100% 免費開源 · 零付費牆 · 多謝你嘅支持',
  supportBody: 'LogicForge 嘅桌面版、Rust 體檢引擎同 MCP Server 全部用 Apache-2.0 協議永久免費開源。如果呢套工具幫你慳返唔少理順架構同搵邊界 Bug 嘅時間，歡迎請作者飲杯咖啡。',
  supportAlipayBadge: '支付寶贊賞',
  supportKofiBtn: '支付寶掃碼贊賞',
  supportQrHint: '打開支付寶掃一掃就可以贊賞支持，多謝每一位開源同行者！',

  guideBtnLabel: 'AI 接入幫助',
  guideBtnTooltip: '複製提示詞畀 Codex / Claude / Cursor 一鍵接入 LogicForge MCP 並建立狀態機',
  guideModalTitle: 'AI 工具 MCP 接入同協作提示詞指南',
  guideModalSubtitle: '唔知點開始？將下面段提示詞直接複製貼畀你嘅 AI 工具，自動搞掂 MCP 接入仲可以即刻起第一個狀態機',
  guideSupportedToolsLabel: '全面支援：',
  guideQuickConnectTitle: '第一步：複製下面段提示詞貼畀你嘅 AI 工具（一鍵接入 + 驗證）',
  guideQuickConnectDesc: '適用 Codex CLI、Claude Code、Claude Desktop、Cursor、VS Code 同 Windsurf，AI 會自動幫你掛載 logicforge MCP 並測試連通',
  guideCopyPrimaryBtn: '複製一鍵接入提示詞',
  guideCopiedBtn: '複製咗，去貼畀 AI',
  guideQuickConnectPrompt: (dataDir) =>
    `請幫我接入本機 LogicForge MCP Server，並驗證連通：
1. LogicForge 係本機狀態機工作枱，MCP 啟動指令係 \`logicforge mcp\`（預設共享數據目錄：${dataDir}，亦可以用環境變數 LOGICFORGE_DATA_DIR 指定）。
2. 請根據你而家所屬嘅客戶端環境（Codex CLI / Claude Code / Claude Desktop / Cursor / VS Code / Windsurf），幫我檢查 \`logicforge\` 係咪已經喺 PATH 入面，並完成 MCP 服務名 \`logicforge\` 嘅設定掛載（例如 \`codex mcp add logicforge -- logicforge mcp\` 或者 \`claude mcp add logicforge -- logicforge mcp\` 或者寫入對應 mcp.json）。
3. 掛載完之後，請呼叫 \`list_ideas\` 確認連通；跟住按我之後發畀你嘅業務需求，呼叫 \`create_idea\` 建立包含非同步異常同超時兜底嘅 XState v5 狀態機，再用 \`analyze_machine_health\` 確保體檢 100 分。`,
  guideScenariosHeading: '常用日常協作提示詞（直接複製貼畀已經掛載 MCP 嘅 AI）',
  guideScenarioPrompts: (dataDir) => [
    {
      id: 'create',
      title: '1. 將口語化諗法變成嚴謹狀態機',
      tools: 'create_idea · analyze_machine_health',
      prompt: `請用 logicforge MCP（數據目錄 ${dataDir}）幫我建立一個新狀態機（create_idea）：【喺呢度貼入你嘅業務流程或者需求描述】。要求每個狀態寫清楚完整業務含義 description，非同步節點標記 meta.isAsync=true 並補齊 ERROR / TIMEOUT 兜底同有限重試 guard，最後用 analyze_machine_health 檢查零隱患。`,
    },
    {
      id: 'optimize',
      title: '2. 體檢並重構現有狀態機嘅邊界漏洞',
      tools: 'list_ideas · get_idea · update_idea_machine',
      prompt: `請先用 logicforge MCP 嘅 list_ideas 搵出我編輯緊嘅狀態機，再用 get_idea 同 analyze_machine_health 檢查有冇死胡同、孤島、無限循環同異常漏網，畀完建議後直接用 update_idea_machine 寫返入去（畫布會即時熱更新）。`,
    },
    {
      id: 'qa',
      title: '3. 批次回答我喺畫布節點留低嘅問題',
      tools: 'list_pending_questions · answer_node_question',
      prompt: `請用 logicforge MCP 嘅 list_pending_questions 睇下我喺狀態機節點留低嘅待回覆問題，結合 get_idea 嘅完整上下文逐一畀出落地建議，並呼叫 answer_node_question 將答覆直接寫返落對應節點。`,
    },
    {
      id: 'codegen',
      title: '4. 按審定通過嘅狀態機生成生產代碼',
      tools: 'get_idea',
      prompt: `請用 logicforge MCP 嘅 get_idea 讀取我啱啱喺 LogicForge 確認同仿真過關嘅狀態機，嚴格跟足入面嘅狀態名、事件、Guard 守衛同節點 AI 備註（meta.aiPrompt），幫我寫可直接整合落專案嘅 TypeScript / Rust / Go 代碼同單元測試。`,
    },
  ],
  guideOpenManualConfigBtn: '睇各工具手動 MCP 設定檔',
  guideStartUsingBtn: '明白，開始用',

  aboutLicenseHeading: '開源協議：Apache-2.0 License',
  aboutLicenseBodyPrefix: '本專案用 Apache-2.0 協議完全開源；核心狀態機沙盒仿真引擎係基於 ',
  aboutLicenseXstateHighlight: 'MIT 協議嘅 XState (v5)',
  aboutLicenseBodySuffix: ' 構建，可視化畫布用 React Flow 同 ELKjs，桌面外殼同原生 MCP 服務端用 Tauri 2.0 同 Rust 打造。',
  aboutDataDirHeading: '本機數據儲存目錄',
  aboutDataDirEnvHint: '可以用環境變數 LOGICFORGE_DATA_DIR 自訂目錄',
  aboutReleasesBtn: '去 Releases 下載',
  aboutCheckUpdateBtn: '檢查更新',
  aboutCheckingUpdate: '檢查緊有冇新版本...',
  aboutUpToDate: (v) => `已經係最新版本 v${v}`,
  aboutUpdateAvailableBtn: (v) => `有新版本 v${v} · 即刻更新`,

  updateBadgeLabel: (v) => `新版本 v${v}`,
  updateBadgeTooltip: (v) => `搵到 LogicForge v${v}，撳一下即可更新同重啟（保留而家嘅工作）`,
  updateModalTitle: '搵到 LogicForge 新版本',
  updatePreserveSessionHint: '更新兼重啟前會自動記低你而家開緊嘅思路、未儲存嘅草稿同面板狀態，重啟之後即刻無縫還原。',
  updateNotesHeading: '更新內容',
  updateNowRestartBtn: '即刻更新並重啟',
  updateDownloadOpenBtn: '下載並打開安裝包',
  updateWebReloadBtn: '重新載入新版本',
  updateLaterBtn: '遲啲先',
  updateViewReleaseBtn: '睇 Release 頁面',
  updateDownloadingHint: '從 GitHub Releases 下載緊更新包，請稍等...',
  updateReloadingHint: '保存緊目前工作並重新載入最新版本...',
  updateRestartingHint: '更新準備好啦，自動重啟並還原你嘅工作現場...',
  updateInstallerOpenedHint: (msg) => `已經下載並打開安裝包（${msg}），裝好再開會自動還原你嘅內容。`,
  updateOpenedReleaseHint: '已經打開 GitHub Releases 頁面，裝好再開會自動還原而家嘅工作。',
  toastSessionRestored: '已經自動還原重啟前嘅工作內容同草稿',
  toastUpdateCheckFailed: '暫時連唔到 GitHub 檢查更新，遲啲再試下',

  diffMdHeader: (id, title) => `我喺 **LogicForge** 入面改咗思路 \`${id}\`（${title}），麻煩根據以下改動繼續分析同同步：`,
  diffMdSectionDiff: '### 手動修改 Diff',
  diffMdSectionJson: '### 最終狀態機 JSON',
  diffMdNoChanges: '- （畫布同基準版本暫時冇結構差異）',
};

const EN: Translations = {
  desktopSubtitle: 'Desktop · ~/.logicforge/ideas',
  webSubtitle: 'Web Studio · LocalStorage',
  navStudio: 'Studio',
  navOverview: 'Overview',
  modeDesign: 'Design',
  modeSimulate: 'Simulate',
  modeSimulateTooltip: 'Toggle Sandbox Simulation (Cmd/Ctrl+Shift+M)',
  toggleLeftPanelCollapse: 'Collapse Ideas Sidebar',
  toggleLeftPanelExpand: 'Expand Ideas Sidebar',
  toggleRightPanelCollapse: 'Collapse Inspector Panel',
  toggleRightPanelExpand: 'Expand Inspector Panel',
  undoTooltip: 'Undo canvas edit: nodes, edges, regions & deletes (Cmd/Ctrl+Z or Alt+←)',
  redoTooltip: 'Redo canvas edit (Cmd/Ctrl+Shift+Z / Ctrl+Y or Alt+→)',
  navBackTooltip: 'Previous node or idea',
  navForwardTooltip: 'Next node or idea',
  undoBtnAction: 'Undo',
  toastUndone: 'Undid last change',
  toastRedone: 'Redid change',
  toastIdeaRestored: (id) => `Restored deleted idea ${id}`,
  save: 'Save',
  saveTooltip: 'Save changes & snapshot (Cmd/Ctrl+S)',
  syncToAi: 'Sync to AI',
  syncToAiTooltip: 'Copy structured Diff & final JSON to paste into Codex / Claude',
  mcpLiveLabel: 'MCP Live',
  mcpConfigLabel: 'MCP Setup',
  mcpTooltip: 'MCP setup for Codex CLI, Claude, Cursor, VS Code & Windsurf',
  downloadDesktopCta: 'Download Desktop App (for Local MCP)',
  themeToLight: 'Switch to Light Theme',
  themeToDark: 'Switch to Dark Theme',
  aboutTooltip: 'About LogicForge',
  supportLabel: 'Support',
  supportTooltip: 'Support open-source development',
  languageTooltip: 'Switch language (简体中文 / 粵語 / English)',

  toastSaved: (id) => `Saved ${id} (snapshot archived automatically)`,
  toastSaveFailed: (err) => `Save failed: ${err}`,
  toastCreated: (id) => `Created idea ${id}`,
  toastTemplateImported: (title) => `Imported template: ${title}`,
  toastDeleted: (id) => `Deleted ${id}`,
  toastDemosReset: 'Restored 4 preset engineering templates',
  toastMcpUpdated: (id) => `AI MCP updated ${id} — canvas synced live`,
  toastCopiedDiffDesktop: 'Copied Diff & JSON. After saving, Codex/Claude can also read it directly via MCP.',
  toastCopiedDiffWeb: 'Copied Diff & final JSON — paste directly into Codex / Claude to sync.',
  toastSnapshotCreated: 'Local snapshot created',
  toastSnapshotRestored: 'Restored selected snapshot',

  sidebarTitle: 'Ideas',
  sidebarResetDemosTitle: 'Restore 4 preset engineering templates',
  sidebarNew: 'New',
  sidebarBlankPlaceholder: 'New blank idea title...',
  sidebarCreate: 'Create',
  sidebarDefaultNewTitle: 'New State Machine',
  sidebarImportTemplate: 'Import from Template',
  sidebarSearchPlaceholder: 'Search title, ID, or notes...',
  sidebarEmpty: 'No matching ideas',
  sidebarStatesUnit: 'states',
  sidebarDeleteTitle: 'Delete idea',
  sidebarRawNotesTitle: 'Raw Idea Notes (Markdown)',
  sidebarTitlePlaceholder: 'Idea title...',
  sidebarRawNotesPlaceholder: 'Capture rough architecture ideas, constraints, and edge cases (readable by you and MCP agents like Codex / Claude)...',
  emptyWorkspacePrompt: 'Select an idea on the left or create a new state machine',
  emptyWorkspaceBtn: 'Create Blank State Machine',
  defaultFirstMachineTitle: 'My First State Machine',

  addState: 'Add State',
  elkRelayout: 'ELK Layout',
  elkRelayoutTooltip: 'Re-layout with ELK orthogonal routing (collision-free)',
  dirVertical: 'Vertical',
  dirHorizontal: 'Horizontal',
  dirTooltip: 'Toggle graph direction (Top-Down / Left-Right)',
  densityFull: 'Full Labels',
  densityCompact: 'Compact',
  densityFocus: 'Focus Only',
  densityTooltip: 'Toggle edge label density: Full (with Guard) / Compact / Focus on hover',
  exportSvgTooltip: 'Export HD vector SVG diagram',
  minimapHide: 'Hide Minimap',
  minimapShow: 'Show Minimap',
  healthPill: (score) => `Health ${score}/100`,
  healthErrors: (n) => `· ${n} err`,
  healthWarnings: (n) => `· ${n} warn`,
  nodeFinalFallback: 'Terminal final state',
  nodeAtomicFallback: 'Click to edit state & transitions',
  nodeSimActiveBadge: 'Active simulation state',
  nodeStartBadge: 'START',

  addStateHeading: 'Add State Node',
  addStatePlaceholder: 'e.g. VERIFYING_TOKEN',
  addStateAsyncLabel: 'Mark as async state (meta.isAsync)',
  addStateSubmit: 'Add to Canvas',
  connectHeading: 'New State Transition',
  connectEventPlaceholder: 'Event name, e.g. PAY_SUCCESS / RETRY',
  connectGuardPlaceholder: 'Optional guard, e.g. canRetry',
  connectActionsPlaceholder: 'Optional actions (comma-separated)',
  cancel: 'Cancel',
  confirmConnect: 'Connect',
  nodeInspectorHeading: 'Visual State Editor (No JSON needed)',
  nodeRenameBtn: 'Rename',
  nodeDeleteTitle: 'Delete state node',
  nodeTypeLabel: 'State Type',
  nodeTypeAtomic: 'atomic (standard)',
  nodeTypeFinal: 'final (terminal)',
  nodeAsyncLabel: 'Async state (isAsync)',
  nodeInitialLabel: 'Set as initial state',
  nodeCapacityLabel: 'Concurrency Limit (meta.capacity)',
  nodeCapacityPlaceholder: 'e.g. max 4 workers or 4',
  nodeDescLabel: 'Business Description',
  nodeAiPromptLabel: 'AI Prompt Note (meta.aiPrompt)',
  nodeAiPromptPlaceholder: 'Leave instructions for Codex / Claude (e.g. must reconcile idempotently on timeout, emit metrics)...',
  nodeInlinePromptPlaceholder: 'AI prompt note...',
  diffMdSectionAiPrompts: '### Node AI Prompt Notes',
  nodeAddTransitionHeading: '+ Add Outgoing Event (or drag handle)',
  nodeInlineEventPlaceholder: 'Event name, e.g. SUBMIT / TIMEOUT',
  nodeInlineGuardPlaceholder: 'Guard (opt)',
  nodeInlineAddBtn: 'Add Transition',
  edgeInspectorHeading: 'Visual Transition Editor',
  edgeTargetLabel: 'Target',
  edgeGuardPlaceholder: 'Guard condition (optional)',
  edgeActionsPlaceholder: 'Comma-separated actions (optional)',
  edgeDeleteBranchTitle: 'Delete transition branch',

  metricStates: 'States',
  metricReachable: 'Reachable',
  metricAsync: 'Async',
  metricFinal: 'Final',
  metricCycles: 'Cycles',
  collapse: 'Hide',
  healthAllGood: 'Static topology health passed: no unreachable islands, no dead ends, async states have error & timeout fallbacks, and cycles are properly bounded.',

  simHudCurrent: 'Active',
  simAutoPlay: 'Auto-Play Happy Path',
  simPausePlay: 'Pause Demo',
  simStepBack: 'Step Back',
  simStepBackTooltip: 'Return to previous simulated state (Shift+←)',
  simStepForward: 'Step Forward',
  simStepForwardTooltip: 'Advance to next simulated state (Shift+→)',
  simReset: 'Reset',
  simTrailLabel: 'Path:',
  simDoneMessage: (state) => `Reached terminal state "${state}" — simulation complete!`,
  simDoneHint: 'Toggle Guards below or in the right panel and click Reset to test error & retry branches.',
  simNextEventsHint: 'Next triggerable events (click a button below, or click any green active edge on canvas):',
  simNextActionsTitle: 'Next-Step Actions',
  simBranchesCount: (n) => `${n} ${n === 1 ? 'action' : 'actions'}`,
  simGuardsShortLabel: 'Guards',
  simGlobalEventsShortLabel: 'Global',
  aiQaCountBtn: (n) => `${n} Q&A`,
  simGuardBlocked: '(Guard blocked)',
  simActiveRegionsLabel: 'Active Regions:',
  simRegionsActiveBadge: (count) => `${count} regions active`,
  simJoinProgress: (done, total, onDoneTarget) =>
    onDoneTarget
      ? `Join progress: ${done}/${total} regions done (triggers onDone → ${onDoneTarget})`
      : `Parallel progress: ${done}/${total} regions done`,
  simParallelStartHint: (count) =>
    `Parallel entry: all ${count} regions started at their ▶ initial states — step any region independently`,
  simRegionDoneWaiting: 'Finished — waiting for other regions',
  simContainerGlobalEvents: 'Container-level events:',
  simOnDoneBanner: (container, target) => `⚡ onDone joined: all regions in ${container} finished → ${target}`,
  dockFocusAllRegionsBtn: 'All Regions',
  dockFocusThisRegionTooltip: 'Zoom to this region',
  simFromSelectedBtn: 'Simulate Here',
  simFromSelectedTooltip: 'Start simulation from this selected state',
  simNextUnfinishedRegion: 'Next unfinished region',
  simRegionSelectLabel: 'Active Region',
  dockResizeTooltip: 'Drag up/down to resize bottom panel (double-click to reset)',
  containerExpandTooltip: 'Expand nested child states',
  containerCollapseTooltip: 'Collapse container for compact overview',
  containerParallelSummary: (regions, states) => `Parallel container: ${regions} concurrent regions, ${states} states`,
  containerCompoundSummary: (states) => `Compound container: ${states} nested states`,
  nodeEditBtnTooltip: 'Edit this state',
  edgeEditBtnTooltip: 'Edit this transition',
  dockTabSimulate: 'Simulate',
  dockTabInspectNode: (id) => `State: ${id}`,
  dockTabInspectEdge: (src, dst) => `Edge: ${src} → ${dst}`,
  dockTabHealth: 'Health',
  dockExpand: 'Expand',
  dockClose: 'Close',
  dockEditNodeBtn: 'Edit State',
  dockEditEdgeBtn: 'Edit Edge',
  dockSwitchDesignToEdit: 'Switch to Design to Edit',
  dockFocusNodeBtn: 'Locate Active',
  dockFitAllBtn: 'Fit All',
  dockStepCount: (n) => `Step ${n}`,
  dockIncomingLabel: 'Incoming',
  dockOutgoingLabel: 'Outgoing',
  dockNoTransitions: 'None',
  dockNoDesc: 'No business description yet. Click "Edit State" or the pencil icon on the node to add one.',
  dockDoneBtn: 'Done',
  dockSimGuardsInline: 'Guards for this state (click to toggle):',
  dockSimModeHint: 'Simulation Mode is read-only for topology (AI notes & questions remain active)',
  simRightPanelBoundaryHint: 'Live controls, state description, and stepping live in the bottom dock; this panel focuses on global Guard switches & execution logs.',
  simGuardsEmpty: 'No Guard conditions declared in this state machine.',
  aiTargetNodeLabel: 'Target State',
  aiAskHeading: 'Ask AI / Note via MCP',
  aiAskPlaceholder: 'Ask a question about this state (Enter saves to node & queues for MCP answer)...',
  aiAskSubmit: 'Save & Ask',
  aiAskPendingBadge: 'Pending AI via MCP',
  aiAskAnsweredBadge: 'Answered via MCP',
  aiAskCopyMcpPrompt: 'Copy MCP Prompt',
  aiAskCopiedMcpPrompt: 'Copied for AI',
  aiAskApplyToDesc: 'Append to Description',
  aiAskDeleteTitle: 'Delete Q&A item',
  aiAskPromptTemplate: (ideaId, stateId, question) =>
    `Please use the logicforge MCP server to inspect idea "${ideaId}" (call list_pending_questions / get_idea), answer my question about state "${stateId}": "${question}", and call answer_node_question to write the answer back into the state machine.`,

  tabJson: 'JSON',
  tabSimulate: 'Simulate',
  tabHistory: 'History & Diff',
  tabCodegen: 'Codegen',
  jsonSchemaError: 'JSON must contain id, initial, and states fields',
  jsonSyntaxError: 'Invalid JSON syntax',
  simLiveStateHeading: 'XState v5 Live State',
  simGuardsHeading: 'Guard Simulation Switches',
  simTriggerEventsHeading: 'Trigger Events',
  simNoEventsDone: 'Terminal state reached — click Reset to run again.',
  simNoEventsIdle: 'No outgoing transitions from this state.',
  simLogsHeading: (n) => `Transition & Action Log (${n})`,
  simLogsEmpty: 'Click an event button or Auto-Play to begin simulation...',
  diffCompareSnapshot: 'Diff vs Selected Snapshot',
  diffCompareBaseline: 'Diff vs Saved Baseline',
  diffBackToBaseline: 'Back to Baseline',
  diffNone: 'No structural changes yet',
  diffCopiedBtn: 'Copied Diff & Final JSON (paste into Codex / Claude)',
  diffCopyBtn: 'Copy Diff & Final JSON',
  snapPlaceholder: 'Snapshot note (e.g. before retry refactor)...',
  snapCreateBtn: 'Snapshot',
  snapTimelineHeading: (n) => `Local Snapshot Timeline (${n})`,
  snapEmpty: 'Every save and AI MCP update automatically archives a snapshot for instant diff & rollback.',
  snapCompareBtn: 'Compare Diff',
  snapCancelCompareBtn: 'Clear Compare',
  snapRestoreBtn: 'Restore',
  copyBtn: 'Copy',
  copiedBtn: 'Copied',
  downloadBtn: 'Download',

  overviewBadge: 'Apache-2.0 Open Source · Tauri 2.0 + Rust MCP + XState v5',
  overviewIntroPrefix: 'Forge rough AI-generated ideas into statically analyzed, live-simulated state machines with real-time MCP collaboration across Codex, Claude, Cursor & Windsurf. Currently running in ',
  overviewModeDesktop: 'Tauri 2.0 Native Desktop Mode',
  overviewModeWeb: 'GitHub Pages Full-Featured Web Mode',
  overviewIntroSuffix: ' — 100% free & open source.',
  overviewEnterStudio: 'Open Visual Studio',
  overviewMcpSetup: 'AI MCP Setup (Codex / Claude / Cursor)',
  overviewTemplatesHeading: '4 Production-Grade Preset Templates (incl. Parallel Statechart — Click to Simulate)',
  overviewOpenAndSim: 'Open & Simulate',
  overviewFeatures: [
    {
      title: 'Native Rust MCP Server for Any AI Tool',
      desc: 'One `logicforge mcp` command connects Codex CLI, Claude Code, Claude Desktop, Cursor & Windsurf; desktop canvas hot-reloads in milliseconds.',
    },
    {
      title: 'Static Graph Topology Health Engine',
      desc: 'BFS reachability + Tarjan SCC automatically catch unreachable islands, dead ends, missing async ERROR/TIMEOUT fallbacks, and unguarded retry loops.',
    },
    {
      title: 'Real XState v5 Sandbox Simulator',
      desc: 'Powered by MIT-licensed XState v5 actors with one-click Happy Path Auto-Play, interactive Guard toggles, and live action logs.',
    },
    {
      title: 'Unlimited Local Snapshots & AI Diff Sync',
      desc: 'Automatic pre-save snapshots, visual Diff comparison, one-click restore, and one-click Diff + JSON copy to brief your AI agent.',
    },
    {
      title: 'ELK Orthogonal Layout + Multi-Lang Codegen',
      desc: 'Collision-free orthogonal routing, hover focus isolation, HD vector SVG export, and instant TypeScript / Rust / Go FSM skeletons.',
    },
    {
      title: 'Local-First + fs2 Cross-Process File Locking',
      desc: 'Zero external database. Pure JSON files in ~/.logicforge/ideas (LOGICFORGE_DATA_DIR override) protected by OS-level fs2 locks.',
    },
  ],

  mcpModalTitle: 'LogicForge MCP Multi-Client Setup',
  mcpModalSubtitle: 'Works with Codex CLI, Claude Code, Claude Desktop, Cursor, VS Code & Windsurf sharing',
  mcpToolsSummaryLabel: 'Exposed 7 Standard MCP Tools:',
  mcpPathTip: 'Tip: Download the `logicforge` CLI binary from GitHub Releases and place it in your PATH (e.g. /usr/local/bin/logicforge), or use its absolute path.',
  mcpCodexCliTitle: 'Option 1: Codex CLI one-liner',
  mcpCodexCliSub: 'Recommended',
  mcpCodexTomlTitle: 'Option 2: Manual config file',
  mcpCcDefaultTitle: 'Default setup (uses ~/.logicforge/ideas)',
  mcpCcDefaultSub: 'Run in terminal',
  mcpCcCustomTitle: 'Custom data directory setup',
  mcpCcCustomSub: 'Override LOGICFORGE_DATA_DIR',
  mcpClaudeDesktopTitle: 'Claude Desktop Config',
  mcpCursorTitle: 'Cursor MCP Config',
  mcpCursorSub: '~/.cursor/mcp.json or project .cursor/mcp.json',
  mcpVscodeTitle: 'VS Code (GitHub Copilot MCP)',
  mcpWindsurfTitle: 'Windsurf MCP Config',

  supportTitle: 'Support Open Source',
  supportSubtitle: '100% Free & Open Source · Zero Paywalls',
  supportBody: 'LogicForge Desktop, the Rust topology engine, and the MCP Server are permanently free under Apache-2.0. If it saved you hours of state-machine debugging, consider buying the author a coffee.',
  supportAlipayBadge: 'Alipay Tip',
  supportKofiBtn: 'Tip via Alipay QR',
  supportQrHint: 'Scan with Alipay to buy the author a coffee — thank you for supporting open source!',

  guideBtnLabel: 'AI Setup Guide',
  guideBtnTooltip: 'Copy ready-to-use prompts for Codex / Claude / Cursor to connect LogicForge MCP & forge state machines',
  guideModalTitle: 'AI Tool MCP Onboarding & Prompt Playbook',
  guideModalSubtitle: 'Not sure where to start? Copy the prompt below into your AI tool to auto-configure MCP and create your first state machine.',
  guideSupportedToolsLabel: 'Works with:',
  guideQuickConnectTitle: 'Step 1: Paste this prompt into your AI tool (Auto-Connect + Verify)',
  guideQuickConnectDesc: 'Works in Codex CLI, Claude Code, Claude Desktop, Cursor, VS Code & Windsurf — your AI will mount `logicforge mcp` and verify connectivity.',
  guideCopyPrimaryBtn: 'Copy Auto-Connect Prompt',
  guideCopiedBtn: 'Copied — Paste to AI',
  guideQuickConnectPrompt: (dataDir) =>
    `Please connect my local LogicForge MCP Server and verify it works:
1. LogicForge is my local-first state machine studio. Its MCP server command is \`logicforge mcp\` (shared data directory: ${dataDir}, customizable via LOGICFORGE_DATA_DIR).
2. Based on your current environment (Codex CLI / Claude Code / Claude Desktop / Cursor / VS Code / Windsurf), verify \`logicforge\` is available in PATH and configure an MCP server named \`logicforge\` (e.g., \`codex mcp add logicforge -- logicforge mcp\`, \`claude mcp add logicforge -- logicforge mcp\`, or the appropriate mcp.json).
3. Once connected, call \`list_ideas\` to confirm connectivity. Then, for the workflow I describe next, call \`create_idea\` to generate a clean XState v5 state machine with async ERROR/TIMEOUT fallbacks and bounded retries, and run \`analyze_machine_health\` to ensure a 100/100 score.`,
  guideScenariosHeading: 'Everyday Collaboration Prompts (Paste into your MCP-connected AI)',
  guideScenarioPrompts: (dataDir) => [
    {
      id: 'create',
      title: '1. Turn a rough product idea into a deterministic FSM',
      tools: 'create_idea · analyze_machine_health',
      prompt: `Use the logicforge MCP server (data dir: ${dataDir}) to call create_idea for this workflow: [paste your requirements here]. Write clear business descriptions for every state, mark async states with meta.isAsync=true plus ERROR/TIMEOUT fallbacks and bounded retry guards, and verify 100/100 via analyze_machine_health.`,
    },
    {
      id: 'optimize',
      title: '2. Audit & refactor edge cases in an existing state machine',
      tools: 'list_ideas · get_idea · update_idea_machine',
      prompt: `Call list_ideas via logicforge MCP to find my active state machine, inspect it with get_idea and analyze_machine_health for dead ends, unreachable islands, unguarded cycles, and missing async handlers, then write the improved machine back via update_idea_machine.`,
    },
    {
      id: 'qa',
      title: '3. Answer pending questions I left on canvas nodes',
      tools: 'list_pending_questions · answer_node_question',
      prompt: `Call list_pending_questions via logicforge MCP to inspect all unanswered questions I left on state nodes, read the full machine via get_idea, and call answer_node_question to write concrete engineering answers directly back into each node.`,
    },
    {
      id: 'codegen',
      title: '4. Generate production code from the approved state machine',
      tools: 'get_idea',
      prompt: `Call get_idea via logicforge MCP to load my approved, simulated state machine, and generate production-ready TypeScript / Rust / Go implementation code and unit tests strictly matching all state names, events, guards, and node meta.aiPrompt notes.`,
    },
  ],
  guideOpenManualConfigBtn: 'View Manual MCP Config Files',
  guideStartUsingBtn: 'Got it, let’s go',

  aboutLicenseHeading: 'License: Apache-2.0 License',
  aboutLicenseBodyPrefix: 'LogicForge is fully open-source under Apache-2.0. Its live simulation core is powered by ',
  aboutLicenseXstateHighlight: 'MIT-licensed XState (v5)',
  aboutLicenseBodySuffix: ', with React Flow & ELKjs for visual layout and Tauri 2.0 + Rust for the native desktop shell and MCP server.',
  aboutDataDirHeading: 'Local Data Directory',
  aboutDataDirEnvHint: 'Override with environment variable LOGICFORGE_DATA_DIR',
  aboutReleasesBtn: 'GitHub Releases',
  aboutCheckUpdateBtn: 'Check for Updates',
  aboutCheckingUpdate: 'Checking for updates...',
  aboutUpToDate: (v) => `You're up to date (v${v})`,
  aboutUpdateAvailableBtn: (v) => `Update v${v} available · Install`,

  updateBadgeLabel: (v) => `Update v${v}`,
  updateBadgeTooltip: (v) => `LogicForge v${v} is available — click to update and restart while keeping your current work`,
  updateModalTitle: 'New LogicForge Update Available',
  updatePreserveSessionHint: 'Your currently open idea, unsaved draft edits, and workspace layout are automatically preserved and restored after restart.',
  updateNotesHeading: 'Release Notes',
  updateNowRestartBtn: 'Update & Restart Now',
  updateDownloadOpenBtn: 'Download & Open Installer',
  updateWebReloadBtn: 'Reload Latest Version',
  updateLaterBtn: 'Later',
  updateViewReleaseBtn: 'View Release Page',
  updateDownloadingHint: 'Downloading update package from GitHub Releases...',
  updateReloadingHint: 'Saving workspace session and reloading latest version...',
  updateRestartingHint: 'Update ready — restarting LogicForge and restoring your session...',
  updateInstallerOpenedHint: (msg) => `Installer downloaded and opened (${msg}). Your session will auto-restore when reopened.`,
  updateOpenedReleaseHint: 'Opened GitHub Releases page. Your session will auto-restore after upgrading.',
  toastSessionRestored: 'Restored your previous session & unsaved draft after restart',
  toastUpdateCheckFailed: 'Could not reach GitHub to check for updates right now',

  diffMdHeader: (id, title) => `I updated idea \`${id}\` (${title}) in **LogicForge**. Please review these changes and continue:`,
  diffMdSectionDiff: '### Manual Diff',
  diffMdSectionJson: '### Final State Machine JSON',
  diffMdNoChanges: '- (No structural changes compared to baseline)',
};

const MESSAGES: Record<Locale, Translations> = {
  'zh-CN': ZH_CN,
  yue: YUE,
  en: EN,
};

interface I18nContextValue {
  locale: Locale;
  setLocale: (next: Locale) => void;
  t: Translations;
}

const I18nContext = createContext<I18nContextValue | null>(null);

export function I18nProvider({ children }: { children: React.ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(detectInitialLocale);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    try {
      localStorage.setItem(LOCALE_STORAGE_KEY, next);
    } catch {
      // Ignore storage write errors
    }
  }, []);

  useEffect(() => {
    const htmlLang = locale === 'yue' ? 'zh-HK' : locale;
    document.documentElement.lang = htmlLang;
  }, [locale]);

  const value = useMemo<I18nContextValue>(
    () => ({
      locale,
      setLocale,
      t: MESSAGES[locale],
    }),
    [locale, setLocale],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used inside I18nProvider');
  }
  return ctx;
}
