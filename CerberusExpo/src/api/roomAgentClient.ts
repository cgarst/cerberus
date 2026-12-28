import { ensureLocalNetworkAccess } from '../../modules/local-network';
import {
  ApiErrorResponse,
  DesktopShortcut,
  GamesResponse,
  getBaseUrl,
  HealthResponse,
  OpenWindow,
  OsdMode,
  OsdResponse,
  PCConnectionConfig,
  ShortcutsResponse,
  SteamGame,
  TvCommand,
  TvInput,
  TvState,
  UpdateStatusResponse,
  WindowsResponse,
  WindowsUpdateStatus,
} from './models';
import type { Gamescope, PcConfig, PcDisplayControl, SetupOptions, TvPairing } from './setupModels';

export type RoomAgentErrorKind =
  | 'invalid_configuration'
  | 'invalid_response'
  | 'unauthorized'
  | 'password_not_set'
  | 'http_error'
  | 'unreachable';

/** What the service answers when it has no signed-in app to pass a request to. */
export const SIGNED_OUT_ERROR = 'Nobody is signed in on the PC.';

export class RoomAgentClientError extends Error {
  readonly kind: RoomAgentErrorKind;
  readonly statusCode?: number;

  constructor(kind: RoomAgentErrorKind, message: string, statusCode?: number) {
    super(message);
    this.name = 'RoomAgentClientError';
    this.kind = kind;
    this.statusCode = statusCode;
  }

  get isConnectivityError(): boolean {
    return this.kind === 'unreachable';
  }

  static invalidConfiguration(): RoomAgentClientError {
    return new RoomAgentClientError(
      'invalid_configuration',
      'Invalid PC host or port in Settings.'
    );
  }

  static invalidResponse(): RoomAgentClientError {
    return new RoomAgentClientError(
      'invalid_response',
      'Invalid response from CerberusService.'
    );
  }

  static unauthorized(message?: string): RoomAgentClientError {
    return new RoomAgentClientError(
      'unauthorized',
      message ?? 'Authentication required. Please sign in.',
      401
    );
  }

  static passwordNotSet(): RoomAgentClientError {
    return new RoomAgentClientError(
      'password_not_set',
      'No password is set on the PC. Set one in CerberusService Setup.',
      403
    );
  }

  static httpError(code: number, message: string): RoomAgentClientError {
    return new RoomAgentClientError(
      'http_error',
      message || `CerberusService returned HTTP ${code}`,
      code
    );
  }

  static unreachable(detail: string): RoomAgentClientError {
    return new RoomAgentClientError(
      'unreachable',
      `PC is unreachable: ${detail}`
    );
  }
}

export class RoomAgentClient {
  private readonly config: PCConnectionConfig;

  constructor(config: PCConnectionConfig) {
    this.config = config;
  }

  async login(password: string): Promise<{ enabled: boolean; token: string }> {
    const baseUrl = getBaseUrl(this.config);
    if (!baseUrl) {
      throw RoomAgentClientError.invalidConfiguration();
    }

    await ensureLocalNetworkAccess();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    let response: Response;
    try {
      response = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-cache',
        },
        body: JSON.stringify({ password }),
        cache: 'no-store',
        signal: controller.signal,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.name === 'AbortError'
            ? 'Request timed out after 5000ms'
            : err.message
          : String(err);
      throw RoomAgentClientError.unreachable(msg);
    } finally {
      clearTimeout(timer);
    }

    const rawText = await response.text();
    let parsed: { enabled?: boolean; token?: string; error?: string; retryAfterSeconds?: number } = {};
    try {
      if (rawText) parsed = JSON.parse(rawText);
    } catch {
      // Ignore parse failure
    }

    if (parsed.error === 'password_not_set') {
      throw RoomAgentClientError.passwordNotSet();
    }
    if (response.status === 401) {
      throw RoomAgentClientError.unauthorized('Incorrect password.');
    }
    if (response.status === 429) {
      const wait = parsed.retryAfterSeconds ? ` Try again in ${parsed.retryAfterSeconds}s.` : '';
      throw RoomAgentClientError.httpError(429, `Too many failed attempts.${wait}`);
    }
    if (!response.ok) {
      throw RoomAgentClientError.httpError(response.status, parsed.error ?? '');
    }

