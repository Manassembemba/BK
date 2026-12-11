import React from 'react'
import { endOfMonth, format, startOfMonth, subDays } from 'date-fns'

interface DateQuickFiltersProps {
  dateFrom: string
  dateTo: string
  onChange: (from: string, to: string) => void
  allowAll?: boolean
}

export const DateQuickFilters: React.FC<DateQuickFiltersProps> = ({
  dateFrom,
  dateTo,
  onChange,
  allowAll = false,
}) => {
  const now = new Date()
  const today = format(now, 'yyyy-MM-dd')
  const yesterday = format(subDays(now, 1), 'yyyy-MM-dd')
  const last7From = format(subDays(now, 6), 'yyyy-MM-dd')
  const monthFrom = format(startOfMonth(now), 'yyyy-MM-dd')
  const monthTo = format(endOfMonth(now), 'yyyy-MM-dd')

  const presets: { label: string; from: string; to: string }[] = [
    ...(allowAll ? [{ label: 'Tout', from: '', to: '' }] : []),
    { label: "Aujourd'hui", from: today, to: today },
    { label: 'Hier', from: yesterday, to: yesterday },
    { label: '7 jours', from: last7From, to: today },
    { label: 'Ce mois', from: monthFrom, to: monthTo },
  ]

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      {presets.map((p) => {
        const active = dateFrom === p.from && dateTo === p.to
        return (
          <button
            key={p.label}
            type="button"
            onClick={() => onChange(p.from, p.to)}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors border ${
              active
                ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50 hover:text-slate-900'
            }`}
          >
            {p.label}
          </button>
        )
      })}
    </div>
  )
}

export default DateQuickFilters
