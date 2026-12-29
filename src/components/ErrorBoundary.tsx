import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  friendlyMessage: string;
}

function parseFriendlyError(error: Error): string {
  try {
    const parsed = JSON.parse(error.message) as { error?: string };
    if (typeof parsed?.error === 'string') {
      if (parsed.error.toLowerCase().includes('permission')) {
        return 'Tu sesión no tiene permiso para completar esta acción en la sala. Vuelve a iniciar sesión o entra de nuevo.';
      }
      if (parsed.error.toLowerCase().includes('offline')) {
        return 'Sin conexión con el servidor en la nube. Revisa tu internet e inténtalo de nuevo.';
      }
    }
  } catch {
    // Plain error message
  }
  return 'Ocurrió un problema inesperado en la mesa. Puedes recargar para continuar.';
}

export class ErrorBoundary extends Component<
  ErrorBoundaryProps,
  ErrorBoundaryState
> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, friendlyMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      friendlyMessage: parseFriendlyError(error),
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('ErrorBoundary caught error:', error, info);
  }

  private handleReload = (): void => {
    window.location.reload();
  };

  render(): ReactNode {
    if (this.state.hasError) {
      return (
        <div className="fixed inset-0 bg-[#f4f1ea] flex items-center justify-center p-6">
          <div className="w-full max-w-md bg-[#faf8f4] border border-stone-900/12 rounded-2xl shadow-lg p-7 text-center">
            <h1 className="text-lg font-semibold text-stone-900">
              Algo salió mal en la sala
            </h1>
            <p className="mt-2 text-sm text-stone-600 leading-relaxed">
              {this.state.friendlyMessage}
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-6 inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-stone-900 text-stone-50 text-sm font-semibold hover:bg-stone-800 transition-colors cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              Recargar mesa
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
