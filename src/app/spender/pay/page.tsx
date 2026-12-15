import { DemoBanner } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { SpenderPay } from "@/components/spender-pay";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-3">
        <DemoBanner />
        <h1 className="text-3xl font-extrabold">Pay</h1>
        <SpenderPay />
      </div>
    </DemoProvider>
  );
}
