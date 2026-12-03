export function normalizeTextureId(value) {
    return typeof value === "string" && /^tex-[a-f0-9]{64}$/.test(value) ? value : undefined;
}
