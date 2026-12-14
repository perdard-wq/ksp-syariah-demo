/**
 * Siapkan gambar di browser sebelum diunggah: putar sesuai orientasi kamera, perkecil, potong persegi (opsional),
 * lalu simpan ulang sebagai JPEG. Hasilnya kecil dan bebas metadata (EXIF/GPS hilang karena digambar ulang).
 */
export async function prepareImage(
  file: File,
  opts: { maxSide: number; square?: boolean; quality?: number; name?: string }
): Promise<File> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) && !/\.(jpe?g|png|webp|heic)$/i.test(file.name)) {
    throw new Error("Pilih berkas foto (JPG, PNG, atau WebP)");
  }
  let bmp: ImageBitmap;
  try {
    bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    throw new Error("Foto tidak dapat dibaca browser. Coba format JPG/PNG.");
  }
  let sx = 0, sy = 0, sw = bmp.width, sh = bmp.height;
  if (opts.square) {
    const s = Math.min(sw, sh);
    sx = Math.round((sw - s) / 2);
    sy = Math.round((sh - s) / 3); // sedikit ke atas: wajah biasanya di sepertiga atas
    sw = sh = s;
  }
  const scale = Math.min(1, opts.maxSide / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * scale));
  const h = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#ffffff"; // PNG transparan → latar putih (JPEG tidak punya transparansi)
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(bmp, sx, sy, sw, sh, 0, 0, w, h);
  bmp.close();
  const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, "image/jpeg", opts.quality ?? 0.86));
  if (!blob) throw new Error("Gagal memproses foto");
  return new File([blob], opts.name ?? "foto.jpg", { type: "image/jpeg" });
}
