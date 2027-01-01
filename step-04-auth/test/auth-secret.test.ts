import { describe, expect, it } from "vite-plus/test";
import {
	MIN_AUTH_SECRET_LENGTH,
	requireAuthSecret,
} from "../src/auth-secret.ts";

describe("requireAuthSecret", () => {
	it("rejects missing, non-string, empty and whitespace-only secrets", () => {
		for (const value of [
			undefined,
			null,
			"",
			"   ",
			"\t\n".repeat(20),
			12345678901234567890123456789012,
		]) {
			expect(() => requireAuthSecret(value)).toThrow(
				"BETTER_AUTH_SECRET is not configured.",
			);
		}
	});

	it("rejects secrets shorter than 32 characters without revealing the value", () => {
		const shortSecrets = [
			"w".repeat(MIN_AUTH_SECRET_LENGTH - 1),
			"short-secret-for-test-only-123",
		];
		for (const secret of shortSecrets) {
			expect(secret.length).toBeLessThan(MIN_AUTH_SECRET_LENGTH);
			let caught: unknown;
			try {
				requireAuthSecret(secret);
			} catch (error) {
				caught = error;
			}
			expect(caught).toBeInstanceOf(Error);
			const message = (caught as Error).message;
			expect(message).toBe(
				`BETTER_AUTH_SECRET must be at least ${MIN_AUTH_SECRET_LENGTH} characters.`,
			);
			expect(message).not.toContain(secret);
		}
	});

	it("accepts exactly 32 characters and longer values without changing them", () => {
		const exact = "a".repeat(MIN_AUTH_SECRET_LENGTH);
		expect(requireAuthSecret(exact)).toBe(exact);

		const long = "  spaced-secret-value-for-test-123456  ";
		expect(long.length).toBeGreaterThan(MIN_AUTH_SECRET_LENGTH);
		expect(requireAuthSecret(long)).toBe(long);
	});
});
