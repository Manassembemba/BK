import React, { useMemo, useState } from 'react'
import { ArrowUpDown, ChevronLeft, ChevronRight, Search, X } from 'lucide-react'

export interface Column<T> {
  header: string
  accessor?: keyof T | string
  render?: (row: T) => React.ReactNode
  sortable?: boolean
  className?: string
}

interface DataTableProps<T> {
  data: T[]
  columns: Column<T>[]
  loading?: boolean
  searchable?: boolean
  searchPlaceholder?: string
  pageSize?: number
  emptyMessage?: string
  onRowClick?: (row: T) => void
}

function getNestedValue(obj: any, path: string): any {
  return path.split('.').reduce((acc, part) => (acc && acc[part] !== undefined ? acc[part] : undefined), obj)
}

export function DataTable<T extends Record<string, any>>({
  data,
  columns,
  loading = false,
  searchable = true,
  searchPlaceholder = 'Rechercher...',
  pageSize = 10,
  emptyMessage = 'Aucune donnée disponible',
  onRowClick,
}: DataTableProps<T>) {
  const [search, setSearch] = useState('')
  const [sortKey, setSortKey] = useState<string | null>(null)
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc')
  const [currentPage, setCurrentPage] = useState(1)

  const handleSort = (accessor?: string) => {
    if (!accessor) return
    if (sortKey === accessor) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(accessor)
      setSortDir('asc')
    }
    setCurrentPage(1)
  }

  const filteredData = useMemo(() => {
    if (!search.trim()) return data
    const query = search.toLowerCase()
    return data.filter((row) =>
      columns.some((col) => {
        if (!col.accessor) return false
        const val = getNestedValue(row, String(col.accessor))
        return val !== null && val !== undefined && String(val).toLowerCase().includes(query)
      })
    )
  }, [data, search, columns])

  const sortedData = useMemo(() => {
    if (!sortKey) return filteredData
    return [...filteredData].sort((a, b) => {
      const aVal = getNestedValue(a, sortKey)
      const bVal = getNestedValue(b, sortKey)
      if (aVal === bVal) return 0
      if (aVal === null || aVal === undefined) return 1
      if (bVal === null || bVal === undefined) return -1
      const cmp =
        typeof aVal === 'number' && typeof bVal === 'number'
          ? aVal - bVal
          : String(aVal).localeCompare(String(bVal), 'fr', { numeric: true })
      return sortDir === 'asc' ? cmp : -cmp
    })
  }, [filteredData, sortKey, sortDir])

  const totalPages = Math.max(1, Math.ceil(sortedData.length / pageSize))
  const safePage = Math.min(currentPage, totalPages)
  const paginatedData = sortedData.slice((safePage - 1) * pageSize, safePage * pageSize)

  if (loading) {
    return (
      <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
        <div className="p-4 space-y-3">
          {Array.from({ length: 5 }).map((_, idx) => (
            <div key={idx} className="h-12 bg-gray-100 rounded-lg animate-pulse" />
          ))}
        </div>
      </div>
    )
  }

  const renderCell = (col: Column<T>, row: T) =>
    col.render
      ? col.render(row)
      : col.accessor
      ? String(getNestedValue(row, String(col.accessor)) ?? '-')
      : '-'

  const statusColIdx = columns.findIndex((c) => c.header.toLowerCase() === 'statut')
  const actionColIdx = columns.findIndex((c) => c.header.toLowerCase() === 'actions')

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
      {searchable && (
        <div className="p-3 sm:p-4 border-b border-gray-200">
          <div className="relative w-full sm:max-w-sm">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value)
                setCurrentPage(1)
              }}
              placeholder={searchPlaceholder}
              className="w-full pl-9 pr-9 py-2.5 sm:py-2 text-sm border border-gray-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            />
            {search && (
              <button
                type="button"
                aria-label="Effacer la recherche"
                onClick={() => {
                  setSearch('')
                  setCurrentPage(1)
                }}
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-gray-400 hover:text-gray-600"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Vue Cartes Mobile (< md) */}
      <div className="md:hidden divide-y divide-gray-200">
        {paginatedData.length === 0 ? (
          <div className="px-4 py-8 text-center text-sm text-gray-500">{emptyMessage}</div>
        ) : (
          paginatedData.map((row, rowIdx) => {
            const primaryCol = columns[0]
            const statusCol = statusColIdx > 0 ? columns[statusColIdx] : null
            const actionCol = actionColIdx >= 0 ? columns[actionColIdx] : null
            const detailCols = columns.filter(
              (_, idx) => idx !== 0 && idx !== statusColIdx && idx !== actionColIdx
            )

            return (
              <div
                key={row.id ?? rowIdx}
                onClick={() => onRowClick && onRowClick(row)}
                className={`p-4 space-y-3 ${onRowClick ? 'active:bg-gray-50 cursor-pointer' : ''}`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="font-semibold text-gray-900 text-sm">
                    {primaryCol ? renderCell(primaryCol, row) : null}
                  </div>
                  {statusCol && <div className="flex-shrink-0">{renderCell(statusCol, row)}</div>}
                </div>

                {detailCols.length > 0 && (
                  <div className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs">
                    {detailCols.map((col, idx) => (
                      <div key={idx} className="min-w-0">
                        <span className="block text-gray-400 font-medium">{col.header}</span>
                        <div className="text-gray-800 mt-0.5 break-words">{renderCell(col, row)}</div>
                      </div>
                    ))}
                  </div>
                )}

                {actionCol && (
                  <div
                    className="pt-2 border-t border-gray-100 flex items-center justify-end gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {renderCell(actionCol, row)}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* Vue Tableau Desktop (>= md) */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-gray-50 border-b border-gray-200 text-xs font-semibold text-gray-600 uppercase tracking-wider">
              {columns.map((col, idx) => (
                <th
                  key={idx}
                  onClick={() => col.sortable && col.accessor && handleSort(String(col.accessor))}
                  className={`px-4 py-3 ${
                    col.sortable && col.accessor ? 'cursor-pointer hover:bg-gray-100 select-none' : ''
                  } ${col.className || ''}`}
                >
                  <div className="flex items-center gap-1.5">
                    <span>{col.header}</span>
                    {col.sortable && col.accessor && (
                      <ArrowUpDown className="w-3.5 h-3.5 text-gray-400" />
                    )}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 text-sm text-gray-700">
            {paginatedData.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="px-4 py-8 text-center text-gray-500">
                  {emptyMessage}
                </td>
              </tr>
            ) : (
              paginatedData.map((row, rowIdx) => (
                <tr
                  key={row.id ?? rowIdx}
                  onClick={() => onRowClick && onRowClick(row)}
                  className={onRowClick ? 'hover:bg-gray-50 cursor-pointer' : 'hover:bg-gray-50/50'}
                >
                  {columns.map((col, colIdx) => (
                    <td key={colIdx} className={`px-4 py-3 ${col.className || ''}`}>
                      {renderCell(col, row)}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalPages > 1 && (
        <div className="px-4 py-3 border-t border-gray-200 flex items-center justify-between text-sm text-gray-600">
          <span className="text-xs sm:text-sm">
            Page {safePage} / {totalPages} ({sortedData.length})
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Page précédente"
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              disabled={safePage === 1}
              className="p-2.5 sm:p-1.5 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center rounded-lg border border-gray-300 hover:bg-gray-50 disabled:opacity-50"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              aria-label="Page suivante"
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              disabled={safePage === totalPages}
              className="p-2.5 sm:p-1.5 min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 flex items-center justify-center rounded-lg border border-gray-300 hover:bg-gray-50 disabled:opacity-50"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default DataTable
