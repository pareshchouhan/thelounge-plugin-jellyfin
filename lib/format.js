"use strict";

const BOLD = "\x02";
const TICKS_PER_SECOND = 10_000_000;

// Strips control characters so media metadata cannot inject line breaks or IRC formatting
function clean(text) {
	return String(text ?? "")
		.replace(/[\x00-\x1f\x7f]+/g, " ")
		.trim();
}

function truncate(text, max) {
	return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

function bold(text) {
	return `${BOLD}${clean(text)}${BOLD}`;
}

function duration(ticks) {
	const total = Math.floor((ticks || 0) / TICKS_PER_SECOND);
	const hours = Math.floor(total / 3600);
	const minutes = Math.floor((total % 3600) / 60);
	const seconds = String(total % 60).padStart(2, "0");

	return hours
		? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
		: `${minutes}:${seconds}`;
}

function episodeCode(item) {
	if (item.IndexNumber === undefined || item.IndexNumber === null) {
		return "";
	}

	const pad = (n) => String(n).padStart(2, "0");
	const season = item.ParentIndexNumber ?? null;
	const end = item.IndexNumberEnd ? `-E${pad(item.IndexNumberEnd)}` : "";

	return `${season === null ? "" : `S${pad(season)}`}E${pad(item.IndexNumber)}${end}`;
}

function title(item) {
	if (item.Type === "Episode") {
		return [bold(item.SeriesName), episodeCode(item), clean(item.Name)].filter(Boolean).join(" - ");
	}

	if (item.Type === "Audio") {
		const artists = clean((item.Artists || []).join(", "));
		const album = item.Album ? ` (${clean(item.Album)})` : "";

		return `${artists ? `${artists} - ` : ""}${bold(item.Name)}${album}`;
	}

	if (item.Type === "TvChannel" && item.CurrentProgram) {
		return `${bold(item.CurrentProgram.Name)} on ${clean(item.Name)}`;
	}

	return `${bold(item.Name)}${item.ProductionYear ? ` (${item.ProductionYear})` : ""}`;
}

function nowPlaying(session) {
	const item = session.NowPlayingItem;
	const state = session.PlayState || {};
	const verb = item.Type === "Audio" ? "is listening to" : "is watching";
	let progress = "";

	if (item.RunTimeTicks) {
		progress = ` [${duration(state.PositionTicks)} / ${duration(item.RunTimeTicks)}]`;
	}

	return `${verb} ${title(item)}${progress}${state.IsPaused ? " (paused)" : ""}`;
}

function session(entry) {
	const where = [entry.Client, entry.DeviceName].filter(Boolean).map(clean).join(" on ");

	return `${clean(entry.UserName)} ${nowPlaying(entry)}${where ? ` via ${where}` : ""}`;
}

function listItem(item) {
	if (item.Type === "Series") {
		const unplayed = item.UserData?.UnplayedItemCount;

		return `${title(item)}${unplayed ? ` - ${unplayed} unwatched` : ""}`;
	}

	return title(item);
}

function upcomingItem(item) {
	const date = item.PremiereDate ? `${item.PremiereDate.slice(0, 10)}: ` : "";

	return `${date}${title(item)}`;
}

function details(item) {
	const facts = [];

	if (item.CommunityRating) {
		facts.push(`★ ${item.CommunityRating.toFixed(1)}`);
	}

	if (item.OfficialRating) {
		facts.push(clean(item.OfficialRating));
	}

	if (item.Genres?.length) {
		facts.push(clean(item.Genres.join(", ")));
	}

	if (item.Type === "Series") {
		if (item.Status) {
			facts.push(clean(item.Status));
		}

		if (item.ChildCount) {
			facts.push(`Seasons: ${item.ChildCount}`);
		}

		if (item.RecursiveItemCount) {
			facts.push(`Episodes: ${item.RecursiveItemCount}`);
		}
	} else if (item.RunTimeTicks) {
		facts.push(duration(item.RunTimeTicks));
	}

	const lines = [title(item)];

	if (facts.length) {
		lines.push(facts.join(" | "));
	}

	if (item.Overview) {
		lines.push(truncate(clean(item.Overview), 350));
	}

	return lines;
}

module.exports = {
	clean,
	duration,
	title,
	nowPlaying,
	session,
	listItem,
	upcomingItem,
	details,
};
