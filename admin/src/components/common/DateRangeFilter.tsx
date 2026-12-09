import { useId, useState } from "react";
import { DatePicker, Select } from "antd";
import dayjs, { type Dayjs } from "dayjs";

export type DateRangePreset =
  | "all"
  | "today"
  | "yesterday"
  | "last7"
  | "last15"
  | "thisMonth"
  | "lastMonth"
  | "custom";

type FixedPreset = Exclude<DateRangePreset, "all" | "custom">;

const DATE_FORMAT = "YYYY-MM-DD";

const PRESET_LABELS: Record<DateRangePreset, string> = {
  all: "All time",
  today: "Today",
  yesterday: "Yesterday",
  last7: "Last 7 days",
  last15: "Last 15 days",
  thisMonth: "This month",
  lastMonth: "Last month",
  custom: "Custom",
};

const FIXED_PRESETS: FixedPreset[] = ["today", "yesterday", "last7", "last15", "thisMonth", "lastMonth"];

/** Returns the [from, to] calendar dates (YYYY-MM-DD) for a preset, relative to today. */
export function getPresetRange(preset: FixedPreset): [string, string] {
  const today = dayjs().startOf("day");
  let from: Dayjs = today;
  let to: Dayjs = today;
  switch (preset) {
    case "yesterday":
      from = to = today.subtract(1, "day");
      break;
    case "last7":
      from = today.subtract(6, "day");
      break;
    case "last15":
      from = today.subtract(14, "day");
      break;
    case "thisMonth":
      from = today.startOf("month");
      break;
    case "lastMonth": {
      const lastMonth = today.subtract(1, "month");
      from = lastMonth.startOf("month");
      to = lastMonth.endOf("month");
      break;
    }
  }
  return [from.format(DATE_FORMAT), to.format(DATE_FORMAT)];
}

function detectPreset(from: string, to: string): DateRangePreset {
  if (!from && !to) return "all";
  const match = FIXED_PRESETS.find((p) => {
    const [pf, pt] = getPresetRange(p);
    return pf === from && pt === to;
  });
  return match ?? "custom";
}

/** Human-readable label for a range, e.g. "Last 7 days" or "05 Sep – 05 Oct 2026". */
export function formatDateRangeLabel(from: string, to: string): string {
  const preset = detectPreset(from, to);
  if (preset !== "custom") return PRESET_LABELS[preset];
  const start = dayjs(from);
  const end = to ? dayjs(to) : dayjs();
  return start.isSame(end, "day")
    ? start.format("DD MMM YYYY")
    : `${start.format("DD MMM")} – ${end.format("DD MMM YYYY")}`;
}

/**
 * Converts the filter's calendar days (YYYY-MM-DD) into ISO bounds for APIs that compare with
 * `$gte`/`$lte`: start of the first day and end of the last day (local time), so the whole
 * last day is included.
 */
export function toDateBounds(from?: string, to?: string): { dateFrom?: string; dateTo?: string } {
  return {
    dateFrom: from ? dayjs(from).startOf("day").toISOString() : undefined,
    dateTo: to ? dayjs(to).endOf("day").toISOString() : undefined,
  };
}

interface DateRangeFilterProps {
  id?: string;
  "aria-label"?: string;
  "aria-labelledby"?: string;
  /** Start date (YYYY-MM-DD); empty string means no date filter. */
  from: string;
  /** End date (YYYY-MM-DD); empty string means no date filter. */
  to: string;
  onChange: (from: string, to: string) => void;
  /** Adds an "All time" option that clears the range. */
  allowAllTime?: boolean;
  /** Height in px for both controls, to line up with surrounding inputs. */
  height?: number;
  className?: string;
}

export function DateRangeFilter({ from, to, onChange, allowAllTime = false, height, className = "", id, "aria-label": ariaLabel = "Date range", "aria-labelledby": ariaLabelledBy }: DateRangeFilterProps) {
  const generatedId = useId();
  const startId = id ?? generatedId;
  const endId = `${startId}-end`;
  const [customMode, setCustomMode] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);

  const preset: DateRangePreset = customMode ? "custom" : detectPreset(from, to);
  const options = [
    ...(allowAllTime ? (["all"] as const) : []),
    ...FIXED_PRESETS,
    "custom" as const,
  ].map((value) => ({ value, label: PRESET_LABELS[value] }));

  const handlePresetChange = (value: DateRangePreset) => {
    if (value === "custom") {
      setCustomMode(true);
      setPickerOpen(true);
      return;
    }
    setCustomMode(false);
    if (value === "all") {
      onChange("", "");
      return;
    }
    const [f, t] = getPresetRange(value);
    onChange(f, t);
  };

  const handleRangeChange = (dates: [Dayjs | null, Dayjs | null] | null) => {
    if (!dates?.[0] || !dates[1]) {
      setCustomMode(false);
      onChange("", "");
      return;
    }
    setCustomMode(true);
    onChange(dates[0].format(DATE_FORMAT), dates[1].format(DATE_FORMAT));
  };

  const style = height ? { height } : undefined;

  return (
    <div className={`workspace-date-range flex items-center gap-2 ${className}`} role="group" aria-label={ariaLabel} aria-labelledby={ariaLabelledBy}>
      <label className="sr-only" htmlFor={startId}>{ariaLabel}: start date</label>
      <label className="sr-only" htmlFor={endId}>{ariaLabel}: end date</label>
      <DatePicker.RangePicker
        id={{ start: startId, end: endId }}
        value={from && to ? [dayjs(from), dayjs(to)] : null}
        onChange={handleRangeChange}
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        format="DD MMM YYYY"
        allowClear={allowAllTime}
        disabledDate={(d) => d.isAfter(dayjs(), "day")}
        className="min-w-0 flex-1"
        style={style}
      />
      <Select<DateRangePreset>
        aria-label={`${ariaLabel} preset`}
        value={preset}
        onChange={handlePresetChange}
        options={options}
        className="w-[130px] shrink-0"
        style={style}
        popupMatchSelectWidth={false}
      />
    </div>
  );
}
