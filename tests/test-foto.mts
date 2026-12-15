// Uji foto anggota & pembersih metadata gambar (tanpa DB; berkas uji dihapus kembali).
const APP = new URL("../src", import.meta.url).href;
const P = await import(`${APP}/lib/photos.ts`);
let pass = 0, fail = 0;
const check = (n: string, ok: boolean, info = "") => { console.log(`${ok ? "LULUS" : "GAGAL"}  ${n}${info ? " - " + info : ""}`); if (ok) pass++; else fail++; };

const seg = (marker: number, body: Buffer) => { const h = Buffer.alloc(4); h[0] = 0xff; h[1] = marker; h.writeUInt16BE(body.length + 2, 2); return Buffer.concat([h, body]); };
const jpeg = Buffer.concat([
  Buffer.from([0xff, 0xd8]),
  seg(0xe0, Buffer.from("JFIF\0\x01\x01\0\0\x01\0\x01\0\0", "latin1")),
  seg(0xe1, Buffer.from("Exif\0\0 GPSLatitude 0.5071 GPSLongitude 101.44", "latin1")),
  seg(0xfe, Buffer.from("komentar kamera", "latin1")),
  seg(0xdb, Buffer.alloc(65, 1)),
  Buffer.from([0xff, 0xda, 0x00, 0x08, 1, 2, 3, 4, 5, 6, 0x11, 0x22, 0x33, 0xff, 0xd9]),
]);
const chunk = (name: string, data: Buffer) => { const l = Buffer.alloc(4); l.writeUInt32BE(data.length); return Buffer.concat([l, Buffer.from(name, "latin1"), data, Buffer.alloc(4)]); };
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", Buffer.alloc(13, 1)),
  chunk("tEXt", Buffer.from("Location\0Kota Contoh", "latin1")),
  chunk("eXIf", Buffer.from("MM GPS", "latin1")),
  chunk("IDAT", Buffer.alloc(20, 7)),
  chunk("IEND", Buffer.alloc(0)),
]);

check("Kenali JPEG & PNG dari isi berkas", P.sniffImage(jpeg) === "jpg" && P.sniffImage(png) === "png");
check("Tolak SVG (bisa memuat skrip)", P.sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')) === null);
check("Tolak GIF / berkas teks", P.sniffImage(Buffer.from("GIF89a....")) === null && P.sniffImage(Buffer.from("halo")) === null);

const sj = P.stripImageMetadata(jpeg, "jpg").toString("latin1");
check("JPEG: EXIF/GPS dibuang", !sj.includes("GPS") && !sj.includes("Exif"));
check("JPEG: komentar dibuang", !sj.includes("komentar"));
check("JPEG: header JFIF, tabel & data gambar tetap utuh", sj.startsWith("\xff\xd8") && sj.includes("JFIF") && sj.endsWith("\x11\x22\x33\xff\xd9") && P.sniffImage(Buffer.from(sj, "latin1")) === "jpg");
const sp = P.stripImageMetadata(png, "png").toString("latin1");
check("PNG: teks lokasi & EXIF dibuang", !sp.includes("Location") && !sp.includes("eXIf") && !sp.includes("GPS"));
check("PNG: IHDR, IDAT, IEND tetap ada", sp.includes("IHDR") && sp.includes("IDAT") && sp.includes("IEND"));

const id = "ujiFoto" + Date.now();
try {
  await P.writeMemberPhoto(id, P.stripImageMetadata(jpeg, "jpg"), "jpg");
  const r = await P.readMemberPhoto(id);
  check("Simpan & baca foto anggota", !!r && r.type === "image/jpeg" && !r.data.toString("latin1").includes("GPS"));
  check("Versi foto muncul di peta daftar anggota", (await P.memberPhotoVersions()).has(id) && !!(await P.memberPhotoVersion(id)));
  await P.writeMemberPhoto(id, png, "png");
  const r2 = await P.readMemberPhoto(id);
  check("Ganti JPG → PNG: berkas lama terhapus (satu foto per anggota)", r2?.type === "image/png");
  check("Hapus foto", (await P.deleteMemberPhoto(id)) === true && (await P.readMemberPhoto(id)) === null);
  check("Hapus foto yang tidak ada → false", (await P.deleteMemberPhoto(id)) === false);
} finally {
  await P.deleteMemberPhoto(id);
}
let traversal = false;
try { await P.writeMemberPhoto("../../etc/x", jpeg, "jpg"); } catch { traversal = true; }
check("ID berisi path (../) ditolak", traversal && (await P.readMemberPhoto("../.env")) === null);

console.log(`\nHasil: ${pass} lulus, ${fail} gagal (berkas uji dihapus kembali)`);
