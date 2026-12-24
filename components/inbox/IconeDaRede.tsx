import { FacebookLogo, InstagramLogo, WhatsappLogo } from "@/lib/ui/icons";

/** La red de un canal o de una conversación. Sin `platform`, WhatsApp. */
export function IconeDaRede({
  platform,
  size = 12,
  className,
}: {
  platform: string | null | undefined;
  size?: number;
  className?: string;
}) {
  const [Icone, nome] =
    platform === "instagram"
      ? [InstagramLogo, "Instagram"]
      : platform === "facebook"
        ? [FacebookLogo, "Messenger"]
        : [WhatsappLogo, "WhatsApp"];
  return <Icone size={size} className={className} role="img" aria-label={nome} />;
}
