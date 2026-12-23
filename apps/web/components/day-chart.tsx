"use client";

import { type KeyboardEvent, useState } from "react";

type Point = { day: string; value: number };
type Props = { title: string; unit: string; points: Point[] };

const number = new Intl.NumberFormat("en-GB");
const dayLabel = (day: string) => new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(day));

/** The next round number, so the top line of the chart is easy to read. */
function roundUp(value: number): number {
  const size = 10 ** Math.floor(Math.log10(Math.max(value, 1)));
  const step = [1, 2, 5, 10].find((factor) => factor * size >= value) ?? 10;
  return Math.max(step * size, 2);
}

/** One column per day. Point at a day, or use the arrow keys, to read its value. */
export function DayChart({ title, unit, points }: Props) {
  const [picked, setPicked] = useState<number>();
  const top = roundUp(Math.max(...points.map((point) => point.value)));
  const best = points.reduce((a, b) => (b.value > a.value ? b : a));
  const shown = picked === undefined ? undefined : points[picked];

  function move(event: KeyboardEvent) {
    const step = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!step) return;
    event.preventDefault();
    setPicked((old) => (old === undefined ? points.length - 1 : Math.min(points.length - 1, Math.max(0, old + step))));
  }

  return (
    <figure className="flex min-w-0 flex-col gap-3">
      <figcaption className="flex flex-col gap-1">
        <span className="text-sm font-medium">{title}</span>
        <span aria-live="polite" className="text-sm text-muted">
          <strong className="font-medium text-ink">
            {number.format((shown ?? best).value)} {unit}
          </strong>{" "}
          {shown ? `on ${dayLabel(shown.day)}` : `on the best day, ${dayLabel(best.day)}`}
        </span>
      </figcaption>
      <div className="grid grid-cols-[auto_1fr] gap-x-2 text-xs text-muted">
        <div aria-hidden className="flex h-40 flex-col justify-between text-right leading-none">
          <span>{number.format(top)}</span>
          <span>{number.format(top / 2)}</span>
          <span>0</span>
        </div>
        <div
          role="group"
          tabIndex={0}
          aria-label={`${title} by day. Use the left and right arrow keys to read each day.`}
          onKeyDown={move}
          onBlur={() => setPicked(undefined)}
          onPointerLeave={() => setPicked(undefined)}
          className="relative flex h-40 min-w-0 items-end border-b border-ink/25 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link"
        >
          <span aria-hidden className="absolute inset-x-0 top-0 border-t border-line" />
          <span aria-hidden className="absolute inset-x-0 top-1/2 border-t border-line" />
          {points.map((point, index) => (
            <div
              key={point.day}
              aria-hidden
              onPointerEnter={() => setPicked(index)}
              onPointerDown={() => setPicked(index)}
              className="relative flex h-full min-w-0 flex-1 items-end justify-center px-px"
            >
              <div
                className={`w-full max-w-6 rounded-t-[4px] ${index === picked ? "bg-ink" : "bg-link"}`}
                style={{ height: `${(point.value / top) * 100}%` }}
              />
            </div>
          ))}
        </div>
        <div aria-hidden className="col-start-2 flex justify-between pt-2">
          <span>{dayLabel(points[0]!.day)}</span>
          <span>{dayLabel(points.at(-1)!.day)}</span>
        </div>
      </div>
    </figure>
  );
}
