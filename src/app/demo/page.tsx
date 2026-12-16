import { DemoBanner, ScreenHead } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { JudgeDemo } from "@/components/judge-demo";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-[14px]">
        <DemoBanner />
        <ScreenHead greet="Seven steps, one shared example" title="Try HouseRules" />
        <JudgeDemo />
      </div>
    </DemoProvider>
  );
}
