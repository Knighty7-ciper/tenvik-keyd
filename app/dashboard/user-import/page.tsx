import { requireStaff } from "@/lib/auth";
import { PageHeader } from "@/components/ui";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Import users — Tenvik",
};

export default async function UserImportPage() {
  await requireStaff("/dashboard/user-import");

  return (
    <>
      <PageHeader
        title="Import users"
        description="Bulk import subscribers from a spreadsheet."
      />
      <p className="text-[13px] leading-relaxed text-zinc-500">
        Upload a CSV file to create multiple subscribers at once. Map columns
        to fields (name, phone, email, plan, site) and preview before
        committing. Errors are reported per row. Status: planned.
      </p>
    </>
  );
}
