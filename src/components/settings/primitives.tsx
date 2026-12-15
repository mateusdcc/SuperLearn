import React from "react";

export function SectionHeader({
  title,
  subtitle,
}: {
  title: string;
  subtitle: string;
}) {
  return (
    <div className="mb-4 border-b border-zinc-100 pb-4">
      <h2 className="text-base font-semibold tracking-tight text-zinc-950">
        {title}
      </h2>
      <p className="mt-0.5 text-xs text-zinc-500">{subtitle}</p>
    </div>
  );
}

export function ToolbarOptions({
  legend,
  options,
  selected,
  onChange,
}: {
  legend: string;
  options: readonly (readonly [string, string])[];
  selected: string[];
  onChange: (items: string[]) => void;
}) {
  return (
    <fieldset className="border-b border-zinc-100 py-3 last:border-b-0">
      <legend className="text-xs font-medium text-zinc-900">{legend}</legend>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {options.map(([id, label]) => (
          <label
            key={id}
            className="flex items-center gap-2 text-xs text-zinc-700"
          >
            <input
              type="checkbox"
              className="accent-zinc-900"
              checked={selected.includes(id)}
              onChange={(event) =>
                onChange(
                  event.target.checked
                    ? [...selected, id]
                    : selected.filter((item) => item !== id)
                )
              }
            />
            {label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-6 border-b border-zinc-100 py-3.5 last:border-b-0">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium text-zinc-900">{title}</p>
        <p className="mt-0.5 text-[11px] leading-relaxed text-zinc-500">
          {description}
        </p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}
