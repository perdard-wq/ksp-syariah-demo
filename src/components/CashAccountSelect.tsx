"use client";

import { useEffect, useState } from "react";
import { formatRupiah } from "@/lib/format";

export interface CashAccountOption {
  code: string;
  label: string;
  kind: string;
  bankName: string | null;
  accountNumber: string | null;
  isSyariah: boolean;
  isDefault: boolean;
  isActive: boolean;
  balance: number;
}

let cache: { at: number; data: CashAccountOption[] } | null = null;

/** Ambil daftar rekening aktif (cache 30 detik agar banyak form tidak memanggil berulang). */
export function useCashAccounts(reloadKey = 0) {
  const [accounts, setAccounts] = useState<CashAccountOption[]>(cache?.data ?? []);
  useEffect(() => {
    if (cache && Date.now() - cache.at < 30_000 && reloadKey === 0) {
      setAccounts(cache.data);
      return;
    }
    const ctrl = new AbortController();
    fetch("/api/cash-accounts", { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!d?.accounts) return;
        cache = { at: Date.now(), data: d.accounts };
        setAccounts(d.accounts);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [reloadKey]);
  return accounts;
}

export function invalidateCashAccounts() {
  cache = null;
}

export const cashAccountName = (a: CashAccountOption) =>
  a.kind === "BANK" ? `${a.label}${a.bankName ? ` (${a.bankName}${a.isSyariah ? "" : " · konvensional"})` : a.isSyariah ? "" : " (konvensional)"}` : `${a.label} (tunai)`;

/**
 * Pilihan rekening kas/bank. Tidak ditampilkan bila hanya ada satu rekening aktif
 * (transaksi otomatis memakai rekening utama).
 */
export default function CashAccountSelect({
  value,
  onChange,
  label = "Rekening kas/bank",
  exclude,
  showBalance = true,
  alwaysShow = false,
}: {
  value: string;
  onChange: (code: string) => void;
  label?: string;
  exclude?: string;
  showBalance?: boolean;
  alwaysShow?: boolean;
}) {
  const accounts = useCashAccounts().filter((a) => a.code !== exclude);
  useEffect(() => {
    if (!value && accounts.length) onChange((accounts.find((a) => a.isDefault) ?? accounts[0]).code);
  }, [accounts, value, onChange]);
  if (!alwaysShow && accounts.length <= 1 && !exclude) return null;
  return (
    <label className="block text-xs">
      <span style={{ color: "var(--muted)" }}>{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full px-3 py-2 rounded-lg text-xs"
        style={{ backgroundColor: "var(--bg)", border: "1px solid var(--border)", color: "var(--text)" }}
      >
        {accounts.map((a) => (
          <option key={a.code} value={a.code}>
            {cashAccountName(a)}
            {a.isDefault ? " — utama" : ""}
            {showBalance ? ` — saldo ${formatRupiah(a.balance)}` : ""}
          </option>
        ))}
      </select>
    </label>
  );
}
