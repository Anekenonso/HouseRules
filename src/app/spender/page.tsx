import Link from "next/link";
import { DemoBanner } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { SpenderHome } from "@/components/spender-home";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-3">
        <DemoBanner />
        <Link href="/enrol?role=spender" className="block rounded-2xl border-2 border-pine bg-white px-5 py-3 text-center text-sm font-bold text-pine-dark">
          Enrol this phone as Spender — passkey / PIN →
        </Link>
        <h1 className="text-3xl font-extrabold">Spender</h1>
        <SpenderHome />
      </div>
    </DemoProvider>
  );
}
