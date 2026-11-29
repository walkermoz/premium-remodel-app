import { notFound, redirect } from "next/navigation";
import { readAgreementSigningSession } from "@/lib/agreement-packets";
import { portalPaperwork } from "@/lib/paperwork";
import AgreementSigningView from "./agreement-signing-view";

export const dynamic = "force-dynamic";

export default async function AgreementSigningPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<{ returnTo?: string }>;
}) {
  const { token } = await params;
  const session = await readAgreementSigningSession(token).catch(() => null);
  if (!session) notFound();
  const returnTo = (await searchParams).returnTo;
  const portalMatch = returnTo?.match(
    /^\/client\/([a-zA-Z0-9._-]+)\/quote\?view=paperwork$/,
  );
  const portalReturn = portalMatch ? returnTo! : null;
  // Preserve old portal links without treating returnTo as authorization.
  if (portalMatch && session.deliveryMode !== "onsite") {
    const documents = await portalPaperwork(portalMatch[1]).catch(() => []);
    if (
      documents.some(
        (document) =>
          document.id === session.packetId &&
          document.url === `/agreement/${token}`,
      )
    )
      redirect(`${portalReturn}&document=${session.packetId}`);
  }
  return (
    <AgreementSigningView
      token={token}
      session={session}
      portalReturn={portalReturn}
    />
  );
}
