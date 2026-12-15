import { DemoBanner } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { ProofBoard } from "@/components/proof-board";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-3">
        <DemoBanner />
        <h1 className="text-3xl font-extrabold">Public proof</h1>
        <ProofBoard />
      </div>
    </DemoProvider>
  );
}
