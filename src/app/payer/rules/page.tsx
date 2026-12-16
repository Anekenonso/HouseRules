import { DemoBanner, ScreenHead } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { SetRules } from "@/components/set-rules";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-[14px]">
        <DemoBanner />
        <ScreenHead greet="Ada sets the rules" title="Set the rules" />
        <SetRules />
      </div>
    </DemoProvider>
  );
}
