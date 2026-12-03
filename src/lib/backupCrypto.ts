import crypto from "crypto";

// Format sama dengan scripts/backup-crypt.mjs: "KSPENC1" | salt(16) | iv(12) | ciphertext | authTag(16)
// → file unduhan dapat dibuka dengan: node scripts/backup-crypt.mjs decrypt <file.enc> <keluar.json>
export function backupKey(): string | null {
  const k = process.env.BACKUP_KEY;
  return k && k.length >= 32 ? k : null;
}

export function encryptBackup(plain: Buffer, secret: string): Buffer {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(secret, salt, 32, { N: 1 << 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([Buffer.from("KSPENC1"), salt, iv, body, cipher.getAuthTag()]);
}
