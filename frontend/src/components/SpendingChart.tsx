import { BarChart, Bar, CartesianGrid, Cell, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import type { Period } from '../api/generated'
import { money, monthLabel } from '../utils'

export default function SpendingChart({ periods }: { periods: Record<string, Period> }) {
  const points = Object.keys(periods).sort().map(key => ({
    period: monthLabel(key),
    total: periods[key].total,
    complete: periods[key].complete,
  }))
  if (!points.length) return null
  return (
    <div className="mb-5 min-w-0 text-xs">
      <div className="mb-2 flex flex-wrap gap-4 text-muted">
        {points.some(point => point.complete) && (
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-brand" />Complete</span>
        )}
        {points.some(point => !point.complete) && (
          <span className="flex items-center gap-1.5"><span className="size-2.5 rounded-sm bg-[#73ab9c]" />Partial or unverified coverage</span>
        )}
      </div>
      <div className="h-48 sm:h-56">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart data={points} margin={{ top: 8, right: 10, left: 8, bottom: 4 }}>
            <CartesianGrid vertical={false} stroke="#e3ebe7" />
            <XAxis dataKey="period" tickLine={false} axisLine={false} tick={{ fill: '#536964' }} />
            <YAxis tickFormatter={value => '$' + (value / 100).toLocaleString('en-CA')}
              tickLine={false} axisLine={false} width={73} tick={{ fill: '#536964' }} />
            <Tooltip formatter={value => money(Number(value))} cursor={{ fill: '#f2f8f5' }} />
            <Bar dataKey="total" name="Net spending" radius={[5, 5, 0, 0]} maxBarSize={80} isAnimationActive={false}>
              {points.map(point => <Cell key={point.period} fill={point.complete ? '#08644d' : '#73ab9c'} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}
