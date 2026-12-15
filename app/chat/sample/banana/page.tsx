import { SampleLesson } from "@/components/sample-lesson";

// A nested route cannot shadow a saved /chat/[id] or be used as its file ID.
export default function SamplePage() {
	return <SampleLesson />;
}
