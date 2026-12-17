import { invoke } from '@tauri-apps/api/core';
import type { StateMachineConfig } from '../types';
import { BRAND } from './brand';
import type { RuntimeMode } from './environment';

export interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size?: number;
}

interface GitHubLatestRelease {
  tag_name?: string;
  name?: string;
  html_url?: string;
  published_at?: string;
  body?: string;
  assets?: ReleaseAsset[];
}

export interface UpdateInfo {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  releaseUrl: string;
  publishedAt?: string;
  releaseNotes: string;
  assetName: string;
  downloadUrl: string;
  canInPlaceRestart: boolean;
  hasUpdate: boolean;
}

export interface InstallUpdateResult {
  status: 'restarting' | 'opened_installer' | 'opened_release_page' | 'reloading';
  message: string;
}

export interface PendingSessionSnapshot {
  savedAt: string;
  fromVersion?: string;
  activeIdeaId: string | null;
  view: 'studio' | 'overview';
  rightTab: 'json' | 'simulate' | 'history' | 'codegen';
  leftPanelOpen: boolean;
  rightPanelOpen: boolean;
  dirtyDraft?: {
    id: string;
    title: string;
    rawIdea: string;
    machine: StateMachineConfig;
  };
}

const SESSION_RESTORE_KEY = 'logicforge:session-restore-v1';
const LAST_SESSION_KEY = 'logicforge:last-session-v1';
const SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const LATEST_RELEASE_API = 'https://api.github.com/repos/lyuns/logicforge/releases/latest';

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '').split('-')[0] ?? raw.trim();
}

/**
 * Returns > 0 if `a > b`, < 0 if `a < b`, 0 if equal.
 */
export function compareSemver(a: string, b: string): number {
  const pa = normalizeVersion(a)
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const pb = normalizeVersion(b)
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] ?? 0;
    const vb = pb[i] ?? 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

function detectPlatformKind(): 'macos' | 'windows' | 'linux' {
  if (typeof navigator === 'undefined') return 'macos';
  const ua = `${navigator.platform ?? ''} ${navigator.userAgent ?? ''}`.toLowerCase();
  if (ua.includes('mac')) return 'macos';
  if (ua.includes('win')) return 'windows';
  return 'linux';
}

function selectPlatformAsset(assets: ReleaseAsset[]): {
  assetName: string;
  downloadUrl: string;
  canInPlaceRestart: boolean;
} {
  const platform = detectPlatformKind();
  const nonCli = assets.filter((a) => !a.name.startsWith('logicforge-cli-'));

  if (platform === 'macos') {
    const appTar =
      nonCli.find((a) => a.name.endsWith('.app.tar.gz') && a.name.includes('universal')) ??
      nonCli.find((a) => a.name.endsWith('.app.tar.gz'));
    if (appTar) {
      return {
        assetName: appTar.name,
        downloadUrl: appTar.browser_download_url,
        canInPlaceRestart: true,
      };
    }
    const dmg = nonCli.find((a) => a.name.endsWith('.dmg'));
    if (dmg) {
      return {
        assetName: dmg.name,
        downloadUrl: dmg.browser_download_url,
        canInPlaceRestart: false,
      };
    }
  } else if (platform === 'windows') {
    const exe =
      nonCli.find((a) => a.name.endsWith('-setup.exe')) ??
      nonCli.find((a) => a.name.endsWith('.msi')) ??
      nonCli.find((a) => a.name.endsWith('.exe'));
    if (exe) {
      return {
        assetName: exe.name,
        downloadUrl: exe.browser_download_url,
        canInPlaceRestart: false,
      };
    }
  } else {
    const linuxPkg =
      nonCli.find((a) => a.name.endsWith('.AppImage')) ??
      nonCli.find((a) => a.name.endsWith('.deb'));
    if (linuxPkg) {
      return {
        assetName: linuxPkg.name,
        downloadUrl: linuxPkg.browser_download_url,
        canInPlaceRestart: false,
      };
    }
  }

  return {
    assetName: '',
    downloadUrl: '',
    canInPlaceRestart: false,
  };
}

export async function checkForUpdates(
  currentVersion: string = BRAND.version,
): Promise<UpdateInfo | null> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(LATEST_RELEASE_API, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = (await res.json()) as GitHubLatestRelease;
    const tagName = data.tag_name?.trim();
    if (!tagName) return null;

    const latestVersion = normalizeVersion(tagName);
    const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;
    const picked = selectPlatformAsset(Array.isArray(data.assets) ? data.assets : []);

    return {
      currentVersion,
      latestVersion,
      tagName,
      releaseUrl: data.html_url || BRAND.githubReleasesUrl,
      publishedAt: data.published_at,
      releaseNotes: (data.body ?? '').trim(),
      assetName: picked.assetName,
      downloadUrl: picked.downloadUrl,
      canInPlaceRestart: picked.canInPlaceRestart,
      hasUpdate,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

export function savePendingUpdateSession(snapshot: PendingSessionSnapshot): void {
  try {
    localStorage.setItem(SESSION_RESTORE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export function saveContinuousSession(snapshot: PendingSessionSnapshot): void {
  try {
    localStorage.setItem(LAST_SESSION_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadInitialSessionSnapshot(): {
  snapshot: PendingSessionSnapshot;
  isFromUpdateRestart: boolean;
} | null {
  try {
    const explicitRaw = localStorage.getItem(SESSION_RESTORE_KEY);
    if (explicitRaw) {
      localStorage.removeItem(SESSION_RESTORE_KEY);
      const parsed = JSON.parse(explicitRaw) as PendingSessionSnapshot;
      const age = Date.now() - Date.parse(parsed.savedAt || '');
      if (Number.isFinite(age) && age <= SESSION_MAX_AGE_MS) {
        return { snapshot: parsed, isFromUpdateRestart: true };
      }
    }
    const lastRaw = localStorage.getItem(LAST_SESSION_KEY);
    if (lastRaw) {
      const parsed = JSON.parse(lastRaw) as PendingSessionSnapshot;
      const age = Date.now() - Date.parse(parsed.savedAt || '');
      if (Number.isFinite(age) && age <= SESSION_MAX_AGE_MS) {
        return { snapshot: parsed, isFromUpdateRestart: false };
      }
    }
  } catch {
    // Ignore corrupt snapshot
  }
  return null;
}

export async function installAndRestartUpdate(
  update: UpdateInfo,
  mode: RuntimeMode,
): Promise<InstallUpdateResult> {
  if (mode === 'tauri') {
    return invoke<InstallUpdateResult>('install_desktop_update', {
      downloadUrl: update.downloadUrl,
      assetName: update.assetName,
      releaseUrl: update.releaseUrl,
    });
  }

  // Web Studio (GitHub Pages): reload cleanly to fetch the latest deployed bundle while preserving local session
  setTimeout(() => {
    window.location.reload();
  }, 180);
  return {
    status: 'reloading',
    message: 'Reloading Web Studio with latest release...',
  };
}
