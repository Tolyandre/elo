/** True when the URL lives inside the deploy root at a path-segment boundary. A plain string prefix is not enough ("/elo.txt" starts with "/elo"!). */
export function urlWithinBasePath(url: string, basePath: string): boolean {
    if (basePath === "" || basePath === "/") return true;
    const pathname = new URL(url, "http://deploy.invalid").pathname;
    return pathname === basePath || pathname.startsWith(`${basePath}/`);
}
