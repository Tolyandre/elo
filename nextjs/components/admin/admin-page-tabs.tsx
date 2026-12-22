"use client";

import type { ReactNode } from "react";
import type { AuditEntityType } from "@/app/api";
import type { AuditNameResolver } from "@/lib/audit-display";
import type { Base58ID } from "@/lib/id";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AuditLog } from "@/components/audit/audit-log";

/**
 * Shared layout of the admin pages: the page's existing content on the main
 * tab and the entity-type's audit log (latest first) on the last tab. The
 * audit tab mounts lazily — the feed is fetched only when opened.
 */
export function AdminPageTabs({
    entityType,
    entityId,
    resolveName,
    mainLabel = "Основное",
    extraTab,
    children,
    value,
    onValueChange,
}: {
    entityType: AuditEntityType | AuditEntityType[];
    /** Narrow the log to one entity (club detail page); omit for the type-wide feed. */
    entityId?: Base58ID;
    /** Names for an entity type no app-wide context holds — the page's own list (users). */
    resolveName?: AuditNameResolver;
    mainLabel?: string;
    /** Optional middle tab between the main tab and the audit log (e.g. games → tags). */
    extraTab?: { label: string; content: ReactNode };
    children: ReactNode;
    /** Controlled active tab (e.g. to scope a header action to one tab); omit for uncontrolled. */
    value?: string;
    onValueChange?: (value: string) => void;
}) {
    return (
        <Tabs defaultValue="main" value={value} onValueChange={onValueChange} className="mt-4">
            <TabsList>
                <TabsTrigger value="main">{mainLabel}</TabsTrigger>
                {extraTab && <TabsTrigger value="extra">{extraTab.label}</TabsTrigger>}
                <TabsTrigger value="audit">Журнал</TabsTrigger>
            </TabsList>
            <TabsContent value="main">{children}</TabsContent>
            {extraTab && <TabsContent value="extra">{extraTab.content}</TabsContent>}
            <TabsContent value="audit">
                <AuditLog entityType={entityType} entityId={entityId} resolveName={resolveName} />
            </TabsContent>
        </Tabs>
    );
}
