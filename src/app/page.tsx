import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { getSettingsMap } from "@/lib/settings";
import AppShell from "@/components/AppShell";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  const settings = await getSettingsMap();
  return <AppShell user={user} initialSettings={settings} />;
}
