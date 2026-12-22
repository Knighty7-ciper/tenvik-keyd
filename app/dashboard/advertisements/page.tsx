import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Advertisements — Tenvik",
};

export default async function AdvertisementsPage() {
  await requireStaff("/dashboard/advertisements");

  return (
    <>
      <PageHeader
        title="Advertisements"
        description="Promotional content shown on the hotspot portal and customer pages."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Create, schedule and retire adverts that appear on the hotspot login
        page and the customer portal. Each advert has a title, body, image and
        an optional link. No adverts exist today. Status: planned.
      </p>
    </>
  );
}
