import { DemoBanner } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { SellerClaim } from "@/components/seller-claim";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-[14px]">
        <DemoBanner />
        <h1 className="text-[27px] font-extrabold leading-[1.05]">Seller exit</h1>
        <SellerClaim exit />
      </div>
    </DemoProvider>
  );
}
