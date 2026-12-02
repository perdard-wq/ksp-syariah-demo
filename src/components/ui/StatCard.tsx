import type { LucideIcon } from "lucide-react";

/** Kartu ringkasan: ikon dalam kotak berwarna lembut + label + nilai + keterangan. */
export default function StatCard({
  icon: Icon,
  label,
  value,
  sub,
  tone = "primary",
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string;
  tone?: "primary" | "success" | "warning" | "error" | "info" | "accent";
}) {
  return (
    <div className="card-box rounded-xl p-3 sm:p-4 flex items-start gap-3">
      <div
        className="hidden sm:flex w-10 h-10 rounded-xl items-center justify-center shrink-0"
        style={{ backgroundColor: `color-mix(in srgb, var(--${tone}) 12%, transparent)`, color: `var(--${tone})` }}
        aria-hidden="true"
      >
        <Icon size={19} />
      </div>
      <div className="min-w-0">
        <div className="text-xs font-medium" style={{ color: "var(--muted)" }}>{label}</div>
        <div className="text-base sm:text-lg font-bold tabular-nums leading-tight mt-0.5 truncate">{value}</div>
        {sub && <div className="text-[11px] mt-0.5 line-clamp-2 sm:line-clamp-none" style={{ color: "var(--muted)" }}>{sub}</div>}
      </div>
    </div>
  );
}
