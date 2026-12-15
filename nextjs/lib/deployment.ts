const namespace = process.env.NEXT_PUBLIC_DEPLOYMENT_NAMESPACE ?? "";

/**
 * Scopes browser storage and runtime caches when several deployments share an
 * origin. Production keeps the legacy, unprefixed keys so existing GitHub Pages
 * users retain their offline queue and settings.
 */
export function deploymentKey(key: string): string {
    return namespace ? `${namespace}:${key}` : key;
}
