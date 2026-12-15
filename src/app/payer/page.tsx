import { DemoBanner } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { PayerHome } from "@/components/payer-home";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-3">
        <DemoBanner />
        <h1 className="text-3xl font-extrabold">Payer home</h1>
        <PayerHome />
      </div>
    </DemoProvider>
  );
}
