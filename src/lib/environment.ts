import { invoke } from '@tauri-apps/api/core';
import { listen, type UnlistenFn } from '@tauri-apps/api/event';
import type {
  HealthReport,
  IdeaDocument,
  IdeaFileEventPayload,
  IdeaSnapshot,
  IdeaSnapshotMeta,
  IdeaSummary,
  IdeaWithHealth,
  LastModifiedBy,
  StateMachineConfig,
  WorkspaceInfo,
} from '../types';
import { analyzeMachineClient, summarizeHealthClient } from './analyzerClient';
import { countAllStates } from './stateTree';
import { buildSeedDocuments } from './templates';

export type RuntimeMode = 'tauri' | 'web';

export interface CreateIdeaPayload {
  id?: string;
  title: string;
  rawIdea: string;
  lastModifiedBy?: LastModifiedBy;
  machine: StateMachineConfig;
}

export interface UpdateIdeaPayload {
  title?: string;
  rawIdea?: string;
  lastModifiedBy?: LastModifiedBy;
  machine?: StateMachineConfig;
}

/**
 * Unified Storage, Static Analysis, Snapshot, and Live File-Event Adapter.
 * - Desktop (Tauri 2.0): delegates to Rust `crates/core` (fs2 locked ./ideas/*.json + notify events)
 * - Web (GitHub Pages): runs full-featured persistent localStorage engine seeded with 3 complex templates
 */
export interface EnvironmentAdapter {
  readonly mode: RuntimeMode;
  getWorkspaceInfo(): Promise<WorkspaceInfo>;
  listIdeas(): Promise<IdeaSummary[]>;
  getIdea(id: string): Promise<IdeaWithHealth>;
  createIdea(input: CreateIdeaPayload): Promise<IdeaWithHealth>;
  updateIdea(id: string, input: UpdateIdeaPayload): Promise<IdeaWithHealth>;
  deleteIdea(id: string): Promise<void>;
  analyzeMachine(machine: StateMachineConfig): Promise<HealthReport>;
  listSnapshots(id: string): Promise<IdeaSnapshotMeta[]>;
  getSnapshot(ideaId: string, snapshotId: string): Promise<IdeaSnapshot>;
  createSnapshot(id: string, reason: string): Promise<IdeaSnapshotMeta>;
  restoreSnapshot(ideaId: string, snapshotId: string): Promise<IdeaWithHealth>;
  subscribeFileChanges(onEvent: (payload: IdeaFileEventPayload) => void): Promise<UnlistenFn>;
  resetDemoTemplates?(): Promise<void>;
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

// ---------------------------------------------------------------------------
// 1. Tauri 2.0 Native Desktop Adapter (Rust crates/core + notify watcher)
// ---------------------------------------------------------------------------

class TauriAdapter implements EnvironmentAdapter {
  readonly mode: RuntimeMode = 'tauri';

  getWorkspaceInfo(): Promise<WorkspaceInfo> {
    return invoke<WorkspaceInfo>('get_workspace_info');
  }

  listIdeas(): Promise<IdeaSummary[]> {
    return invoke<IdeaSummary[]>('list_ideas');
  }

  getIdea(id: string): Promise<IdeaWithHealth> {
    return invoke<IdeaWithHealth>('get_idea', { id });
  }

  createIdea(input: CreateIdeaPayload): Promise<IdeaWithHealth> {
    return invoke<IdeaWithHealth>('create_idea', { input });
  }

  updateIdea(id: string, input: UpdateIdeaPayload): Promise<IdeaWithHealth> {
    return invoke<IdeaWithHealth>('update_idea', { id, input });
  }

  deleteIdea(id: string): Promise<void> {
    return invoke<void>('delete_idea', { id });
  }

  analyzeMachine(machine: StateMachineConfig): Promise<HealthReport> {
    return invoke<HealthReport>('analyze_machine', { machine });
  }

  listSnapshots(id: string): Promise<IdeaSnapshotMeta[]> {
    return invoke<IdeaSnapshotMeta[]>('list_snapshots', { id });
  }

  getSnapshot(ideaId: string, snapshotId: string): Promise<IdeaSnapshot> {
    return invoke<IdeaSnapshot>('get_snapshot', { ideaId, snapshotId });
  }

