#!/usr/bin/env node
/**
 * Enkripsi backup KSP (AES-256-GCM, kunci diturunkan dengan scrypt). Tanpa paket tambahan.
 *
 *   node scripts/backup-crypt.mjs encrypt <masuk> <keluar.enc>
 *   node scripts/backup-crypt.mjs decrypt <masuk.enc> <keluar>
 *   node scripts/backup-crypt.mjs verify  <masuk.enc>            # cek kunci & keutuhan tanpa menulis file
 *   node scripts/backup-crypt.mjs mirror  <folderAsal> <folderTujuan>   # salinan cermin terenkripsi (*.enc)
 *   node scripts/backup-crypt.mjs keygen                         # cetak kunci acak baru (simpan di .env & arsip offline)
 *
 * Kunci: variabel lingkungan BACKUP_KEY, atau baris BACKUP_KEY="..." di app/.env.
 * Format file: "KSPENC1" | salt(16) | iv(12) | ciphertext | authTag(16).
 * TANPA kunci, file .enc tidak dapat dibuka — simpan kunci juga di tempat terpisah (amplop tersegel/brankas).
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";

const MAGIC = Buffer.from("KSPENC1");
const HEADER = MAGIC.length + 16 + 12;
const TAG = 16;
const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function loadKey() {
  let k = process.env.BACKUP_KEY;
  if (!k) {
    const envPath = path.join(APP, ".env");
    if (fs.existsSync(envPath)) {
      const m = fs.readFileSync(envPath, "utf8").match(/^\s*BACKUP_KEY\s*=\s*"?([^"\r\n]*)"?\s*$/m);
      if (m) k = m[1];
    }
  }
  if (!k || k.length < 32) {
    console.error("BACKUP_KEY belum diatur (minimal 32 karakter). Buat dengan: node scripts/backup-crypt.mjs keygen");
    process.exit(3);
  }
  return k;
}
const derive = (secret, salt) => crypto.scryptSync(secret, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });

async function encrypt(src, dst, secret) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", derive(secret, salt), iv);
  const tmp = `${dst}.part`;
  try {
    fs.writeFileSync(tmp, Buffer.concat([MAGIC, salt, iv]));
    await pipeline(fs.createReadStream(src), cipher, fs.createWriteStream(tmp, { flags: "a" }));
    fs.appendFileSync(tmp, cipher.getAuthTag());
    fs.renameSync(tmp, dst);
  } catch {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
}

function openHeader(src) {
  const size = fs.statSync(src).size;
  if (size < HEADER + TAG) throw new Error("File terlalu kecil / bukan backup terenkripsi");
  const fd = fs.openSync(src, "r");
  const head = Buffer.alloc(HEADER);
  const tag = Buffer.alloc(TAG);
  fs.readSync(fd, head, 0, HEADER, 0);
  fs.readSync(fd, tag, 0, TAG, size - TAG);
  fs.closeSync(fd);
  if (!head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("Bukan file backup terenkripsi KSP");
  return { size, salt: head.subarray(MAGIC.length, MAGIC.length + 16), iv: head.subarray(MAGIC.length + 16, HEADER), tag };
}

async function decrypt(src, dst, secret) {
  const h = openHeader(src);
  const decipher = crypto.createDecipheriv("aes-256-gcm", derive(secret, h.salt), h.iv);
  decipher.setAuthTag(h.tag);
  const input = fs.createReadStream(src, { start: HEADER, end: h.size - TAG - 1 });
  if (!dst) {
    // verify: alirkan ke "tempat sampah", gagal bila kunci salah / file diubah
    await pipeline(input, decipher, async function* (s) { for await (const chunk of s) void chunk; /* buang */ });
    return;
  }
  const tmp = `${dst}.part`;
  try {
    await pipeline(input, decipher, fs.createWriteStream(tmp));
    fs.renameSync(tmp, dst);
  } catch {
    fs.rmSync(tmp, { force: true });
    throw new Error("Gagal membuka: kunci salah atau file rusak/diubah");
  }
}

async function mirror(srcDir, dstDir, secret) {
  let enc = 0, removed = 0;
  const want = new Set();
  const walk = async (dir, rel = "") => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? path.join(rel, ent.name) : ent.name;
      if (ent.isDirectory()) { await walk(path.join(dir, ent.name), r); continue; }
      const target = path.join(dstDir, `${r}.enc`);
      want.add(path.resolve(target));
      const srcStat = fs.statSync(path.join(dir, ent.name));
      if (fs.existsSync(target) && fs.statSync(target).mtimeMs >= srcStat.mtimeMs) continue;
      fs.mkdirSync(path.dirname(target), { recursive: true });
      await encrypt(path.join(dir, ent.name), target, secret);
      enc++;
    }
  };
  await walk(srcDir);
  const prune = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, ent.name);
      if (ent.isDirectory()) { prune(p); continue; }
      if (!want.has(path.resolve(p))) { fs.rmSync(p); removed++; }
    }
  };
  prune(dstDir);
  console.log(`Cermin terenkripsi: ${enc} file baru/diubah, ${removed} file lama dihapus`);
}

const [cmd, a, b] = process.argv.slice(2);
try {
  if (cmd === "keygen") console.log(crypto.randomBytes(32).toString("base64url"));
  else if (cmd === "encrypt" && a && b) { await encrypt(a, b, loadKey()); console.log(`Terenkripsi: ${b}`); }
  else if (cmd === "decrypt" && a && b) { await decrypt(a, b, loadKey()); console.log(`Terbuka: ${b}`); }
  else if (cmd === "verify" && a) { await decrypt(a, null, loadKey()); console.log("OK: kunci cocok & file utuh"); }
  else if (cmd === "mirror" && a && b) await mirror(a, b, loadKey());
  else { console.error("Pemakaian: encrypt|decrypt|verify|mirror|keygen (lihat kepala berkas)"); process.exit(2); }
} catch (e) {
  console.error(`GAGAL: ${e.message}`);
  process.exit(1);
}
