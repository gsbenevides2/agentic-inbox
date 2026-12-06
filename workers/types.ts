// Copyright (c) 2026 Cloudflare, Inc.
// Licensed under the Apache 2.0 license found in the LICENSE file or at:
//     https://opensource.org/licenses/Apache-2.0

export interface Env extends Cloudflare.Env {
	POLICY_AUD: string;
	TEAM_DOMAIN: string;
	/** Opcional: URL base alternativa do OpenRouter (testes locais). */
	OPENROUTER_BASE_URL?: string;
	/** Opcional: aponta as chamadas do Google (OAuth e Gmail) para um servidor de teste. */
	GOOGLE_BASE_URL?: string;
}
