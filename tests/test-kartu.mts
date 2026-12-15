// Uji kode verifikasi Kartu Tanda Anggota (tanda tangan HMAC) — tanpa DB.
const APP = new URL("../src", import.meta.url).href;
const K = await import(`${APP}/lib/memberCard.ts`);
let pass = 0, fail = 0;
const check = (n: string, ok: boolean, info = "") => { console.log(`${ok ? "LULUS" : "GAGAL"}  ${n}${info ? " - " + info : ""}`); if (ok) pass++; else fail++; };

const id = "cmuji0000kartu0001abcdef";
const issued = new Date(2026, 11, 15, 10, 30);
const token: string = K.makeCardToken(id, issued);
const parts = token.split(".");

check("Bentuk kode: id.tanggal.tanda-tangan", parts.length === 3 && parts[0] === id && parts[1] === "20261215" && parts[2].length === 22, token.slice(-30));
const ok = K.verifyCardToken(token);
check("Kode asli terverifikasi", ok !== null && ok.memberId === id && K.cardDateStamp(ok.issuedAt) === "20261215");
check("Kode sama untuk anggota & tanggal yang sama (deterministik)", K.makeCardToken(id, new Date(2026, 11, 15, 23, 59)) === token);

const flip = (s: string) => s.slice(0, -1) + (s.endsWith("A") ? "B" : "A");
check("Tanda tangan diubah 1 karakter → ditolak", K.verifyCardToken(flip(token)) === null);
check("Anggota ditukar (tanda tangan lama) → ditolak", K.verifyCardToken(`cmuji0000kartu0002abcdef.${parts[1]}.${parts[2]}`) === null);
check("Tanggal terbit dimundurkan → ditolak", K.verifyCardToken(`${id}.20250101.${parts[2]}`) === null);
check("Tanggal mustahil (31-02) → ditolak", K.verifyCardToken(`${id}.20260231.${parts[2]}`) === null);
check("Bentuk rusak / kosong / path → ditolak",
  [ "", "abc", `${id}.20261215`, `../../.env.20261215.${parts[2]}`, `${id}.20261215.${parts[2]}.x` ].every((t) => K.verifyCardToken(t) === null));

check("Nama disamarkan untuk halaman publik", K.maskName("Siti Rahmawati") === "Si** Ra*******", K.maskName("Siti Rahmawati"));
check("Keterangan jabatan dalam kurung dibuang", K.maskName("Budi Santoso (Ketua)") === "Bu** Sa*****");

console.log(`\nHasil: ${pass} lulus, ${fail} gagal (tanpa DB)`);
