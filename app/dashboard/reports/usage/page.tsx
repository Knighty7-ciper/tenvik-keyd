import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Usage report — Tenvik",
};

export default async function UsageReportPage() {
  await requireStaff("/dashboard/reports/usage");

  return (
    <>
      <PageHeader
        title="Usage report"
        description="Bandwidth and data consumption across subscribers and sites."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Data consumption by subscriber, plan and site. Includes peak usage,
        average session length and cap utilisation. The reports dashboard shows
        network utilisation; this page will drill into per-subscriber detail.
        Status: planned.
      </p>
    </>
  );
}
