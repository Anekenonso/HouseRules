import Link from "next/link";
import { DemoBanner, ScreenHead } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { SellerClaim } from "@/components/seller-claim";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-[14px]">
        <DemoBanner />
        <ScreenHead greet="Adaeze Fabrics — opened from a link" title="Your money" />
        <SellerClaim />
        <Link href="/enrol?role=seller" className="block py-1 text-center text-[15.5px] font-extrabold text-pine">
          Set up this phone as the seller →
        </Link>
      </div>
    </DemoProvider>
  );
}
