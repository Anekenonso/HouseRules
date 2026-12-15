import { DemoBanner } from "@/components/ui";
import { DemoProvider } from "@/components/demo-state";
import { JudgeDemo } from "@/components/judge-demo";

export default function Page() {
  return (
    <DemoProvider>
      <div className="space-y-3">
        <DemoBanner />
        <h1 className="text-3xl font-extrabold">Judge demo</h1>
        <JudgeDemo />
      </div>
    </DemoProvider>
  );
}
