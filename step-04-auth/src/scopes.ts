export const NOTES_READ_SCOPE = "notes:read";
export const NOTES_WRITE_SCOPE = "notes:write";

export function hasScope(scopes: readonly string[], required: string): boolean {
	return scopes.includes(required);
}

export function missingScopeMessage(required: string): string {
	return `Permission denied: this action needs the "${required}" scope. Reconnect and approve that permission, then try again.`;
}
