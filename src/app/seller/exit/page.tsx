import { DemoBanner } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { SellerClaim } from "@/components/seller-claim";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-3">
        <DemoBanner />
        <h1 className="text-3xl font-extrabold">Seller exit</h1>
        <SellerClaim exit />
      </div>
    </DemoProvider>
  );
}
