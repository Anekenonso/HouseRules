import Link from "next/link";
import { DemoBanner, ScreenHead } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { SpenderHome } from "@/components/spender-home";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-4">
        <DemoBanner />
        <ScreenHead greet="Chidi’s phone" title="Money you can spend" />
        <SpenderHome />
        <Link href="/enrol?role=spender" className="block py-1 text-center text-sm font-semibold text-pine">
          Set up this phone for Chidi →
        </Link>
      </div>
    </DemoProvider>
  );
}
