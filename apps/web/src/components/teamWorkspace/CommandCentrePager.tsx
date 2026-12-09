import { useGT } from "gt-react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "../ui/button";

export function useCommandCentrePagination<T>(items: readonly T[], pageSize: number) {
  const [requestedPage, setPage] = useState(0);
  const lastPage = Math.max(0, Math.ceil(items.length / pageSize) - 1);
  const page = Math.min(requestedPage, lastPage);
  const first = page * pageSize;
  const end = Math.min(first + pageSize, items.length);
  return {
    items: items.slice(first, end),
    page,
    lastPage,
    first: first + 1,
    end,
    total: items.length,
    setPage,
  };
}

export function CommandCentrePager({
  pagination,
}: {
  pagination: ReturnType<typeof useCommandCentrePagination<unknown>>;
}) {
  const gt = useGT();
  const { first, end, total, page, lastPage, setPage } = pagination;
  if (lastPage === 0) return null;
  return (
    <div className="flex items-center justify-end gap-1 text-xs text-arcade-muted">
      <span
        aria-live="polite"
        className="me-1 tabular-nums"
      >{gt`${{ first }}–${{ end }} of ${{ total }}`}</span>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        disabled={page === 0}
        onClick={() => setPage(page - 1)}
        aria-label={gt`Previous page`}
      >
        <ChevronLeftIcon aria-hidden className="rtl:rotate-180" />
      </Button>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        disabled={page === lastPage}
        onClick={() => setPage(page + 1)}
        aria-label={gt`Next page`}
      >
        <ChevronRightIcon aria-hidden className="rtl:rotate-180" />
      </Button>
    </div>
  );
}
