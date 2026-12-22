"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export interface DealsRevenueChartPoint {
  label: string;
  "Thực thu chủ nhà (tr)": number;
  "Chi CTV (tr)": number;
  "Lợi nhuận ròng (tr)": number;
}

export default function DealsRevenueChart({
  data,
}: {
  data: DealsRevenueChartPoint[];
}) {
  if (data.length === 0) return null;

  return (
    <Card className="border-emerald-200/70 bg-white shadow-xs rounded-2xl">
      <CardHeader className="pb-2">
        <CardTitle className="text-sm font-bold text-emerald-950">
          Biểu đồ Doanh thu Hoa hồng theo tháng (triệu VND)
        </CardTitle>
      </CardHeader>
      <CardContent>
        <div className="h-64 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e6f2ed" />
              <XAxis dataKey="label" tick={{ fontSize: 12 }} />
              <YAxis tick={{ fontSize: 12 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Bar
                dataKey="Thực thu chủ nhà (tr)"
                fill="#10b981"
                radius={[6, 6, 0, 0]}
              />
              <Bar
                dataKey="Chi CTV (tr)"
                fill="#0284c7"
                radius={[6, 6, 0, 0]}
              />
              <Bar
                dataKey="Lợi nhuận ròng (tr)"
                fill="#0f4c3a"
                radius={[6, 6, 0, 0]}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </CardContent>
    </Card>
  );
}
