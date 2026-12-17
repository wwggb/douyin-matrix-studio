import type {
  AccountRecord,
  CreateAccountInput,
  CreatePublishTaskInput,
  InteractionKind,
  InteractionRecord,
  McpAuditLog,
  OverviewSummary,
  PublishTaskRecord,
  RealtimeEvent,
} from '@douyin-matrix/shared';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export const api = {
  getOverview: () => request<{ summary: OverviewSummary; accounts: AccountRecord[] }>('/api/overview'),
  listEgoProfiles: () =>
    request<{ profiles: Array<{ id: string; name: string; isDefault: boolean }> }>('/api/ego/profiles'),
  createAccount: (input: CreateAccountInput) =>
    request<{ account: AccountRecord }>('/api/accounts', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  updateAccount: (id: string, patch: Partial<AccountRecord>) =>
    request<{ account: AccountRecord }>(`/api/accounts/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteAccount: (id: string) =>
    request<{ ok: boolean }>(`/api/accounts/${id}`, { method: 'DELETE' }),
  listTrashAccounts: () => request<{ accounts: AccountRecord[] }>('/api/accounts/trash'),
  restoreAccount: (id: string) =>
    request<{ account: AccountRecord }>(`/api/accounts/${id}/restore`, { method: 'POST' }),
  permanentDeleteAccount: (id: string) =>
    request<{ ok: boolean }>(`/api/accounts/${id}/permanent`, { method: 'DELETE' }),
  openSpace: (id: string) =>
    request<{ account: AccountRecord }>(`/api/accounts/${id}/space/open`, { method: 'POST' }),
  openDouyinSite: (id: string) =>
    request<{ account: AccountRecord }>(`/api/accounts/${id}/space/open-douyin`, { method: 'POST' }),
  closeSpace: (id: string) =>
    request<{ account: AccountRecord }>(`/api/accounts/${id}/space/close`, { method: 'POST' }),
  startQrLogin: (id: string) =>
    request<{
      status: {
        accountId: string;
        state: 'loading' | 'ready' | 'scanned' | 'succeeded' | 'failed' | 'cancelled';
        qrImageBase64: string | null;
        message: string;
        account?: AccountRecord | null;
      };
    }>(`/api/accounts/${id}/qr-login/start`, { method: 'POST' }),
  getQrLoginStatus: (id: string) =>
    request<{
      status: {
        accountId: string;
        state: 'loading' | 'ready' | 'scanned' | 'succeeded' | 'failed' | 'cancelled';
        qrImageBase64: string | null;
        message: string;
        account?: AccountRecord | null;
      };
    }>(`/api/accounts/${id}/qr-login/status`),
  cancelQrLogin: (id: string) =>
    request<{ ok: boolean }>(`/api/accounts/${id}/qr-login/cancel`, { method: 'POST' }),
  syncAccount: (id: string) =>
    request<{ ok: boolean; message: string }>(`/api/accounts/${id}/sync`, { method: 'POST' }),
  syncAll: () => request<{ ok: boolean; message: string }>('/api/sync/all', { method: 'POST' }),
  getAutoSyncSetting: () => request<{ intervalMinutes: number }>('/api/settings/auto-sync'),
  setAutoSyncSetting: (intervalMinutes: number) =>
    request<{ ok: boolean; intervalMinutes: number }>('/api/settings/auto-sync', {
      method: 'POST',
      body: JSON.stringify({ intervalMinutes }),
    }),
  importFromUpstream: (url?: string) =>
    request<{ ok: boolean; importedAccounts: number; importedDailyPoints: number; source: string }>(
      '/api/import/upstream',
      { method: 'POST', body: JSON.stringify({ url }) }
    ),
  bindMcpSession: (id: string) =>
    request<{ account: AccountRecord }>(`/api/accounts/${id}/mcp-session/bind`, { method: 'POST' }),
  unbindMcpSession: (id: string) =>
    request<{ account: AccountRecord }>(`/api/accounts/${id}/mcp-session/unbind`, { method: 'POST' }),
  listTasks: (accountId?: string) =>
    request<{ tasks: PublishTaskRecord[] }>(
      accountId ? `/api/tasks?accountId=${encodeURIComponent(accountId)}` : '/api/tasks'
    ),
  createTask: (input: CreatePublishTaskInput & { executeNow?: boolean }) =>
    request<{ task: PublishTaskRecord }>('/api/tasks', {
      method: 'POST',
      body: JSON.stringify(input),
    }),
  uploadMedia: async (files: File[]) => {
    const form = new FormData();
    for (const file of files) {
      form.append('files', file);
    }
    const res = await fetch('/api/media/upload', { method: 'POST', body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `上传失败 (${res.status})`);
    return data as {
      files: Array<{ name: string; path: string; size: number; type: string }>;
    };
  },
  runTask: (id: string) => request<{ ok: boolean }>(`/api/tasks/${id}/run`, { method: 'POST' }),
  publishDraftNow: (id: string, headless?: boolean) =>
    request<{ ok: boolean; task: PublishTaskRecord }>(`/api/tasks/${id}/publish-now`, {
      method: 'POST',
      body: JSON.stringify({ headless }),
    }),
  cancelTask: (id: string) =>
    request<{ task: PublishTaskRecord }>(`/api/tasks/${id}/cancel`, { method: 'POST' }),
  deleteTask: (id: string) =>
    request<{ ok: boolean }>(`/api/tasks/${id}`, { method: 'DELETE' }),
  listMcpLogs: () => request<{ logs: McpAuditLog[] }>('/api/mcp/logs'),
  listInteractions: (params?: { accountId?: string; kind?: InteractionKind; unreadOnly?: boolean }) => {
    const qs = new URLSearchParams();
    if (params?.accountId) qs.set('accountId', params.accountId);
    if (params?.kind) qs.set('kind', params.kind);
    if (params?.unreadOnly) qs.set('unreadOnly', 'true');
    const q = qs.toString();
    return request<{ interactions: InteractionRecord[] }>(
      q ? `/api/interactions?${q}` : '/api/interactions'
    );
  },
  syncInteractions: (accountId?: string) =>
    request<{ ok: boolean; message: string }>('/api/interactions/sync', {
      method: 'POST',
      body: JSON.stringify({ accountId }),
    }),
  markInteractionRead: (id: string) =>
    request<{ interaction: InteractionRecord }>(`/api/interactions/${id}/read`, { method: 'POST' }),
  replyInteraction: (id: string, replyText: string) =>
    request<{ ok: boolean; summary: string }>(`/api/interactions/${id}/reply`, {
      method: 'POST',
      body: JSON.stringify({ replyText, headless: true }),
    }),
  getCliStatus: (accountId?: string) =>
    request<{
      status: {
        accountId: string;
        installed: boolean;
        binaryPath: string | null;
        version: string | null;
        loggedIn: boolean;
        credentialStatus: string;
        expiresAt: string | null;
      };
    }>(accountId ? `/api/cli/status?accountId=${encodeURIComponent(accountId)}` : '/api/cli/status'),
  beginCliLogin: (accountId?: string, force = false) =>
    request<{
      result: {
        accountId: string;
        status: 'success' | 'pending' | 'failed';
        newlyInstalled: boolean;
        qrImageBase64: string | null;
        qrImagePath: string | null;
        verificationUrl: string | null;
        expiresAt: string | null;
        retryAfterSeconds: number;
        message: string;
      };
    }>('/api/cli/login/begin', { method: 'POST', body: JSON.stringify({ accountId, force }) }),
  completeCliLogin: (accountId?: string) =>
    request<{ result: { status: 'success' | 'pending' | 'failed'; message: string } }>(
      '/api/cli/login/complete',
      { method: 'POST', body: JSON.stringify({ accountId }) }
    ),
  logoutCli: (accountId?: string) =>
    request<{ ok: boolean }>('/api/cli/logout', {
      method: 'POST',
      body: JSON.stringify({ accountId }),
    }),
  extractVideoText: (videoInput: string, accountId?: string) =>
    request<{
      result: {
        itemId: string;
        text: string;
        ok: boolean;
      };
    }>('/api/cli/video/text', {
      method: 'POST',
      body: JSON.stringify({ videoInput, accountId }),
    }),
  getMcpConfig: () =>
    request<{
      httpUrl: string;
      stdioCommand: string;
      stdioArgs: string[];
      boundSessions: Array<{
        accountId: string;
        accountName: string;
        sessionToken: string;
        scopedUrl: string;
      }>;
    }>('/api/mcp/config'),
};

export function subscribeRealtime(onEvent: (event: RealtimeEvent) => void): () => void {
  const es = new EventSource('/api/events');
  es.onmessage = (e) => {
    try {
      const parsed = JSON.parse(e.data) as RealtimeEvent;
      onEvent(parsed);
    } catch {
      // ignore malformed
    }
  };
  return () => es.close();
}
