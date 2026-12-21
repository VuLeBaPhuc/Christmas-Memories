import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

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
    this.state = {
      hasError: false,
      message: '',
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Đã xảy ra sự cố khi kết nối dữ liệu.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Photobook ErrorBoundary caught:', error, info);
  }

  private getFriendlyMessage(raw: string): string {
    if (raw.includes('SUPABASE_NOT_CONFIGURED')) {
      return 'Ứng dụng chưa được cấu hình biến môi trường Supabase (VITE_SUPABASE_URL và VITE_SUPABASE_ANON_KEY).';
    }
    if (
      raw.includes('SCHEMA_NOT_MIGRATED') ||
      raw.includes('Could not find the table') ||
      raw.includes('schema cache')
    ) {
      return 'Cơ sở dữ liệu Supabase chưa chạy SQL migration khởi tạo các bảng photobook. Vui lòng chạy các file SQL trong thư mục supabase/migrations/.';
    }
    if (raw.includes('Quota exceeded')) {
      return 'Hạn mức đọc/ghi miễn phí của cơ sở dữ liệu đã tạm đạt giới hạn. Vui lòng thử lại sau.';
    }
    if (
      raw.includes('PERMISSION_DENIED') ||
      raw.includes('row-level security') ||
      raw.includes('42501') ||
      raw.includes('Missing or insufficient permissions')
    ) {
      return 'Thao tác chưa được cấp quyền trên Supabase. Vui lòng chạy SQL mở quyền công khai (Migration 005) và thử lại.';
    }
    if (raw.includes('NETWORK_ERROR') || raw.includes('Failed to fetch') || raw.includes('offline')) {
      return 'Không thể kết nối tới máy chủ Supabase. Vui lòng kiểm tra kết nối mạng và tải lại trang.';
    }
    return 'Ứng dụng vừa gặp lỗi kết nối dữ liệu. Vui lòng tải lại trang để tiếp tục.';
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen w-full bg-[#F3EBD9] text-[#1F1A17] flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl bg-white border border-[#DDD3C0] shadow-xl p-6 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#991B1B]/10 text-[#991B1B]">
              <AlertTriangle className="h-6 w-6" aria-hidden="true" />
            </div>
            <h1 className="mt-4 font-serif text-xl font-semibold text-[#1F1A17]">
              Không thể tải photobook
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-[#5C5147]">
              {this.getFriendlyMessage(this.state.message)}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-[#991B1B] px-5 py-2.5 text-xs font-medium text-white hover:bg-[#7F1D1D] transition-colors cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tải lại trang</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
