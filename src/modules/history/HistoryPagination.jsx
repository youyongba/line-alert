import { ChevronLeft, ChevronRight } from 'lucide-react';
import { HISTORY_PAGE_SIZE } from './useHistoryData.js';

export function HistoryPagination({ page, total, totalPages, onPageChange }) {
  if (total <= HISTORY_PAGE_SIZE) return null;

  return (
    <div className="flex items-center justify-between text-xs text-[#9AA4B2]">
      <span className="font-mono tabular-nums">
        第 {page} / {totalPages} 页
      </span>
      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
          className="h-8 px-3 rounded bg-[#12161C] border border-white/[0.1] hover:bg-[#181D25] disabled:opacity-40 inline-flex items-center gap-1 text-[#EAECEF]"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>上一页</span>
        </button>
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, page + 1))}
          className="h-8 px-3 rounded bg-[#12161C] border border-white/[0.1] hover:bg-[#181D25] disabled:opacity-40 inline-flex items-center gap-1 text-[#EAECEF]"
        >
          <span>下一页</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
