export class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}
export async function api<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = sessionStorage.getItem('usnack-token');
  const r = await fetch('/api' + path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  let data: any;
  try {
    data = await r.json();
  } catch {
    throw new ApiError(r.status, 'El servicio no está disponible. Intenta nuevamente.');
  }
  if (!r.ok) {
    if (r.status === 401 && path != '/auth/login')
      window.dispatchEvent(new Event('session-expired'));
    const detail = data.detail ?? data.last_error ?? 'No se pudo completar la operación';
    throw new ApiError(
      r.status,
      Array.isArray(detail) ? detail.map((d: any) => d.msg).join('. ') : String(detail)
    );
  }
  return data;
}
export const send = (path: string, body: unknown, key?: string, method = 'POST') =>
  api(path, { method, headers: key ? { 'Idempotency-Key': key } : {}, body: JSON.stringify(body) });
export const money = (value: unknown) =>
  new Intl.NumberFormat('es-BO', {
    style: 'currency',
    currency: 'BOB',
    minimumFractionDigits: 2,
  }).format(Number(value ?? 0));
export const date = (value: string) =>
  new Intl.DateTimeFormat('es-BO', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'America/La_Paz',
  }).format(new Date(value));
export const qty = (value: unknown) =>
  new Intl.NumberFormat('es-BO', { maximumFractionDigits: 3 }).format(Number(value ?? 0));
export const short = (value: string) => value?.slice(0, 8).toUpperCase();
export async function download(dataset: string) {
  const r = await fetch(`/api/reports/export/${dataset}`, {
    headers: { Authorization: `Bearer ${sessionStorage.getItem('usnack-token')}` },
  });
  if (!r.ok) throw new Error('No se pudo descargar el reporte');
  const url = URL.createObjectURL(await r.blob());
  const a = document.createElement('a');
  a.href = url;
  a.download = `usnack-${dataset}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
