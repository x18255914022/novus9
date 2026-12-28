import { Component, type ErrorInfo, type ReactNode } from 'react';

interface ErrorBoundaryProps {
  children: ReactNode;
  /**
   * Ключ сброса: при его смене (переход на другой маршрут) состояние ошибки
   * сбрасывается. Без этого экран ошибки запирает пользователя до перезагрузки.
   */
  resetKey?: string;
}

interface ErrorBoundaryState {
  failed: boolean;
}

/**
 * Граница ошибок: падение одной страницы не гасит всё приложение.
 * Шапка с навигацией остаётся доступной, а на месте упавшей страницы —
 * понятный экран с кнопкой обновления.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { failed: false };
  }

  /** React помечает состояние ошибки до следующего рендера. */
  static getDerivedStateFromError(): ErrorBoundaryState {
    return { failed: true };
  }

  /** Причина падения уходит в консоль браузера: пользователю техника не нужна. */
  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Страница дашборда упала:', error, info.componentStack);
  }

  /**
   * Смена маршрута — это новый экран: прежняя ошибка к нему отношения не имеет,
   * и граница обязана отпустить пользователя на вкладку.
   */
  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (prevProps.resetKey === this.props.resetKey) return;
    if (this.state.failed) this.setState({ failed: false });
  }

  render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <section className="card">
        <h2>Что-то пошло не так</h2>
        <p className="muted">
          Страница не отрисовалась. Обновите страницу — данные дашборда при этом не теряются.
        </p>
        <button type="button" className="button" onClick={() => window.location.reload()}>
          Обновить страницу
        </button>
      </section>
    );
  }
}
