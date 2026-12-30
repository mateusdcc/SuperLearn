import { useInvestigationStore } from "@/store/useInvestigationStore";
import { resolvePassageText } from "./passageModel";
import { toast } from "sonner";
import { copyPassage } from "./passageModel";
import type { PassageReference } from "@/types/passages";

export function copyPassageWithToast(ref: PassageReference, embed = false) {
  setActivePassage(ref);
  void copyPassage(ref, embed).then(
    () => toast.success(embed ? "Passage embed copied" : "Passage link copied"),
    () => toast.error("Could not access clipboard"),
  );
}

let activePassage: PassageReference | undefined;
export function setActivePassage(ref: PassageReference) { activePassage = ref; }
export function getActivePassage() {
  const store = useInvestigationStore.getState();
  return activePassage && resolvePassageText(activePassage, store.cases, store.sessions) !== undefined ? activePassage : undefined;
}
