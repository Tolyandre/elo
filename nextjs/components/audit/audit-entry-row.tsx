"use client";

import { Plus, Pencil, Trash2 } from "lucide-react";
import type { AuditAction, AuditEntry } from "@/app/api";
import { auditEntityName, auditIsExpandable, auditPredicate, type AuditNameResolver } from "@/lib/audit-display";
import { formatDateTime } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import {
    Accordion,
    AccordionContent,
    AccordionItem,
    AccordionTrigger,
} from "@/components/ui/accordion";
import { AuditEntryDetailsView } from "./audit-entry-details";
import { UserName } from "@/components/user-name";
import { useAuditEntityName } from "./use-audit-entity-name";

const ACTION_ICON: Record<AuditAction, typeof Plus> = {
    created: Plus,
    updated: Pencil,
    deleted: Trash2,
};

/**
 * One audit event: action icon, "кто · что · когда" summary line. Rows with a
 * details payload (renames, match edits) expand via accordion; the summary is
 * the collapsed state, so who/date are always visible. `resolveName` is a
 * name source for an entity type no app-wide context holds (the users page:
 * the accounts).
 */
export function AuditEntryRow({
    entry,
    className,
    resolveName,
}: {
    entry: AuditEntry;
    className?: string;
    resolveName?: AuditNameResolver;
}) {
    const Icon = ACTION_ICON[entry.action];
    const resolveEntityName = useAuditEntityName(resolveName);
    // Unresolvable names (deleted entity, no list anywhere) degrade to the
    // plain entity id, rendered quietly after the summary.
    const entity = auditEntityName(entry, resolveEntityName);
    const summary = (
        <>
            <UserName name={entry.actor_name ?? ""} authType={entry.actor_auth_provider} className="font-medium" />{" "}
            <span>
                {auditPredicate(entry)}
                {entity && (entity.authType ? (
                    // A user account is named through `UserName` (ADR-43). The
                    // quotes sit inside the name: a line may break before the
                    // icon, never between the quotes and the name.
                    <>
                        {" "}
                        <UserName name={`«${entity.name}»`} authType={entity.authType} />
                    </>
                ) : (
                    ` «${entity.name}»`
                ))}
            </span>
            {entity === undefined && (
                <span className="font-mono text-xs text-muted-foreground">{entry.entity_id}</span>
            )}
        </>
    );
    const meta = (
        <span className="text-sm text-muted-foreground">{formatDateTime(entry.created_at)}</span>
    );

    if (!auditIsExpandable(entry)) {
        return (
            <div className={cn("flex items-start gap-2 py-3", className)}>
                <Icon className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                <div className="flex flex-1 flex-wrap items-baseline gap-x-2">
                    {summary}
                    {meta}
                </div>
            </div>
        );
    }

    return (
        <Accordion type="single" collapsible className={cn("border-b-0", className)}>
            <AccordionItem value="details" className="border-b-0">
                {/* font-normal keeps the collapsed line at the same weight as
                    the non-expandable rows — the trigger's default font-medium
                    made "переименовал" render bolder than "изменил". */}
                <AccordionTrigger className="py-3 font-normal hover:no-underline">
                    <span className="flex items-start gap-2">
                        <Icon className="mt-1 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                        <span className="flex flex-wrap items-baseline gap-x-2 text-left">
                            {summary}
                            {meta}
                        </span>
                    </span>
                </AccordionTrigger>
                <AccordionContent>
                    <AuditEntryDetailsView entry={entry} />
                </AccordionContent>
            </AccordionItem>
        </Accordion>
    );
}
