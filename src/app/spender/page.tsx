import { DemoBanner } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { SpenderHome } from "@/components/spender-home";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-3">
        <DemoBanner />
        <h1 className="text-3xl font-extrabold">Spender</h1>
        <SpenderHome />
      </div>
    </DemoProvider>
  );
}
