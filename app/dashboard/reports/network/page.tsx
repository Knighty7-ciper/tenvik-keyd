import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Network report — Tenvik",
};

export default async function NetworkReportPage() {
  await requireStaff("/dashboard/reports/network");

  return (
    <>
      <PageHeader
        title="Network report"
        description="Network performance, uptime and capacity across sites and routers."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Network health over time: uptime per router, capacity utilisation,
        session counts and traffic peaks by site. The analytics page covers the
        current window; this page will provide historical trends and alerts.
        Status: planned.
      </p>
    </>
  );
}
