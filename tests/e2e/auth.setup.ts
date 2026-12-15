import { test as setup } from "@playwright/test";
import { USERS, authFile, login } from "./helpers";

// Login sekali per peran, simpan sesinya untuk dipakai semua skenario.
for (const u of USERS) {
  setup(`login ${u}`, async ({ page }) => {
    await login(page, u);
    await page.context().storageState({ path: authFile(u) });
  });
}
