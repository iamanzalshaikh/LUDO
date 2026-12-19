"use client";

import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type SortingState,
} from "@tanstack/react-table";
import { motion } from "framer-motion";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, ChevronsUpDown, Download, Search } from "lucide-react";
import { useState } from "react";
import { ErrorState, Skeleton } from "@/components/ui/States";

type Props<T> = {
  q: { isPending: boolean; error: unknown; refetch: () => unknown };
  data: T[] | undefined;
  columns: ColumnDef<T>[];
  empty: string;
  /** Shows the search box. */
  search?: string;
  /** Extra controls on the left of the toolbar, e.g. status tabs. */
  toolbar?: React.ReactNode;
  /** Shows "Export CSV" with this file name. */
  exportName?: string;
  pageSize?: number;
};

/** Spreadsheet apps run cells starting with = + - @ as formulas, so those are quoted. */
const csvCell = (v: unknown) => {
  const s = String(v ?? "");
  return `"${(/^[=+\-@\t\r]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
};

/** Sortable, searchable, paginated table. Columns with an accessor are sortable, searchable and exported. */
export default function DataTable<T>({ q, data, columns, empty, search, toolbar, exportName, pageSize = 10 }: Props<T>) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const [filter, setFilter] = useState("");
  const table = useReactTable({
    data: data ?? [],
    columns,
    state: { sorting, globalFilter: filter },
    onSortingChange: setSorting,
    onGlobalFilterChange: setFilter,
    globalFilterFn: "includesString",
    getColumnCanGlobalFilter: () => true,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize } },
  });

  const rows = table.getRowModel().rows;
  const total = table.getFilteredRowModel().rows.length;
  const { pageIndex, pageSize: size } = table.getState().pagination;

  const download = () => {
    const cols = table.getAllLeafColumns().filter((c) => c.accessorFn);
    const lines = [
      cols.map((c) => csvCell(typeof c.columnDef.header === "string" ? c.columnDef.header : c.id)),
      ...table.getPrePaginationRowModel().rows.map((r) => cols.map((c) => csvCell(r.getValue(c.id)))),
    ];
    const url = URL.createObjectURL(new Blob(["\ufeff" + lines.map((l) => l.join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = Object.assign(document.createElement("a"), { href: url, download: `${exportName}.csv` });
    a.click();
    URL.revokeObjectURL(url);
  };

  const btn = "grid h-9 w-9 place-items-center rounded-lg bg-white ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-40";

  return (
    <div>
      {(toolbar || search || exportName) && (
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-5 py-3">
          {toolbar}
          <div className="ml-auto flex items-center gap-2">
            {search && (
              <label className="flex h-9 w-60 items-center gap-2 rounded-lg bg-slate-100 px-3 focus-within:bg-white focus-within:ring-2 focus-within:ring-brand-300">
                <Search className="h-4 w-4 shrink-0 text-slate-400" />
                <input value={filter} onChange={(e) => table.setGlobalFilter(e.target.value)} placeholder={search} aria-label={search} className="w-full bg-transparent text-sm outline-none" />
              </label>
            )}
            {exportName && (
              <button type="button" onClick={download} disabled={!total} className="flex h-9 items-center gap-1.5 rounded-lg bg-white px-3 text-[13px] font-semibold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-40">
                <Download className="h-4 w-4" /> Export
              </button>
            )}
          </div>
        </div>
      )}

      {q.isPending ? (
        <div className="space-y-3 p-5">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </div>
      ) : !data ? (
        <ErrorState error={q.error} onRetry={() => q.refetch()} />
      ) : rows.length === 0 ? (
        <p className="py-14 text-center text-sm text-slate-500">{data.length ? "Nothing matches your search." : empty}</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="bg-slate-50/80">
                {table.getHeaderGroups().map((g) => (
                  <tr key={g.id} className="border-b border-slate-200">
                    {g.headers.map((h) => {
                      const dir = h.column.getIsSorted();
                      const Icon = dir === "asc" ? ArrowUp : dir === "desc" ? ArrowDown : ChevronsUpDown;
                      const label = flexRender(h.column.columnDef.header, h.getContext());
                      return (
                        <th key={h.id} aria-sort={dir ? (dir === "asc" ? "ascending" : "descending") : undefined} className="whitespace-nowrap px-5 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                          {h.column.getCanSort() ? (
                            <button type="button" onClick={h.column.getToggleSortingHandler()} className="inline-flex items-center gap-1.5 uppercase hover:text-ink">
                              {label}
                              <Icon className={`h-3 w-3 ${dir ? "text-brand-600" : "opacity-40"}`} />
                            </button>
                          ) : (
                            label
                          )}
                        </th>
                      );
                    })}
                  </tr>
                ))}
              </thead>
              <tbody>
                {rows.map((row, i) => (
                  <motion.tr key={row.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: Math.min(i, 12) * 0.02 }} className="border-b border-slate-100 last:border-0 hover:bg-brand-50/50">
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-5 py-3 align-middle">{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>
                    ))}
                  </motion.tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-5 py-3 text-xs font-medium text-slate-500">
            <span>
              Showing {pageIndex * size + 1}–{pageIndex * size + rows.length} of {total}
            </span>
            <div className="flex items-center gap-2">
              <select value={size} onChange={(e) => table.setPageSize(Number(e.target.value))} aria-label="Rows per page" className="h-9 rounded-lg bg-white px-2 ring-1 ring-slate-200">
                {[...new Set([pageSize, 10, 25, 50, 100])].sort((x, y) => x - y).map((n) => (
                  <option key={n} value={n}>{n} rows</option>
                ))}
              </select>
              <span className="px-1">Page {pageIndex + 1} of {table.getPageCount()}</span>
              <button type="button" aria-label="Previous page" className={btn} disabled={!table.getCanPreviousPage()} onClick={() => table.previousPage()}>
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button type="button" aria-label="Next page" className={btn} disabled={!table.getCanNextPage()} onClick={() => table.nextPage()}>
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
