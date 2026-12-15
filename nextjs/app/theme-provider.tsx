"use client"

import * as React from "react"
import { ThemeProvider as NextThemesProvider } from "next-themes"
import { deploymentKey } from "@/lib/deployment"

export function ThemeProvider({
  children,
  ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
  return <NextThemesProvider storageKey={deploymentKey("theme")} {...props}>{children}</NextThemesProvider>
}