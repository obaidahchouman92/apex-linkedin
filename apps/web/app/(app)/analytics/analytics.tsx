"use client";

import { ANALYTICS_RANGES, type AnalyticsView, engagementOf, type Recommendation } from "@apex/shared";
import Link from "next/link";
import { useState } from "react";
import { DayChart } from "../../../components/day-chart.tsx";
import { Alert, Button, Card, Empty, Loading, PageHeader, Select } from "../../../components/ui.tsx";
import { api } from "../../../lib/api.ts";
import { useApi } from "../../../lib/use-api.ts";

const number = new Intl.NumberFormat("en-GB");
const FORMATS = { text: "Text", image: "Image", infographic: "Infographic", carousel: "Carousel" } as const;
const COLUMNS = ["Impressions", "Reactions", "Comments", "Shares"];

export function Analytics() {
  const [days, setDays] = useState("30");
  const { data, error } = useApi<AnalyticsView>(`analytics?days=${days}`);

  return (
    <>
      <PageHeader title="Analytics">
        <Select label="Period" value={days} onChange={(event) => setDays(event.target.value)}>
          {ANALYTICS_RANGES.map((range) => (
            <option key={range} value={range}>
              Last {range} days
            </option>
          ))}
        </Select>
      </PageHeader>
      <Alert kind="info">
        <strong>Mock:</strong> impressions, reactions, comments and shares are sample numbers for simulated posts. Posts
        published on LinkedIn are counted, but have no statistics here, because LinkedIn does not share them with this app.
      </Alert>
      {error && <Alert kind="error">{error}</Alert>}
      {!data && !error && <Loading label="Loading analytics" />}
      {data && <Report view={data} />}
    </>
  );
}

export function Report({ view }: { view: AnalyticsView }) {
  const { published, totals, daily, best, formats, days, timeZone } = view;
  const tiles = [
    { label: "Published on LinkedIn", value: published.real },
    { label: "Published (Mock)", value: published.mock },
    { label: "Impressions (Mock)", value: totals.impressions },
    { label: "Engagement (Mock)", value: engagementOf(totals) },
    { label: "Reactions (Mock)", value: totals.reactions },
    { label: "Comments (Mock)", value: totals.comments },
    { label: "Shares (Mock)", value: totals.shares },
  ];
  return (
    <>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(({ label, value }) => (
          <div key={label} className="flex flex-col-reverse justify-end gap-1 rounded-card border border-line bg-surface p-4">
            <dt className="text-sm text-muted">{label}</dt>
            <dd className="font-heading text-2xl">{number.format(value)}</dd>
          </div>
        ))}
      </dl>
      {best.length === 0 ? (
        <Empty>
          {published.real > 0 && published.mock === 0
            ? "Your posts in this period are on LinkedIn. LinkedIn does not share their statistics with this app, so there are no numbers to show."
            : "No numbers for this period yet. They appear about 30 seconds after a post is simulated."}
        </Empty>
      ) : (
        <>
          <Card
            title="Performance over time (Mock)"
            description={`What your simulated posts gained each day, in your time zone (${timeZone}). Engagement is reactions, comments and shares together.`}
          >
            <div className="grid gap-8 lg:grid-cols-2">
              <DayChart title="Impressions" unit="impressions" points={daily.map((day) => ({ day: day.day, value: day.impressions }))} />
              <DayChart title="Engagement" unit="interactions" points={daily.map((day) => ({ day: day.day, value: engagementOf(day) }))} />
            </div>
            <details>
              <summary className="cursor-pointer text-sm text-link">Show the numbers as a table</summary>
              <Table
                first="Day"
                rows={daily.toReversed().map((day) => ({ key: day.day, name: day.day, cells: [day.impressions, day.reactions, day.comments, day.shares] }))}
              />
            </details>
          </Card>
          <Card title="Best posts (Mock)" description="Simulated posts only, ordered by engagement in this period.">
            <ol className="flex flex-col divide-y divide-line">
              {best.map((post) => (
                <li key={post.id} className="flex flex-col gap-1 py-3">
                  <Link href={`/posts/${post.id}`} className="line-clamp-2 text-sm break-words text-link underline-offset-2 hover:underline">
                    {post.body}
                  </Link>
                  <p className="text-sm text-muted">
                    {number.format(engagementOf(post))} interactions, {number.format(post.impressions)} impressions,{" "}
                    {FORMATS[post.format].toLowerCase()} post
                  </p>
                </li>
              ))}
            </ol>
          </Card>
          <Card title="Results by format (Mock)">
            <Table
              first="Format"
              rows={formats.map((row) => ({
                key: row.format,
                name: `${FORMATS[row.format]} (${row.posts})`,
                cells: [row.impressions, row.reactions, row.comments, row.shares],
              }))}
            />
          </Card>
          <Recommendations key={days} days={days} />
        </>
      )}
    </>
  );
}

function Table({ first, rows }: { first: string; rows: { key: string; name: string; cells: number[] }[] }) {
  return (
    <div tabIndex={0} role="region" aria-label={`Numbers by ${first.toLowerCase()}`} className="max-h-96 overflow-auto">
      <table className="w-full min-w-md text-right text-sm tabular-nums">
        <thead>
          <tr className="border-b border-line text-muted">
            {[first, ...COLUMNS].map((name, index) => (
              <th key={name} scope="col" className={`py-2 font-medium ${index === 0 ? "text-left" : "pl-4"}`}>
                {name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.key} className="border-b border-line">
              <th scope="row" className="py-2 text-left font-normal whitespace-nowrap">
                {row.name}
              </th>
              {row.cells.map((cell, index) => (
                <td key={COLUMNS[index]} className="py-2 pl-4">
                  {number.format(cell)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Recommendations({ days }: { days: number }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [items, setItems] = useState<Recommendation[]>();

  async function load() {
    setBusy(true);
    setError(undefined);
    const result = await api<{ recommendations: Recommendation[] }>(`analytics/recommendations?days=${days}`, { method: "POST" });
    setBusy(false);
    if (result.ok) setItems(result.data.recommendations);
    else setError(result.error);
  }

  return (
    <Card title="Recommendations" description="AI ideas based on the sample numbers above and your brand profile. Treat them as an example, not as real results.">
      <Button busy={busy} className="self-start" onClick={() => void load()}>
        Get recommendations
      </Button>
      {error && <Alert kind="error">{error}</Alert>}
      {items && !busy && (
        <ul className="flex flex-col divide-y divide-line">
          {items.map((item) => (
            <li key={item.title} className="flex flex-col gap-1 py-3 text-sm break-words">
              <h3 className="font-medium">{item.title}</h3>
              <p className="text-muted">{item.reason}</p>
              <p>{item.action}</p>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}