  createSnapshot(id: string, reason: string): Promise<IdeaSnapshotMeta> {
    return invoke<IdeaSnapshotMeta>('create_snapshot', { id, reason });
  }

  restoreSnapshot(ideaId: string, snapshotId: string): Promise<IdeaWithHealth> {
    return invoke<IdeaWithHealth>('restore_snapshot', { ideaId, snapshotId });
  }

  subscribeFileChanges(onEvent: (payload: IdeaFileEventPayload) => void): Promise<UnlistenFn> {
    return listen<IdeaFileEventPayload>('idea-file-changed', (event) => {
      onEvent(event.payload);
    });
  }
}

// ---------------------------------------------------------------------------
// 2. GitHub Pages Full-Featured Browser Adapter (localStorage + Snapshots)
// ---------------------------------------------------------------------------

const LS_DOCS_KEY = 'logicforge:v1:docs';
const LS_SNAPS_KEY = 'logicforge:v1:snapshots';

class BrowserLocalAdapter implements EnvironmentAdapter {
  readonly mode: RuntimeMode = 'web';

  private loadDocs(): Map<string, IdeaDocument> {
    try {
      const raw = localStorage.getItem(LS_DOCS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as IdeaDocument[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          return new Map(parsed.map((d) => [d.id, d]));
        }
      }
    } catch {
      // Fall back to fresh seed templates on corrupt storage
    }
    const seeded = buildSeedDocuments();
    const map = new Map(seeded.map((d) => [d.id, d]));
    this.saveDocs(map);
    return map;
  }

  private saveDocs(map: Map<string, IdeaDocument>): void {
    localStorage.setItem(LS_DOCS_KEY, JSON.stringify(Array.from(map.values())));
  }

