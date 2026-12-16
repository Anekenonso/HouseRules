import { DemoBanner, ScreenHead } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { ProofBoard } from "@/components/proof-board";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-[14px]">
        <DemoBanner />
        <ScreenHead greet="Anyone with the link can check this" title="Payment receipt" />
        <ProofBoard />
      </div>
    </DemoProvider>
  );
}
