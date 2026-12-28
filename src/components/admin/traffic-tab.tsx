"use client";

import React from "react";
import { errorMessage } from "@/lib/api/client";
import { useAdminTraffic } from "@/hooks/use-admin";
import { BarList } from "@/components/charts/bar-list";
import { LineChart } from "@/components/charts/line-chart";
import { Alert, Skeleton } from "@/components/ui/feedback";
import { StatCard } from "@/components/ui/layout";
import { ChartCard } from "@/components/admin/admin-shared";

/** First-party traffic: page views, visits, pages, referrers and devices. Vercel Analytics adds deployment-level data. */
export function TrafficTab({ days }: { days: number }) {
  const { data, isLoading, error } = useAdminTraffic(days);
  if (error) return <Alert tone="danger">{errorMessage(error)}</Alert>;
  if (isLoading || !data) return <Skeleton className="h-96" />;
  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Page views" value={data.totals.views.toLocaleString()} />
        <StatCard label="Visits" value={data.totals.visitors.toLocaleString()} hint="Distinct browser sessions" />
        <StatCard label="Pages per visit" value={data.totals.viewsPerVisit} />
        <StatCard label="Signed in" value={`${data.totals.signedInShare}%`} hint="Share of views by signed-in users" />
      </div>
      <ChartCard title="Views and visits" subtitle={`Per day, last ${data.days} days`}>
        <LineChart
          aria-label="Page views and visits per day"
          series={[
            { key: "views", label: "Page views", points: data.series.views },
            { key: "visits", label: "Visits", points: data.series.visitors },
          ]}
          height={220}
        />
      </ChartCard>
      <div className="grid gap-4 lg:grid-cols-2">
        <ChartCard title="Top pages">
          <BarList items={data.topPages} />
        </ChartCard>
        <ChartCard title="Referrers" subtitle="External sites visitors came from">
          <BarList items={data.referrers} empty="No external referrers yet." />
        </ChartCard>
        <ChartCard title="Devices">
          <BarList items={data.devices} />
        </ChartCard>
        <ChartCard title="Browsers">
          <BarList items={data.browsers} />
        </ChartCard>
        {data.countries.length > 0 && (
          <ChartCard title="Countries" subtitle="From Vercel's edge (deployed only)">
            <BarList items={data.countries} />
          </ChartCard>
        )}
      </div>
      <p className="text-xs text-foreground-subtle">
        Paths have record IDs removed and no IP addresses are stored. Vercel Web Analytics is also installed: once deployed, open your project on vercel.com → Analytics for edge-level visitors and Web Vitals.
      </p>
    </div>
  );
}
