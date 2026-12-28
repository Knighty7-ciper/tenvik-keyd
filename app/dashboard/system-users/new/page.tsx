import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

/** New staff accounts are invited from the Staff screen. */
export default function NewSystemUserPage() {
  redirect("/dashboard/system-users");
}
