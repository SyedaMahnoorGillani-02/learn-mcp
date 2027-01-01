export const MIN_AUTH_SECRET_LENGTH = 32;

// Better Auth falls back to a built-in secret when none is given and only warns
// on short secrets outside production. Fail closed before it can do either.
export function requireAuthSecret(secret: unknown): string {
	if (typeof secret !== "string" || secret.trim().length === 0) {
		throw new Error("BETTER_AUTH_SECRET is not configured.");
	}
	if (secret.length < MIN_AUTH_SECRET_LENGTH) {
		throw new Error(
			`BETTER_AUTH_SECRET must be at least ${MIN_AUTH_SECRET_LENGTH} characters.`,
		);
	}
	return secret;
}