  private loadAllSnapshots(): Record<string, IdeaSnapshot[]> {
    try {
      const raw = localStorage.getItem(LS_SNAPS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Record<string, IdeaSnapshot[]>;
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch {
      // Ignore corrupt snapshot storage
    }
    return {};
  }

  private saveAllSnapshots(all: Record<string, IdeaSnapshot[]>): void {
    localStorage.setItem(LS_SNAPS_KEY, JSON.stringify(all));
  }

  private pushSnapshot(doc: IdeaDocument, reason: string): IdeaSnapshotMeta {
    const all = this.loadAllSnapshots();
    const report = analyzeMachineClient(doc.machine);
    const now = new Date();
    const snapshotId = `snap-${now.toISOString().replace(/[-:.]/g, '')}-${Math.floor(Math.random() * 9000 + 1000)}`;
    const meta: IdeaSnapshotMeta = {
      snapshotId,
      ideaId: doc.id,
      capturedAt: now.toISOString(),
      lastModifiedBy: doc.lastModifiedBy,
      reason,
      stateCount: countAllStates(doc.machine),
      healthScore: report.score,
    };
    const list = all[doc.id] ?? [];
    list.unshift({ meta, document: structuredClone(doc) });
    all[doc.id] = list;
    this.saveAllSnapshots(all);
    return meta;
  }

  async getWorkspaceInfo(): Promise<WorkspaceInfo> {
    return {
      ideasDir: '~/.logicforge/ideas (浏览器本地持久化模式 · 下载桌面端解锁本机 MCP)',
      mcpBinaryHint: 'logicforge',
    };
  }

  async listIdeas(): Promise<IdeaSummary[]> {
    const docs = this.loadDocs();
    return Array.from(docs.values())
      .map((doc) => {
        const health = analyzeMachineClient(doc.machine);
        const collapsed = doc.rawIdea.replace(/\s+/g, ' ').trim();
        return {
          id: doc.id,
          title: doc.title,
          updatedAt: doc.updatedAt,
          lastModifiedBy: doc.lastModifiedBy,
          excerpt: collapsed.length > 110 ? `${collapsed.slice(0, 107)}...` : collapsed,
          stateCount: countAllStates(doc.machine),
          healthSummary: summarizeHealthClient(health),
        };
      })
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getIdea(id: string): Promise<IdeaWithHealth> {
    const docs = this.loadDocs();
    const doc = docs.get(id);
    if (!doc) throw new Error(`Idea "${id}" not found`);
    return {
      idea: structuredClone(doc),
      health: analyzeMachineClient(doc.machine),
    };
  }

  async createIdea(input: CreateIdeaPayload): Promise<IdeaWithHealth> {
    const docs = this.loadDocs();
    let id = input.id?.trim();
    if (!id) {
      let n = docs.size + 1;
      while (docs.has(`idea-${String(n).padStart(3, '0')}`)) n += 1;
      id = `idea-${String(n).padStart(3, '0')}`;
    }
    const doc: IdeaDocument = {
      id,
      title: input.title.trim(),
      rawIdea: input.rawIdea,
      updatedAt: new Date().toISOString(),
      lastModifiedBy: input.lastModifiedBy ?? 'user',
      machine: structuredClone(input.machine),
    };
    docs.set(id, doc);
    this.saveDocs(docs);
    return { idea: structuredClone(doc), health: analyzeMachineClient(doc.machine) };
  }

  async updateIdea(id: string, input: UpdateIdeaPayload): Promise<IdeaWithHealth> {
    const docs = this.loadDocs();
    const existing = docs.get(id);
    if (!existing) throw new Error(`Idea "${id}" not found`);

    // Auto-archive snapshot before update, matching Rust crates/core behavior
    this.pushSnapshot(existing, 'auto-before-update');

    const updated: IdeaDocument = {
      ...existing,
      title: input.title?.trim() ?? existing.title,
      rawIdea: input.rawIdea ?? existing.rawIdea,
      machine: input.machine ? structuredClone(input.machine) : existing.machine,
      lastModifiedBy: input.lastModifiedBy ?? 'user',
      updatedAt: new Date().toISOString(),
    };
    docs.set(id, updated);
    this.saveDocs(docs);
    return { idea: structuredClone(updated), health: analyzeMachineClient(updated.machine) };
  }

  async deleteIdea(id: string): Promise<void> {
    const docs = this.loadDocs();
    docs.delete(id);
    this.saveDocs(docs);
  }

  async analyzeMachine(machine: StateMachineConfig): Promise<HealthReport> {
    return analyzeMachineClient(machine);
  }

  async listSnapshots(id: string): Promise<IdeaSnapshotMeta[]> {
    const all = this.loadAllSnapshots();
    return (all[id] ?? []).map((s) => s.meta);
  }

  async getSnapshot(ideaId: string, snapshotId: string): Promise<IdeaSnapshot> {
    const all = this.loadAllSnapshots();
    const found = (all[ideaId] ?? []).find((s) => s.meta.snapshotId === snapshotId);
    if (!found) throw new Error(`Snapshot "${snapshotId}" not found`);
    return structuredClone(found);
  }

  async createSnapshot(id: string, reason: string): Promise<IdeaSnapshotMeta> {
    const docs = this.loadDocs();
    const doc = docs.get(id);
    if (!doc) throw new Error(`Idea "${id}" not found`);
    return this.pushSnapshot(doc, reason);
  }

  async restoreSnapshot(ideaId: string, snapshotId: string): Promise<IdeaWithHealth> {
    const snap = await this.getSnapshot(ideaId, snapshotId);
    const docs = this.loadDocs();
    const current = docs.get(ideaId);
    if (current) {
      this.pushSnapshot(current, 'auto-before-restore');
    }
    const restored: IdeaDocument = {
      ...structuredClone(snap.document),
      id: ideaId,
      updatedAt: new Date().toISOString(),
      lastModifiedBy: 'user',
    };
    docs.set(ideaId, restored);
    this.saveDocs(docs);
    return { idea: structuredClone(restored), health: analyzeMachineClient(restored.machine) };
  }

  async subscribeFileChanges(
    onEvent: (payload: IdeaFileEventPayload) => void,
  ): Promise<UnlistenFn> {
    // Sync across multiple browser tabs via native `storage` event!
    const handler = (e: StorageEvent) => {
      if (e.key === LS_DOCS_KEY) {
        onEvent({
          eventType: 'changed',
          ideaId: '',
          lastModifiedBy: 'user',
          timestamp: new Date().toISOString(),
        });
      }
    };
    window.addEventListener('storage', handler);
    return () => window.removeEventListener('storage', handler);
  }

  async resetDemoTemplates(): Promise<void> {
    const seeded = buildSeedDocuments();
    this.saveDocs(new Map(seeded.map((d) => [d.id, d])));
  }
}

export const envAdapter: EnvironmentAdapter = isTauriRuntime()
  ? new TauriAdapter()
  : new BrowserLocalAdapter();
