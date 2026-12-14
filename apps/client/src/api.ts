let token = '';

export function setToken(value: string): void {
  token = value;
}

/** Ошибка ответа сервера: статус и разобранное тело (например, allowed при 429). */
export class ApiError extends Error {
  constructor(readonly status: number, readonly data: any) {
    super(data?.error ?? `http ${status}`);
  }
}

export async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  const response = await fetch(path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ApiError(response.status, data);
  return data as T;
}
