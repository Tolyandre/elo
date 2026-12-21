"use client"

import { QRCodeSVG } from "qrcode.react"

import { cn } from "@/lib/utils"

/**
 * A QR code on a white tile. A phone camera needs dark modules on a light
 * background whatever the theme, so the colors are fixed here rather than
 * taken from the theme-aware tokens; the padding is the quiet zone scanners
 * expect around the code.
 */
function QrCodeImage({
    value,
    size = 220,
    title = "QR-код",
    className,
}: {
    value: string
    size?: number
    title?: string
    className?: string
}) {
    return (
        <div className={cn("inline-block rounded-lg bg-white p-3", className)}>
            <QRCodeSVG
                value={value}
                size={size}
                // Level M survives a glare spot or a fingerprint on the screen.
                level="M"
                fgColor="#000000"
                bgColor="#ffffff"
                marginSize={0}
                title={title}
            />
        </div>
    )
}

export { QrCodeImage }
