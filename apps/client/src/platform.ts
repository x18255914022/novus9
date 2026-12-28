declare global {
  interface Window {
    Telegram?: {
      WebApp?: {
        initData: string;
        ready(): void;
        expand(): void;
        HapticFeedback?: { impactOccurred(style: string): void };
      };
    };
  }
}

export interface Platform {
  kind: 'tg' | 'vk' | 'dev';
  initData?: string;
  vkParams?: string;
  devUid: string;
  ready(): void;
  haptic(): void;
}

const DEV_UID_KEY = 'novus-dev-uid';

function devUid(): string {
  let uid: string | null = null;
  try {
    uid = localStorage.getItem(DEV_UID_KEY);
  } catch {
    // Приватный режим или sandbox: localStorage недоступен — генерируем временный uid.
  }
  if (!uid) {
    uid = `dev-${Math.random().toString(36).slice(2, 10)}`;
    try {
      localStorage.setItem(DEV_UID_KEY, uid);
    } catch {
      // Сохранить некуда — uid живёт до перезагрузки страницы.
    }
  }
  return uid;
}

export function detect(): Platform {
  const query = new URLSearchParams(location.search);
  const tg = window.Telegram?.WebApp;
  const isVk = [...query.keys()].some((key) => key.startsWith('vk_'));
  if (tg?.initData) {
    return {
      kind: 'tg',
      initData: tg.initData,
      devUid: devUid(),
      ready: () => {
        tg.ready();
        tg.expand();
      },
      haptic: () => tg.HapticFeedback?.impactOccurred('light')
    };
  }
  if (isVk) {
    return { kind: 'vk', vkParams: location.search.slice(1), devUid: devUid(), ready: () => {}, haptic: () => {} };
  }
  return { kind: 'dev', devUid: devUid(), ready: () => {}, haptic: () => {} };
}
