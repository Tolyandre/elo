"use client";

import type { ComponentType, ReactNode } from "react";
import { QrCode } from "lucide-react";
import { SiGoogle } from "@icons-pack/react-simple-icons";
import type { AuthType } from "@/app/api";
import { cn } from "@/lib/utils";

type IconProps = { className?: string; "aria-hidden"?: boolean | "true" | "false" };

// How an account authenticates (ADR-43), and the icon that marks it: the
// Google "G" for a provider account, a QR code for a delegated one (issued by
// QR code, vouched for by another user). Another provider adds a row here.
// The sizes are relative to the name's font: the brand glyph fills its box,
// lucide's does not, so the QR code gets a larger box to read the same.
// `align` hangs the box below the text baseline so its middle sits on the
// middle of the capitals — see UserName for why the icon is placed from the
// baseline instead of being centred.
const AUTH_TYPE_META: Record<AuthType, { label: string; size: string; align: string; Icon: ComponentType<IconProps> }> = {
    google: { label: "Вход через Google", size: "h-[1.1em] w-[1.1em]", align: "align-[-0.2em]", Icon: (props) => <SiGoogle title="" {...props} /> },
    delegated: { label: "Вход по QR-коду, по доверенности", size: "h-[1.3em] w-[1.3em]", align: "align-[-0.3em]", Icon: QrCode },
};

/** Narrows an untyped wire value (an SSE payload field) to an auth type. */
export function toAuthType(raw: unknown): AuthType | undefined {
    return raw === "google" || raw === "delegated" ? raw : undefined;
}

/** The icon of an account's auth type, with the type as its accessible name. */
export function AuthTypeIcon({ authType, className }: { authType: AuthType; className?: string }) {
    const { label, size, align, Icon } = AUTH_TYPE_META[authType];
    return (
        // A line box of its own, so the icon has a real baseline to align by:
        // an icon that is a flex item has none, and its bottom edge is used
        // instead.
        <span className={cn("inline-block shrink-0", className)} role="img" aria-label={label} title={label}>
            <Icon className={cn(size, align, "inline-block")} aria-hidden />
        </span>
    );
}

/**
 * A user's name preceded by the icon of its account type — use at every place
 * a user name is shown (ADR-43), so a delegated "<player> по доверенности
 * <user>" is told apart from a Google account at a glance.
 */
export function UserName({
    name,
    authType,
    className,
}: {
    name: ReactNode;
    authType?: AuthType | null;
    className?: string;
}) {
    return (
        // items-baseline, not items-center: a line aligns this inline-flex box
        // by the baseline of its first item — the icon — so centring the items
        // hands the surrounding text the icon's bottom edge in place of the
        // name's baseline and lifts the name above its neighbours (the audit
        // row, toasts, the match history line). Aligned by baseline, the icon
        // keeps its place next to the text and the name keeps its own.
        <span className={cn("inline-flex min-w-0 items-baseline gap-1", className)}>
            {authType && <AuthTypeIcon authType={authType} />}
            {/* Names wrap rather than truncate: a delegated one («<player> по
                доверенности <granter>») is long, and the menu item, the audit
                row and the admin lists all have room below, not beside. */}
            <span className="min-w-0 break-words">{name}</span>
        </span>
    );
}
