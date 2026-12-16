import { DemoBanner, ScreenHead } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { SpenderPay } from "@/components/spender-pay";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-[14px]">
        <DemoBanner />
        <ScreenHead greet="Chidi’s phone" title="Pay a seller" />
        <SpenderPay />
      </div>
    </DemoProvider>
  );
}
