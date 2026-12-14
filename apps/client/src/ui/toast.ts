/** Всплывающая строка над навигацией: причины отказов и подтверждения действий. */
const TOAST_MS = 4000;

let toast: HTMLElement | null = null;
let timer: number | null = null;

export function mountToast(root: HTMLElement): void {
  toast = document.createElement('div');
  toast.className = 'toast';
  toast.setAttribute('role', 'status');
  root.appendChild(toast);
}

export function showToast(message: string): void {
  if (!toast) return;
  toast.textContent = message;
  toast.classList.add('open');
  if (timer !== null) window.clearTimeout(timer);
  timer = window.setTimeout(() => toast?.classList.remove('open'), TOAST_MS);
}
