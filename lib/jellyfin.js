"use strict";

const TIMEOUT_MS = 10000;
// Sessions idle longer than this are considered gone
const ACTIVE_WITHIN_SECONDS = 960;

function createClient({ url, apiKey }, fetchImpl = fetch) {
	async function get(path, params = {}) {
		const query = new URLSearchParams(params).toString();
		let response;

		try {
			response = await fetchImpl(`${url}${path}${query ? `?${query}` : ""}`, {
				headers: {
					Accept: "application/json",
					Authorization: `MediaBrowser Token="${apiKey}"`,
				},
				signal: AbortSignal.timeout(TIMEOUT_MS),
			});
		} catch (error) {
			const reason =
				error.name === "TimeoutError" ? "request timed out" : error.cause?.code || error.message;
			throw new Error(`Could not reach Jellyfin: ${reason}`);
		}

		if (response.status === 401 || response.status === 403) {
			throw new Error("Jellyfin rejected the API key");
		}

		if (!response.ok) {
			throw new Error(`Jellyfin returned HTTP ${response.status}`);
		}

		try {
			return await response.json();
		} catch {
			throw new Error("Jellyfin returned an invalid response. Is the URL correct?");
		}
	}

	return {
		sessions: () => get("/Sessions", { activeWithinSeconds: ACTIVE_WITHIN_SECONDS }),

		async findUser(name) {
			const users = await get("/Users");
			const user = users.find((u) => u.Name.toLowerCase() === name.toLowerCase());

			if (!user) {
				throw new Error(`Jellyfin user "${name}" was not found`);
			}

			return user;
		},

		latest: (userId, type, limit) =>
			get("/Items/Latest", { userId, includeItemTypes: type, limit }),

		async nextUp(userId, limit) {
			return (await get("/Shows/NextUp", { userId, limit })).Items;
		},

		async upcoming(userId, limit) {
			return (await get("/Shows/Upcoming", { userId, limit })).Items;
		},

		async search(userId, searchTerm, types, limit) {
			const result = await get("/Items", {
				userId,
				searchTerm,
				limit,
				recursive: true,
				includeItemTypes: types,
				fields: "Overview,Genres,ChildCount,RecursiveItemCount",
			});

			return result.Items;
		},

		counts: () => get("/Items/Counts"),
	};
}

module.exports = { createClient };
