"use client";

import { AlertTriangle, ArrowRightLeft, CalendarOff, Flower2, Hourglass, Sunset, UserCheck, UserX } from "lucide-react";
import { memberStatusInfo, type MemberStatusInfo } from "@/lib/memberStatus";

const ICON: Record<MemberStatusInfo["icon"], typeof UserCheck> = {
  active: UserCheck,
  leave: CalendarOff,
  upcoming: Hourglass,
  overdue: AlertTriangle,
  pension: Sunset,
  transfer: ArrowRightLeft,
  exit: UserX,
  deceased: Flower2,
};
const TONE: Record<MemberStatusInfo["tone"], string> = { good: "st-good", info: "st-info", warn: "st-warn", serious: "st-serious", muted: "st-na" };

/** Lencana status anggota: ikon + label (tidak bergantung warna saja) + keterangan singkat. */
export default function MemberStatusBadge({
  member,
  showDetail = true,
  align = "right",
}: {
  member: Parameters<typeof memberStatusInfo>[0];
  showDetail?: boolean;
  align?: "left" | "right";
}) {
  const s = memberStatusInfo(member);
  const Icon = ICON[s.icon];
  return (
    <div className={align === "right" ? "text-right" : "text-left"}>
      <span className={`st-pill ${TONE[s.tone]}`} title={s.detail ?? undefined}>
        <Icon size={12} /> {s.label}
      </span>
      {showDetail && s.detail && (
        <div className="text-[10.5px] mt-0.5 leading-snug" style={{ color: "var(--muted)" }}>{s.detail}</div>
      )}
    </div>
  );
}
