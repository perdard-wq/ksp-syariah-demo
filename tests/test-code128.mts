// Uji encoder Code 128 untuk barcode kartu anggota.
import { code128B, CODE128_PATTERNS } from "../src/lib/code128.ts";
let pass = 0, fail = 0;
const ok = (c: boolean, m: string) => { if (c) { pass++; console.log("  ✓", m); } else { fail++; console.log("  ✗", m); } };

ok(CODE128_PATTERNS.length === 107, "107 pola (0–105 + stop)");
ok(CODE128_PATTERNS.slice(0, 106).every((p) => p.length === 6 && [...p].reduce((s, d) => s + +d, 0) === 11), "setiap simbol 6 elemen, lebar 11 modul");
ok([...CODE128_PATTERNS[106]].reduce((s, d) => s + +d, 0) === 13, "stop 13 modul");
ok(new Set(CODE128_PATTERNS).size === 107, "semua pola unik");
// "PJJ123C": (104 + 48·1 + 42·2 + 42·3 + 17·4 + 18·5 + 19·6 + 35·7) mod 103 = 879 mod 103 = 55 (dihitung manual)
const w = code128B("PJJ123C");
const syms: string[] = [];
for (let i = 0; i < w.length - 7; i += 6) syms.push(w.slice(i, i + 6).join(""));
const vals = syms.map((p) => CODE128_PATTERNS.indexOf(p));
ok(vals[0] === 104, "diawali Start B");
ok(vals[vals.length - 1] === 55, "checksum PJJ123C = 55");
ok(CODE128_PATTERNS[16] === "123122" && CODE128_PATTERNS[33] === "111323", "pola karakter 0 dan A sesuai tabel baku");
ok(w.slice(-7).join("") === "2331112", "diakhiri stop");
ok(w.reduce((s, x) => s + x, 0) === (1 + 7 + 1) * 11 + 13, "total modul sesuai panjang teks");
ok(code128B("ANG-0001").length === (1 + 8 + 1) * 6 + 7, "nomor anggota ANG-0001 ter-encode");
console.log(`\nHasil: ${pass} lulus, ${fail} gagal (tanpa DB)`);
if (fail) process.exit(1);
