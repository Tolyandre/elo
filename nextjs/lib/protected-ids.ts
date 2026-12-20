import { encodeId, type Base58ID } from "@/lib/id";

// Well-known rows the backend refuses to delete (ADR-40): a year-review stat
// is keyed on each id. The UI hides the delete action for them so nobody
// fills the confirm dialog only to be refused. The canonical UUIDs are the
// ones the schema migrations seed; keep in sync with
// elo-web-service/pkg/elo/year_review_ids.go.
export const PROTECTED_TAG_IDS: ReadonlySet<Base58ID> = new Set<Base58ID>([
    // «Марс»
    encodeId("01a2941a-a20c-7d08-b408-7c6e7fbcfe23"),
    // «Евро»
    encodeId("01a09d03-b49e-7799-ada3-6ffa44981686"),
    // «Взятки и избавление от карт»
    encodeId("01a09d04-cff6-7ef1-be97-267e89b470b1"),
]);