    return {
      enabled: Boolean(parsed.enabled),
      token: parsed.token ?? '',
    };
  }

  async fetchAuthStatus(timeoutMs = 3000): Promise<{ enabled: boolean }> {
    const resp = await this.request<{ enabled?: boolean }>(
      'GET',
      '/api/auth/status',
      undefined,
      timeoutMs
    );
    return { enabled: Boolean(resp?.enabled) };
  }

  async fetchHealth(timeoutMs = 2000): Promise<HealthResponse> {
    const health = await this.request<HealthResponse>(
      'GET',
      '/api/health',
      undefined,
      timeoutMs
    );
    // Older services let anyone in without a password. Don't use them that way.
    if (health?.authEnabled === false) {
      throw RoomAgentClientError.passwordNotSet();
    }
    return health;
  }

  async fetchUpdateStatus(timeoutMs = 3000): Promise<UpdateStatusResponse> {
    return this.request<UpdateStatusResponse>('GET', '/api/update', undefined, timeoutMs);
  }

  async checkForUpdates(timeoutMs = 15000): Promise<UpdateStatusResponse> {
    return this.request<UpdateStatusResponse>('POST', '/api/update/check', undefined, timeoutMs);
  }

  async installUpdate(timeoutMs = 10000): Promise<void> {
    await this.request<unknown>('POST', '/api/update/install', undefined, timeoutMs);
  }

  async switchMode(profileId: string): Promise<void> {
    const path = `/api/mode/${encodeURIComponent(profileId)}`;
    await this.request<unknown>('POST', path, undefined, 25000);
  }

  async cancelPendingSwitch(): Promise<void> {
    await this.request<unknown>('POST', '/api/mode/cancel-pending', undefined, 5000);
  }

  async stopStreaming(targetMode: string): Promise<void> {
    await this.request<unknown>('POST', '/api/streaming/stop', { targetMode }, 25000);
  }

  async setOsdMode(mode: OsdMode): Promise<OsdResponse> {
    return this.request<OsdResponse>(
      'POST',
      '/api/osd',
      { mode },
      5000
    );
  }

  async fetchWindowsUpdate(): Promise<WindowsUpdateStatus> {
    return this.request<WindowsUpdateStatus>('GET', '/api/windows-update', undefined, 10000);
  }

  async checkWindowsUpdate(): Promise<void> {
    await this.request<unknown>('POST', '/api/windows-update/check', undefined, 5000);
  }

  async installWindowsUpdates(): Promise<void> {
    await this.request<unknown>('POST', '/api/windows-update/install', undefined, 5000);
  }

  async restartPC(): Promise<void> {
    await this.request<unknown>('POST', '/api/restart', undefined, 5000);
  }

  async fetchTvState(id: string): Promise<TvState> {
    return this.request<TvState>('GET', `/api/displays/${encodeURIComponent(id)}`, undefined, 10000);
  }

  async fetchTvInputs(id: string): Promise<TvInput[]> {
    const data = await this.request<{ inputs: TvInput[] }>(
      'GET',
      `/api/displays/${encodeURIComponent(id)}/inputs`,
      undefined,
      10000
    );
    return data.inputs;
  }

  async sendTvCommand(id: string, command: TvCommand): Promise<void> {
    const { action, ...body } = command;
    await this.request<unknown>('POST', `/api/displays/${encodeURIComponent(id)}/${action}`, body, 10000);
  }

  async broadcast(message: string, seconds: number): Promise<void> {
    await this.request<unknown>('POST', '/api/broadcast', { message, seconds }, 5000);
  }

  async freezeGame(): Promise<void> {
    await this.request<unknown>('POST', '/api/game/freeze', undefined, 8000);
  }

  async resumeGame(): Promise<void> {
    await this.request<unknown>('POST', '/api/game/resume', undefined, 8000);
  }

  async lockPC(): Promise<void> {
    await this.request<unknown>('POST', '/api/lock', undefined, 5000);
  }

  async sleepPC(): Promise<void> {
    await this.request<unknown>('POST', '/api/sleep', undefined, 5000);
  }

  async shutdownPC(): Promise<void> {
    await this.request<unknown>('POST', '/api/shutdown', undefined, 5000);
  }

  async fetchShortcuts(): Promise<DesktopShortcut[]> {
    const resp = await this.request<ShortcutsResponse>(
      'GET',
      '/api/shortcuts',
      undefined,
      4000
    );
    return resp.shortcuts ?? [];
  }

  async launchShortcut(path: string): Promise<void> {
    await this.request<unknown>(
      'POST',
      '/api/shortcuts/launch',
      { path },
      5000
    );
  }

  async fetchGames(): Promise<SteamGame[]> {
    // Reading a large library off a slow disk takes longer than the other lists.
    const resp = await this.request<GamesResponse>('GET', '/api/games', undefined, 10000);
    return resp.games ?? [];
  }

  async launchGame(id: string): Promise<void> {
    await this.request<unknown>('POST', `/api/games/${encodeURIComponent(id)}/launch`, undefined, 5000);
  }

  async fetchWindows(): Promise<OpenWindow[]> {
    const resp = await this.request<WindowsResponse>(
      'GET',
      '/api/windows',
      undefined,
      4000
    );
    return resp.windows ?? [];
  }

  async focusWindow(hwnd: number): Promise<void> {
    await this.request<unknown>(
      'POST',
      '/api/windows/focus',
      { hwnd },
      5000
    );
  }

  async closeWindow(hwnd: number): Promise<void> {
    await this.request<unknown>(
      'POST',
      '/api/windows/close',
      { hwnd },
      5000
    );
  }

  async closeAllWindows(): Promise<void> {
    await this.request<unknown>(
      'POST',
      '/api/windows/close',
      { all: true },
      5000
    );
  }

  async openTaskView(): Promise<void> {
    await this.request<unknown>('POST', '/api/windows/task-view', {}, 5000);
  }

  async fetchConfig(): Promise<PcConfig> {
    return this.request<PcConfig>('GET', '/api/config');
  }

  async saveConfig(config: PcConfig): Promise<void> {
    await this.request<unknown>('POST', '/api/config', config, 15000);
  }

  async fetchSetupOptions(): Promise<SetupOptions> {
    return this.request<SetupOptions>('GET', '/api/setup', undefined, 15000);
  }

  /** Resolves to what happened, including anything left to do on the PC. */
  async setNestedDesktop(install: boolean): Promise<string> {
    const result = await this.request<{ message: string }>('POST', '/api/setup/nested-desktop', { install }, 60000);
    return result.message;
  }

  async setGamescope(use: Gamescope): Promise<string> {
    const result = await this.request<{ message: string }>('POST', '/api/setup/gamescope', { use }, 30000);
    return result.message;
  }

  /** Waits for someone to accept the prompt on the TV. */
  async connectLighting(id: string): Promise<void> {
    await this.request<unknown>('POST', '/api/setup/lighting/connect', { id }, 30000);
  }

  async pairTv(display: PcDisplayControl): Promise<TvPairing> {
    return this.request<TvPairing>('POST', '/api/setup/tv/pair', { display }, 65000);
  }

  async testTv(display: PcDisplayControl, on: boolean): Promise<void> {
    await this.request<unknown>('POST', '/api/setup/tv/test', { display, on }, 65000);
  }

  /** Signs out every other device and returns this one's new token. */
  async changePassword(currentPassword: string, newPassword: string): Promise<string> {
    const result = await this.request<{ token: string }>('POST', '/api/auth/password', {
      currentPassword,
      newPassword,
    });
    return result.token;
  }

  async revokeDevices(): Promise<string> {
    const result = await this.request<{ token: string }>('POST', '/api/auth/revoke', {});
    return result.token;
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    timeoutMs = 5000
  ): Promise<T> {
    const baseUrl = getBaseUrl(this.config);
    if (!baseUrl) {
      throw RoomAgentClientError.invalidConfiguration();
    }

    const url = `${baseUrl}${path}`;
    const headers: Record<string, string> = {
      'Cache-Control': 'no-cache',
    };

    const token = this.config.bearerToken.trim();
    if (token.length > 0) {
      headers.Authorization = `Bearer ${token}`;
    }

    let encodedBody: string | undefined;
    if (method === 'POST' && body !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      encodedBody = JSON.stringify(body);
    }

    await ensureLocalNetworkAccess();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    // The timeout covers the body too: a response that stalls after its headers
    // would otherwise never settle, and pollers wait for each request to finish.
    let response: Response;
    let rawText = '';
    try {
      response = await fetch(url, {
        method,
        headers,
        body: encodedBody,
        cache: 'no-store',
        signal: controller.signal,
      });
      if (response.status !== 401) rawText = await response.text();
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.name === 'AbortError'
            ? `Request timed out after ${timeoutMs}ms`
            : err.message
          : String(err);
      throw RoomAgentClientError.unreachable(msg);
    } finally {
      clearTimeout(timer);
    }

    if (response.status === 401) {
      throw RoomAgentClientError.unauthorized();
    }

    if (!response.ok) {
      let apiErrMsg = '';
      try {
        const parsed = JSON.parse(rawText) as ApiErrorResponse;
        apiErrMsg = parsed.error ?? '';
      } catch {
        // Ignore parse failure on error body
      }
      if (apiErrMsg === 'password_not_set') {
        throw RoomAgentClientError.passwordNotSet();
      }
      throw RoomAgentClientError.httpError(response.status, apiErrMsg);
    }

    if (!rawText) {
      return undefined as T;
    }

    try {
      return JSON.parse(rawText) as T;
    } catch {
      throw RoomAgentClientError.invalidResponse();
    }
  }
}
