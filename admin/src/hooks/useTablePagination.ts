import { useCallback, useState } from "react";
import type { TablePaginationConfig } from "antd";

export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

function readStoredPageSize(storageKey: string, fallback: number): number {
  try {
    const stored = Number(window.localStorage.getItem(storageKey));
    return PAGE_SIZE_OPTIONS.includes(stored) ? stored : fallback;
  } catch {
    return fallback;
  }
}

/**
 * Standard admin list pagination: page-size selector (10/20/50/100) remembered per list,
 * "1–20 of N" label, and a pager that moves immediately (local state) while the next page loads.
 *
 * Server-paged lists send `page`/`pageSize` to the API and pass the response total to `config(total)`.
 * Client-paged lists pass the full array to the table and call `config()` (antd pages it locally).
 */
export function useTablePagination(storageKey: string, defaultPageSize = 20) {
  const fullKey = `demopanel.admin.${storageKey}.pageSize`;
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => readStoredPageSize(fullKey, defaultPageSize));

  const resetPage = useCallback(() => setPage(1), []);

  const config = (total?: number): TablePaginationConfig => ({
    current: page,
    pageSize,
    total,
    showSizeChanger: true,
    pageSizeOptions: PAGE_SIZE_OPTIONS,
    showTotal: (t, range) => `${range[0]}–${range[1]} of ${t}`,
    onChange: (nextPage, size) => {
      if (size !== pageSize) {
        setPageSize(size);
        setPage(1);
        try {
          window.localStorage.setItem(fullKey, String(size));
        } catch { /* preference just won't persist */ }
      } else {
        setPage(nextPage);
      }
    },
  });

  return { page, pageSize, setPage, resetPage, config };
}
