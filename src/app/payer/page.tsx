import Link from "next/link";
import { DemoBanner, ScreenHead } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { PayerHome } from "@/components/payer-home";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-[14px]">
        <DemoBanner />
        <ScreenHead greet="Good morning, Ada" title="Your house money" />
        <PayerHome />
        <Link href="/enrol?role=payer" className="block py-1 text-center text-[15.5px] font-extrabold text-pine">
          Set up this phone as the payer →
        </Link>
      </div>
    </DemoProvider>
  );
}
