import { DemoBanner } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { SetRules } from "@/components/set-rules";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-3">
        <DemoBanner />
        <h1 className="text-3xl font-extrabold">Rules</h1>
        <SetRules />
      </div>
    </DemoProvider>
  );
}
