import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";
import { SectionLabel } from "@/components/analytics-panels";

export const dynamic = "force-dynamic";

export default async function AdvertisementsPage() {
  await requireStaff("/dashboard/advertisements");

  return (
    <>
      <PageHeader
        title="Advertisements"
        description="Promotional content shown on the hotspot portal and customer pages."
      />

      <SectionLabel>What this page will do</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Create, schedule and retire adverts that appear on the hotspot login
        page and the customer portal. Each advert has a title, body, image and
        an optional link. Today no adverts exist; this page will be the
        management surface for them.
      </p>

      <SectionLabel>Status</SectionLabel>
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Planned.
      </p>
    </>
  );
}
