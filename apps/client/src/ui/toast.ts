import { play } from '../audio';

/** Всплывающая строка над навигацией: причины отказов и подтверждения действий. */
const TOAST_MS = 4000;

/** Успех, отказ или нейтральное сообщение: вид и звук различаются. */
export type ToastKind = 'ok' | 'error' | 'info';

let toast: HTMLElement | null = null;
let timer: number | null = null;

export function mountToast(root: HTMLElement): void {
  toast = document.createElement('div');
  toast.className = 'toast';
  toast.dataset.kind = 'info';
  toast.setAttribute('role', 'status');
  root.appendChild(toast);
}

export function showToast(message: string, kind: ToastKind = 'error'): void {
  if (!toast) return;
  toast.textContent = message;
  toast.dataset.kind = kind;
  toast.classList.add('open');
  if (kind !== 'info') play(kind === 'ok' ? 'ok' : 'error');
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(() => toast?.classList.remove('open'), TOAST_MS);
}
