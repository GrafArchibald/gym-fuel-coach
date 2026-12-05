import type { AppState } from '../types';

export interface CloudSyncConfig {
  enabled: boolean;
  gistId: string;
  token: string;
  lastSyncedAt?: string;
}

const GIST_FILENAME = 'unit88_state.json';

export async function pushStateToGist(
  config: CloudSyncConfig,
  state: AppState
): Promise<{ ok: boolean; gistId?: string; error?: string }> {
  if (!config.token.trim()) {
    return { ok: false, error: 'TOKEN FEHLT' };
  }
  // Never store the GitHub token inside the synced payload
  const sanitized: AppState = {
    ...state,
    cloudSync: { ...state.cloudSync, token: '' },
  };
  const payload = {
    description: 'UNIT-88 Tactical State Backup',
    public: false,
    files: {
      [GIST_FILENAME]: {
        content: JSON.stringify(sanitized, null, 2),
      },
    },
  };

  try {
    const isUpdate = Boolean(config.gistId.trim());
    const url = isUpdate
      ? `https://api.github.com/gists/${encodeURIComponent(config.gistId.trim())}`
      : 'https://api.github.com/gists';
    const res = await fetch(url, {
      method: isUpdate ? 'PATCH' : 'POST',
      headers: {
        Authorization: `Bearer ${config.token.trim()}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { id?: string; message?: string };
    if (!res.ok) {
      return { ok: false, error: data.message || `HTTP ${res.status}` };
    }
    return { ok: true, gistId: data.id || config.gistId };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}

export async function pullStateFromGist(
  config: CloudSyncConfig
): Promise<{ ok: boolean; state?: Partial<AppState>; error?: string }> {
  if (!config.token.trim() || !config.gistId.trim()) {
    return { ok: false, error: 'GIST-ID UND TOKEN ERFORDERLICH' };
  }
  try {
    const res = await fetch(
      `https://api.github.com/gists/${encodeURIComponent(config.gistId.trim())}`,
      {
        headers: {
          Authorization: `Bearer ${config.token.trim()}`,
          Accept: 'application/vnd.github+json',
        },
      }
    );
    const data = (await res.json()) as {
      files?: Record<string, { content?: string }>;
      message?: string;
    };
    if (!res.ok) {
      return { ok: false, error: data.message || `HTTP ${res.status}` };
    }
    const raw = data.files?.[GIST_FILENAME]?.content;
    if (!raw) {
      return { ok: false, error: 'KEINE BACKUP-DATEI IM GIST GEFUNDEN' };
    }
    const parsed = JSON.parse(raw) as Partial<AppState>;
    return { ok: true, state: parsed };
  } catch (err) {
    return { ok: false, error: String(err) };
  }
}
