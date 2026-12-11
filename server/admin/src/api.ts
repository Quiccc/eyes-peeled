const TOKEN_KEY = 'wordhunt-admin-token';

/**
 * The session token from POST /admin/session (not ADMIN_TOKEN itself) lives in sessionStorage: gone
 * when the tab closes, and the server ends it on sign-out or after 12 hours.
 */
export const token = {
  get(): string | null {
    try {
      return sessionStorage.getItem(TOKEN_KEY);
    } catch {
      return null;
    }
  },
  set(value: string) {
    try {
      sessionStorage.setItem(TOKEN_KEY, value);
    } catch {
      /* private mode: the token just won't survive a reload */
    }
  },
  clear() {
    try {
      sessionStorage.removeItem(TOKEN_KEY);
    } catch {
      /* ignore */
    }
  },
};

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

/** Fired after any change the admin made (not reads), so the sidebar's counts can refresh. */
export const CHANGED_EVENT = 'admin-data-changed';

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const result = await send<T>(method, path, body);
  if (method !== 'GET' && !path.startsWith('/admin/session')) window.dispatchEvent(new Event(CHANGED_EVENT));
  return result;
}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: {
        Authorization: `Bearer ${token.get() ?? ''}`,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'network', "Can't reach the server. Is it running?");
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
  if (!res.ok) {
    throw new ApiError(res.status, data?.code ?? 'error', data?.message ?? `Request failed (${res.status}).`);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
};

/**
 * Sign in with ADMIN_TOKEN and, when the server has an authenticator set up, its current code.
 * False when either is wrong (the server answers 404, so the admin API stays hidden).
 */
export async function signIn(adminToken: string, code: string): Promise<boolean> {
  token.clear();
  try {
    const session = await api.post<{ sessionToken: string }>('/admin/session', {
      token: adminToken,
      ...(code ? { code } : {}),
    });
    token.set(session.sessionToken);
    return true;
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return false;
    throw e;
  }
}

/** End the session on the server too, so the token can't be used even if it was copied. */
export async function signOut(): Promise<void> {
  try {
    if (token.get()) await api.post('/admin/session/end');
  } catch {
    /* already ended or offline: forgetting it locally is what matters */
  } finally {
    token.clear();
  }
}

/** True if the session works. Admin routes answer 404 to a wrong token, so the API stays hidden. */
export async function checkToken(): Promise<boolean> {
  try {
    await api.get('/admin/check');
    return true;
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 401)) return false;
    throw e;
  }
}
