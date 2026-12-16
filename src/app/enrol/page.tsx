import { EnrolSurface } from "@/components/enrol-surface";
import { parseEnrolRole } from "@/lib/auth/enrol-surface";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ role?: string }>;
}) {
  const params = await searchParams;
  return <EnrolSurface initialRole={parseEnrolRole(params.role)} />;
}
