import type { IdeaDocument, StateMachineConfig } from '../types';
import { normalizeTransitionList } from '../types';
import { collectStateIndex, effectiveNodeType } from './stateTree';

export interface MachineDiffItem {
  kind: 'added' | 'removed' | 'modified';
  path: string;
  detail: string;
}

/**
 * Computes a human-readable structural Diff between a baseline machine
 * (e.g., last saved or Claude MCP version) and the user's current edited machine.
 */
export function computeMachineDiff(
  baseline: StateMachineConfig,
  current: StateMachineConfig,
): MachineDiffItem[] {
  const items: MachineDiffItem[] = [];

  if (baseline.initial !== current.initial) {
    items.push({
      kind: 'modified',
      path: 'initial',
      detail: `初始状态由 "${baseline.initial}" 改为 "${current.initial}"`,
    });
  }

  const baseIdx = collectStateIndex(baseline);
  const currIdx = collectStateIndex(current);
  const baseStates = baseIdx.pathSet;
  const currStates = currIdx.pathSet;

  for (const id of currStates) {
    if (!baseStates.has(id)) {
      const node = currIdx.nodes.get(id)!.node;
      items.push({
        kind: 'added',
        path: `states.${id}`,
        detail: `新增状态 "${id}" (type=${effectiveNodeType(node)}, isAsync=${Boolean(node.meta?.isAsync)})`,
      });
    }
  }

  for (const id of baseStates) {
    if (!currStates.has(id)) {
      items.push({
        kind: 'removed',
        path: `states.${id}`,
        detail: `删除状态 "${id}"`,
      });
    }
  }

  for (const id of currStates) {
    if (!baseStates.has(id)) continue;
    const bNode = baseIdx.nodes.get(id)!.node;
    const cNode = currIdx.nodes.get(id)!.node;

    if (effectiveNodeType(bNode) !== effectiveNodeType(cNode)) {
      items.push({
        kind: 'modified',
        path: `states.${id}.type`,
        detail: `状态 "${id}" 类型由 "${effectiveNodeType(bNode)}" 改为 "${effectiveNodeType(cNode)}"`,
      });
    }

    if ((bNode.initial ?? '') !== (cNode.initial ?? '')) {
      items.push({
        kind: 'modified',
        path: `states.${id}.initial`,
        detail: `复合状态 "${id}" 初始子状态改为 "${cNode.initial ?? ''}"`,
      });
    }

    if (JSON.stringify(normalizeTransitionList(bNode.onDone)) !== JSON.stringify(normalizeTransitionList(cNode.onDone))) {
      const targets = normalizeTransitionList(cNode.onDone)
        .map((t) => `${t.target ?? id}${t.guard ? `[${t.guard}]` : ''}`)
        .join(' | ');
      items.push({
        kind: 'modified',
        path: `states.${id}.onDone`,
        detail: `状态 "${id}" onDone 汇聚转移更新为 -> ${targets || '(无)'}`,
      });
    }

    if (Boolean(bNode.meta?.isAsync) !== Boolean(cNode.meta?.isAsync)) {
      items.push({
        kind: 'modified',
        path: `states.${id}.meta.isAsync`,
        detail: `状态 "${id}" 异步标记改为 ${Boolean(cNode.meta?.isAsync)}`,
      });
    }

    if ((bNode.description ?? '') !== (cNode.description ?? '')) {
      items.push({
        kind: 'modified',
        path: `states.${id}.description`,
        detail: `状态 "${id}" 描述已更新`,
      });
    }

    if ((bNode.meta?.aiPrompt ?? '') !== (cNode.meta?.aiPrompt ?? '')) {
      const nextPrompt = cNode.meta?.aiPrompt?.trim();
      items.push({
        kind: nextPrompt ? 'modified' : 'removed',
        path: `states.${id}.meta.aiPrompt`,
        detail: nextPrompt
          ? `状态 "${id}" AI 提示词备注更新为: "${nextPrompt}"`
          : `清空了状态 "${id}" 的 AI 提示词备注`,
      });
    }

    // Compare `on` transitions
    const bEvents = new Set(Object.keys(bNode.on ?? {}));
    const cEvents = new Set(Object.keys(cNode.on ?? {}));

    for (const ev of cEvents) {
      if (!bEvents.has(ev)) {
        const targets = normalizeTransitionList(cNode.on?.[ev])
          .map((t) => `${t.target ?? id}${t.guard ? `[${t.guard}]` : ''}`)
          .join(' | ');
        items.push({
          kind: 'added',
          path: `states.${id}.on.${ev}`,
          detail: `在 "${id}" 新增事件 "${ev}" -> ${targets}`,
        });
      }
    }

    for (const ev of bEvents) {
      if (!cEvents.has(ev)) {
        items.push({
          kind: 'removed',
          path: `states.${id}.on.${ev}`,
          detail: `从 "${id}" 移除事件 "${ev}"`,
        });
      }
    }

    for (const ev of cEvents) {
      if (!bEvents.has(ev)) continue;
      const bStr = JSON.stringify(normalizeTransitionList(bNode.on?.[ev]));
      const cStr = JSON.stringify(normalizeTransitionList(cNode.on?.[ev]));
      if (bStr !== cStr) {
        const targets = normalizeTransitionList(cNode.on?.[ev])
          .map((t) => `${t.target ?? id}${t.guard ? `[${t.guard}]` : ''}`)
          .join(' | ');
        items.push({
          kind: 'modified',
          path: `states.${id}.on.${ev}`,
          detail: `修改 "${id}" 事件 "${ev}" 转移为 -> ${targets}`,
        });
      }
    }
  }

  return items;
}

