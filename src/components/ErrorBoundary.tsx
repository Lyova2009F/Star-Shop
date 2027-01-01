import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertCircle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let readable = 'Произошла непредвиденная ошибка. Попробуйте обновить экран.';
    if (error?.message) {
      if (error.message.includes('permission-denied') || error.message.includes('PERMISSION_DENIED')) {
        readable = 'Недостаточно прав для выполнения действия. Проверьте вход или обновите страницу.';
      }
    }
    return { hasError: true, message: readable };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info.componentStack);
  }

  handleReload = (): void => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="min-h-dvh w-full bg-[#090D16] text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-sm w-full rounded-3xl bg-[#1A2133]/85 border border-white/10 p-6 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-full bg-rose-500/15 border border-rose-400/25 flex items-center justify-center text-rose-300">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h1 className="font-display text-lg font-bold text-white">Что-то пошло не так</h1>
            <p className="text-sm text-slate-300">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="h-11 px-6 rounded-full bg-[#E5B94C] hover:bg-[#ECC766] text-slate-950 text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Обновить</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
