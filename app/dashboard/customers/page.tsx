import { redirect } from "next/navigation";

/** Subscribers are the one customer list. Keep old links working. */
export default function CustomersRedirect() {
  redirect("/dashboard/subscribers");
}
