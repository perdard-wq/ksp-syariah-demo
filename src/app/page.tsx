import { redirect } from "next/navigation";
import { getSessionUser } from "@/lib/auth";
import { getSettingsMap } from "@/lib/settings";
import AppShell from "@/components/AppShell";
import { prisma } from "@/lib/prisma";
import { PRIVACY_NOTICE_VERSION } from "@/lib/privacy";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getSessionUser();
  if (!user) {
    redirect("/login");
  }
  const settings = await getSettingsMap();
  const ack = await prisma.user.findUnique({ where: { id: user.id }, select: { privacyNoticeVersion: true } });
  const needsPrivacyAck = ack?.privacyNoticeVersion !== PRIVACY_NOTICE_VERSION;
  return <AppShell user={user} initialSettings={settings} needsPrivacyAck={needsPrivacyAck} />;
}