export interface DiffFormatStrings {
  header: (id: string, title: string) => string;
  sectionDiff: string;
  sectionAiPrompts?: string;
  sectionJson: string;
  noChanges: string;
}

/**
 * Formats the Diff + node AI prompt notes + final JSON as a concise Markdown block ready to paste back into Codex / Claude.
 */
export function formatClaudeFeedbackMarkdown(
  idea: IdeaDocument,
  baseline: StateMachineConfig,
  current: StateMachineConfig,
  strings?: DiffFormatStrings,
): string {
  const diffs = computeMachineDiff(baseline, current);
  const diffSection =
    diffs.length === 0
      ? (strings?.noChanges ?? '- (No structural changes compared to baseline)')
      : diffs
          .map((d) => {
            const prefix = d.kind === 'added' ? '+' : d.kind === 'removed' ? '-' : '~';
            return `- \`[${prefix}]\` **${d.path}**: ${d.detail}`;
          })
          .join('\n');

  const currIndex = collectStateIndex(current);
  const promptEntries = currIndex.paths
    .map((stateId) => ({
      stateId,
      prompt: currIndex.nodes.get(stateId)?.node.meta?.aiPrompt?.trim() ?? '',
    }))
    .filter((entry) => entry.prompt.length > 0);

  const pendingQuestions = currIndex.paths.flatMap((stateId) =>
    (currIndex.nodes.get(stateId)?.node.meta?.aiQuestions ?? [])
      .filter((q) => q.status === 'pending')
      .map((q) => ({ stateId, id: q.id, question: q.question })),
  );

  const lines = [
    strings
      ? strings.header(idea.id, idea.title)
      : `I updated idea \`${idea.id}\` (${idea.title}) in **LogicForge**. Please review these changes and continue:`,
    '',
    strings?.sectionDiff ?? '### Manual Diff',
    diffSection,
  ];

  if (promptEntries.length > 0) {
    lines.push(
      '',
      strings?.sectionAiPrompts ?? '### Node AI Prompt Notes',
      ...promptEntries.map((e) => `- **\`${e.stateId}\`**: ${e.prompt}`),
    );
  }

  if (pendingQuestions.length > 0) {
    lines.push(
      '',
      '### Pending Node Questions (please answer via MCP `answer_node_question`)',
      ...pendingQuestions.map((q) => `- **\`${q.stateId}\`** (\`${q.id}\`): ${q.question}`),
    );
  }

  lines.push(
    '',
    strings?.sectionJson ?? '### Final State Machine JSON',
    '```json',
    JSON.stringify(current, null, 2),
    '```',
  );

  return lines.join('\n');
}
