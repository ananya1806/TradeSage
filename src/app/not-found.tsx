import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { NotFoundRedirect } from "@/components/NotFoundRedirect";

export const metadata = { title: "Page not found" };

/**
 * Unknown URLs: signed-in users go straight to their dashboard; everyone else is sent to the
 * landing page (client-side, with a guard so a missing landing page can never cause a loop).
 */
export default async function NotFound() {
  if (await getCurrentUser().catch(() => null)) redirect("/dashboard");
  return <NotFoundRedirect />;
}
