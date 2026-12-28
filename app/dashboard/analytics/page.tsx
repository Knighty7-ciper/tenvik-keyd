import { redirect } from "next/navigation";

/**
 * The churn and cohort charts are retired from the interface. Reports now
 * holds the practical office reports; old bookmarks land there.
 */
export default function AnalyticsPage() {
  redirect("/dashboard/reports");
}
