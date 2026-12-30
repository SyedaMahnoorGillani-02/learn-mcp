const PAGE_HEADERS = {
	"Content-Type": "text/html; charset=utf-8",
	"Cache-Control": "no-store",
	"Content-Security-Policy":
		"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
	"X-Content-Type-Options": "nosniff",
};

export function loginPage(): Response {
	const html = `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title>Sign in | Stockroom Notes</title>
	<style>
		body { font-family: system-ui, sans-serif; max-width: 26rem; margin: 3rem auto; padding: 0 1rem; line-height: 1.5; }
		label { display: block; margin-top: 1rem; font-weight: 600; }
		input { width: 100%; box-sizing: border-box; padding: 0.5rem; margin-top: 0.25rem; }
		.actions { display: flex; gap: 0.75rem; margin-top: 1.25rem; }
		button { padding: 0.55rem 0.9rem; cursor: pointer; }
		#status { margin-top: 1rem; color: #8a1c1c; white-space: pre-wrap; }
		.hint { color: #555; font-size: 0.9rem; }
	</style>
</head>
<body>
	<h1>Stockroom Notes</h1>
	<p>Sign in or create an account to connect this MCP server.</p>
	<form>
		<label for="name">Name (for a new account)</label>
		<input id="name" name="name" autocomplete="name">
		<label for="email">Email</label>
		<input id="email" name="email" type="email" autocomplete="email" required>
		<label for="password">Password</label>
		<input id="password" name="password" type="password" autocomplete="current-password" required minlength="8">
		<p class="hint">Passwords need at least 8 characters.</p>
		<div class="actions">
			<button type="submit">Sign in</button>
			<button type="button" id="signup">Create account</button>
		</div>
		<p id="status" role="alert" hidden></p>
	</form>
	<script>
		const form = document.querySelector("form");
		const status = document.getElementById("status");
		const nameInput = document.getElementById("name");
		const emailInput = document.getElementById("email");
		const passwordInput = document.getElementById("password");

		function show(message) {
			status.textContent = message;
			status.hidden = false;
		}

		async function send(path, payload) {
			status.hidden = true;
			let response;
			try {
				response = await fetch(path, {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					credentials: "same-origin",
					body: JSON.stringify(payload),
				});
			} catch {
				show("Could not reach the sign-in server. Please try again.");
				return;
			}
			if (response.redirected) {
				window.location.href = response.url;
				return;
			}
			let data = {};
			try { data = await response.json(); } catch {}
			if (!response.ok) {
				show(data.message || "Sign in failed. Check your details and try again.");
				return;
			}
			if (data.redirect && data.url) {
				window.location.href = data.url;
				return;
			}
			const query = window.location.search.slice(1);
			if (query) {
				window.location.href = "/api/auth/oauth2/authorize?" + query;
				return;
			}
			show("You are signed in. You can close this window.");
		}

		form.addEventListener("submit", (event) => {
			event.preventDefault();
			const payload = {
				email: emailInput.value.trim(),
				password: passwordInput.value,
			};
			const query = window.location.search.slice(1);
			if (query) payload.oauth_query = query;
			send("/api/auth/sign-in/email", payload);
		});

		document.getElementById("signup").addEventListener("click", () => {
			const name = nameInput.value.trim();
			if (!name) {
				show("Please enter your name to create an account.");
				nameInput.focus();
				return;
			}
			const payload = {
				name,
				email: emailInput.value.trim(),
				password: passwordInput.value,
			};
			const query = window.location.search.slice(1);
			if (query) payload.oauth_query = query;
			send("/api/auth/sign-up/email", payload);
		});
	</script>
</body>
</html>`;
	return new Response(html, { headers: PAGE_HEADERS });
}

