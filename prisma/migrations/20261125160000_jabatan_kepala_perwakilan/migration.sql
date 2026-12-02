-- Kepala Kantor: simpanan wajib Rp 300.000 (contoh kebijakan)
-- Kode lama KHUSUS_300 (hasil impor) diganti; FK Member.positionCode ON UPDATE CASCADE ikut berpindah.
UPDATE "PositionGrade" SET "code" = 'KEPALA_KANTOR' WHERE "code" = 'KHUSUS_300';

INSERT INTO "PositionGrade" ("code", "name", "mandatorySaving", "sortOrder", "isActive")
VALUES ('KEPALA_KANTOR', 'Kepala Kantor', 300000, 0, true)
ON CONFLICT ("code") DO UPDATE SET "name" = 'Kepala Kantor', "mandatorySaving" = 300000, "sortOrder" = 0, "isActive" = true;

UPDATE "PositionGrade" SET "name" = 'Koordinator / Kepala Bagian' WHERE "code" = 'KOORDINATOR';
