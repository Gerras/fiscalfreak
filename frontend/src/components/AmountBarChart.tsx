import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { money } from "../utils";

export type AmountPoint = { key: string; total: number; complete?: boolean; empty?: boolean };

/** Keep empty days transparent and distinguish the selection from partial periods. */
function barColor(point: AmountPoint, selected?: string) {
  if (point.empty) {
    return "transparent";
  }
  if (point.key === selected) {
    return "var(--color-amber-700)";
  }
  return point.complete === false ? "#73ab9c" : "#08644d";
}

export default function AmountBarChart({
  points,
  label,
  tick = label,
  select,
  selected,
}: {
  points: AmountPoint[];
  label: (key: string) => string;
  tick?: (key: string) => string;
  select: (key: string) => void;
  selected?: string;
}) {
  return (
    <div className="h-48 min-w-0 text-xs sm:h-56">
      <ResponsiveContainer width="100%" height="100%" minWidth={0}>
        <BarChart data={points} margin={{ top: 8, right: 10, left: 8, bottom: 4 }}>
          <CartesianGrid vertical={false} stroke="#e3ebe7" />
          <XAxis
            dataKey="key"
            tickFormatter={tick}
            tickLine={false}
            axisLine={false}
            tick={{ fill: "#536964" }}
          />
          <YAxis
            tickFormatter={(value) => `$${(value / 100).toLocaleString("en-CA")}`}
            tickLine={false}
            axisLine={false}
            width={73}
            tick={{ fill: "#536964" }}
          />
          <Tooltip
            labelFormatter={(key) => label(String(key))}
            formatter={(value) => money(Number(value))}
            cursor={{ fill: "#f2f8f5" }}
          />
          <ReferenceLine y={0} stroke="#a2b6ae" />
          <Bar
            dataKey="total"
            name="Net spending"
            radius={3}
            maxBarSize={80}
            isAnimationActive={false}
            minPointSize={3}
            onClick={(_, index) => {
              const point = points[index];
              if (!point.empty) {
                select(point.key);
              }
            }}
          >
            {points.map((point) => (
              <Cell
                key={point.key}
                cursor={point.empty ? "default" : "pointer"}
                fill={barColor(point, selected)}
              />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