export function companyPage(): Response {
	const html = `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title>Choose a company | Stockroom Notes</title>
	<style>
		body { font-family: system-ui, sans-serif; max-width: 30rem; margin: 3rem auto; padding: 0 1rem; line-height: 1.5; }
		.card { border: 1px solid #ccc; border-radius: 8px; padding: 1rem 1.25rem; margin-top: 1rem; }
		.company { display: block; padding: 0.45rem 0; cursor: pointer; }
		.actions { margin-top: 1.25rem; }
		button { padding: 0.55rem 0.9rem; cursor: pointer; }
		#status { margin-top: 1rem; color: #8a1c1c; white-space: pre-wrap; }
	</style>
</head>
<body>
	<h1>Choose a company</h1>
	<p>Pick the company you want to use in this connection.</p>
	<form id="companies" class="card" hidden></form>
	<div class="actions">
		<button type="button" id="continue" hidden>Continue</button>
	</div>
	<p id="status" role="alert" hidden></p>
	<script>
		const list = document.getElementById("companies");
		const continueButton = document.getElementById("continue");
		const status = document.getElementById("status");

		function show(message) {
			status.textContent = message;
			status.hidden = false;
		}

		async function readJson(response) {
			try { return await response.json(); } catch { return {}; }
		}

		async function loadCompanies() {
			let response;
			try {
				response = await fetch("/api/auth/organization/list", {
					headers: { Accept: "application/json" },
					credentials: "same-origin",
				});
			} catch {
				show("Could not reach the sign-in server. Please try again.");
				return;
			}
			const data = await readJson(response);
			if (!response.ok) {
				show(data.message || "Could not load your companies. Please sign in again.");
				return;
			}
			const companies = Array.isArray(data) ? data : [];
			if (companies.length === 0) {
				show("Your account is not a member of any company yet. Ask your administrator to add you, then try again.");
				return;
			}
			for (const company of companies) {
				const label = document.createElement("label");
				label.className = "company";
				const input = document.createElement("input");
				input.type = "radio";
				input.name = "company";
				input.value = company.id;
				label.append(input, " " + (company.name || company.id));
				list.append(label);
			}
			list.hidden = false;
			continueButton.hidden = false;
			if (companies.length === 1) {
				const only = list.querySelector("input");
				if (only) only.checked = true;
			}
		}

		async function chooseCompany() {
			status.hidden = true;
			const selected = document.querySelector('input[name="company"]:checked');
			if (!selected) {
				show("Choose a company to continue.");
				return;
			}

			let response;
			try {
				response = await fetch("/api/auth/organization/set-active", {
					method: "POST",
					headers: { "Content-Type": "application/json", Accept: "application/json" },
					credentials: "same-origin",
					body: JSON.stringify({ organizationId: selected.value }),
				});
			} catch {
				show("Could not reach the sign-in server. Please try again.");
				return;
			}
			let data = await readJson(response);
			if (!response.ok) {
				show(data.message || "Could not select that company. Please try again.");
				return;
			}

			const query = window.location.search.slice(1);
			try {
				response = await fetch("/api/auth/oauth2/continue", {
					method: "POST",
					headers: { "Content-Type": "application/json", Accept: "application/json" },
					credentials: "same-origin",
					body: JSON.stringify({ postLogin: true, ...(query ? { oauth_query: query } : {}) }),
				});
			} catch {
				show("Could not reach the sign-in server. Please try again.");
				return;
			}
			if (response.redirected) {
				window.location.href = response.url;
				return;
			}
			data = await readJson(response);
			if (!response.ok) {
				show(data.message || "Could not continue signing in. Please start again.");
				return;
			}
			if (data.redirect && data.url) {
				window.location.href = data.url;
				return;
			}
			show("Could not continue signing in. Please start again.");
		}

		continueButton.addEventListener("click", chooseCompany);
		loadCompanies();
	</script>
</body>
</html>`;
	return new Response(html, { headers: PAGE_HEADERS });
}

export function consentPage(): Response {
	const html = `<!doctype html>
<html lang="en">
<head>
	<meta charset="utf-8">
	<meta name="viewport" content="width=device-width, initial-scale=1">
	<title>Allow access | Stockroom Notes</title>
	<style>
		body { font-family: system-ui, sans-serif; max-width: 30rem; margin: 3rem auto; padding: 0 1rem; line-height: 1.5; }
		.card { border: 1px solid #ccc; border-radius: 8px; padding: 1rem 1.25rem; }
		.actions { display: flex; gap: 0.75rem; margin-top: 1.25rem; }
		button { padding: 0.55rem 0.9rem; cursor: pointer; }
		#status { margin-top: 1rem; color: #8a1c1c; white-space: pre-wrap; }
		code { word-break: break-all; }
	</style>
</head>
<body>
	<h1>Allow access to Stockroom Notes</h1>
	<div class="card">
		<p><strong>Application:</strong> <code id="client"></code></p>
		<p><strong>Requested permissions:</strong> <span id="scopes"></span></p>
	</div>
	<div class="actions">
		<button type="button" id="allow">Allow</button>
		<button type="button" id="deny">Deny</button>
	</div>
	<p id="status" role="alert" hidden></p>
	<script>
		const params = new URLSearchParams(window.location.search);
		const status = document.getElementById("status");
		document.getElementById("client").textContent = params.get("client_id") || "Unknown application";
		const requestedScopes = (params.get("scope") || "").split(" ").filter(Boolean);
		document.getElementById("scopes").textContent = requestedScopes.length
			? requestedScopes.join(", ")
			: "No permissions listed";

		async function decide(accept) {
			status.hidden = true;
			let response;
			try {
				response = await fetch("/api/auth/oauth2/consent", {
					method: "POST",
					headers: { "Content-Type": "application/json" },
					credentials: "same-origin",
					body: JSON.stringify({
						accept,
						oauth_query: window.location.search.slice(1),
					}),
				});
			} catch {
				status.textContent = "Could not reach the sign-in server. Please try again.";
				status.hidden = false;
				return;
			}
			let data = {};
			try { data = await response.json(); } catch {}
			if (!response.ok) {
				status.textContent = data.message || "Consent could not be completed. Please sign in again.";
				status.hidden = false;
				return;
			}
			if (data.redirect && data.url) {
				window.location.href = data.url;
				return;
			}
			status.textContent = "Consent could not be completed.";
			status.hidden = false;
		}

		document.getElementById("allow").addEventListener("click", () => decide(true));
		document.getElementById("deny").addEventListener("click", () => decide(false));
	</script>
</body>
</html>`;
	return new Response(html, { headers: PAGE_HEADERS });
}
