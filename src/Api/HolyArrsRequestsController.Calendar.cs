using System.Text.Json.Nodes;
using Jellyfin.Data.Enums;
using MediaBrowser.Controller.Entities;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.HolyArrsRequests.Api;

/// <summary>The Calendar tab, download progress on Jellyfin posters, and the admin link to HolyArrs.</summary>
public partial class HolyArrsRequestsController
{
    private static readonly object ProgressLock = new();
    private static DateTime _progressAt = DateTime.MinValue;
    private static List<ProgressRow> _progress = new();

    /// <summary>What the browser needs to decide which extras to show.</summary>
    [HttpGet("Info")]
    public async Task<ActionResult> Info()
    {
        var cfg = Plugin.Instance!.Configuration;
        var isAdmin = User.IsInRole("Administrator");
        var rules = RulesFor(CurrentUser());
        var web = string.IsNullOrWhiteSpace(cfg.HolyArrsWebUrl) ? cfg.HolyArrsUrl : cfg.HolyArrsWebUrl;
        return Ok(new
        {
            isAdmin,
            calendar = cfg.ShowCalendar,
            homeRows = cfg.ShowHomeRows,
            scores = ScoresEnabled,
            canRequest = rules.CanRequest,
            needsApproval = !rules.AutoApprove,
            waitingForAdmin = isAdmin ? await WaitingCount().ConfigureAwait(false) : 0,
            posterProgress = cfg.ShowPosterProgress,
            // Only admins get a link into HolyArrs; members can't sign in there anyway.
            holyArrsWebUrl = isAdmin && cfg.ShowAdminLink && !string.IsNullOrWhiteSpace(web) ? web.TrimEnd('/') : null
        });
    }

    /// <summary>Upcoming (and recent) episodes and movie release dates of titles HolyArrs keeps.</summary>
    [HttpGet("Calendar")]
    public async Task<ActionResult> Calendar([FromQuery] int? back, [FromQuery] int? ahead)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        var user = CurrentUser();
        if (user is null && !User.IsInRole("Administrator"))
        {
            return Unauthorized();
        }

        var today = DateTime.UtcNow.Date;
        var from = today.AddDays(-Math.Clamp(back ?? 14, 0, 60));
        var to = today.AddDays(Math.Clamp(ahead ?? 45, 1, 120));
        var data = await GetJson($"/api/v1/calendar?from={from:yyyy-MM-dd}&to={to:yyyy-MM-dd}").ConfigureAwait(false);
        if (data is null)
        {
            return StatusCode(502, new { error = "Could not reach HolyArrs." });
        }

        // One Jellyfin lookup per title and per episode.
        var titleCache = new Dictionary<string, (string? Mine, bool Anyone)>(StringComparer.Ordinal);
        var episodeCache = new Dictionary<string, string?>(StringComparer.Ordinal);
        (string? Mine, bool Anyone) Title(string kind, string tmdb)
        {
            var k = kind + ":" + tmdb;
            if (!titleCache.TryGetValue(k, out var hit))
            {
                var mine = FindJellyfinItem(kind, tmdb, user);
                hit = (mine, mine is not null || (user is not null && FindJellyfinItem(kind, tmdb, null) is not null));
                titleCache[k] = hit;
            }

            return hit;
        }

        var entries = new List<object>();
        foreach (var d in (data["dates"] as JsonArray) ?? new JsonArray())
        {
            var dateKind = Str(d?["kind"]);
            if (d is null || dateKind is not ("episode" or "cinema" or "digital" or "physical"))
            {
                continue;
            }

            var titleKind = dateKind == "episode" ? "show" : "movie";
            var tmdb = Str(d["tmdb"]);
            string? jellyfinId = null;
            string? episodeJellyfinId = null;
            if (!string.IsNullOrEmpty(tmdb))
            {
                var (mine, anyone) = Title(titleKind, tmdb);

                // Like Jellyfin itself: titles in a library this person can't open stay hidden.
                if (mine is null && anyone)
                {
                    continue;
                }

                jellyfinId = mine;
                var season = Int(d["season"]);
                var episode = Int(d["episode"]);
                if (mine is not null && dateKind == "episode" && season is not null && episode is not null)
                {
                    var ek = mine + ":" + season + ":" + episode;
                    if (!episodeCache.TryGetValue(ek, out episodeJellyfinId))
                    {
                        episodeJellyfinId = FindEpisode(Guid.Parse(mine), season.Value, episode.Value, user);
                        episodeCache[ek] = episodeJellyfinId;
                    }
                }
            }

            entries.Add(new
            {
                kind = dateKind,
                titleKind,
                tmdbId = tmdb,
                name = Str(d["name"]),
                year = Int(d["year"]),
                date = Str(d["date"]),
                airDay = Str(d["air_day"]),
                timed = d["timed"]?.GetValue<bool>() == true,
                season = Int(d["season"]),
                episode = Int(d["episode"]),
                episodeName = Str(d["episode_name"]),
                network = Str(d["network"]),
                runtime = Int(d["runtime"]),
                state = Str(d["state"]),
                image = WebImage(Str(d["still"])) ?? WebImage(Str(d["backdrop"])) ?? WebImage(Str(d["banner"])),
                poster = WebImage(Str(d["poster"])),
                jellyfinId,
                episodeJellyfinId
            });
        }

        return Ok(new { from = from.ToString("yyyy-MM-dd"), to = to.ToString("yyyy-MM-dd"), today = today.ToString("yyyy-MM-dd"), entries });
    }

    /// <summary>Active downloads by Jellyfin item, for progress bars on posters. Cached for a few seconds for everyone.</summary>
    [HttpGet("Progress")]
    public async Task<ActionResult> Progress()
    {
        var (ok, _) = CheckReady();
        if (!ok || !Plugin.Instance!.Configuration.ShowPosterProgress)
        {
            return Ok(new { items = Array.Empty<object>() });
        }

        lock (ProgressLock)
        {
            if (DateTime.UtcNow - _progressAt < TimeSpan.FromSeconds(4))
            {
                return Ok(new { items = _progress });
            }
        }

        var view = await GetJson("/api/v1/downloads/view?limit=150").ConfigureAwait(false);
        var rows = new Dictionary<string, ProgressRow>(StringComparer.Ordinal);
        var active = ((view?["downloads"] as JsonArray) ?? new JsonArray())
            .Where(d => d is not null && !FinishedPhases.Contains(Str(d["phase"]) ?? string.Empty))
            .ToList();

        var unknown = active.Select(d => Int(d!["title_id"]))
            .Where(t => t is not null && !TitleIds.ContainsKey(t.Value))
            .Select(t => t!.Value).Distinct().Take(25).ToList();
        await Task.WhenAll(unknown.Select(async t =>
        {
            var title = await GetJson($"/api/v1/titles/{t}").ConfigureAwait(false);
            var node = title?["title"] ?? title;
            if (node is not null)
            {
                TitleIds[t] = (Str(node["kind"]), Str(node["ids"]?["tmdb"]) ?? Str(node["tmdb_id"]));
            }
        })).ConfigureAwait(false);

        foreach (var d in active)
        {
            var tid = Int(d!["title_id"]);
            if (tid is null || !TitleIds.TryGetValue(tid.Value, out var ids) || string.IsNullOrEmpty(ids.Tmdb))
            {
                continue;
            }

            var kind = ids.Kind ?? Str(d["kind"]);
            if (kind is not ("movie" or "show"))
            {
                continue;
            }

            var jf = FindJellyfinItem(kind, ids.Tmdb!, null);
            if (jf is null)
            {
                continue;
            }

            var size = Long(d["size"]);
            var progress = Double(d["progress"]) ?? 0;
            var speed = Long(d["speed"]) ?? 0;
            long? eta = speed > 0 && size is not null ? (long)((1 - progress) * size.Value / speed) : null;
            var row = new ProgressRow(jf, Str(d["phase"]), Str(d["label"]), progress, eta, Str(d["covers"]));

            // A show with several downloads: show the one furthest from done.
            if (!rows.TryGetValue(jf, out var had) || progress < had.Progress)
            {
                rows[jf] = row;
            }
        }

        lock (ProgressLock)
        {
            _progress = rows.Values.ToList();
            _progressAt = DateTime.UtcNow;
            return Ok(new { items = _progress });
        }
    }

    private string? FindEpisode(Guid seriesId, int season, int episode, Jellyfin.Database.Implementations.Entities.User? user)
    {
        try
        {
            var query = user is null ? new InternalItemsQuery() : new InternalItemsQuery(user);
            query.AncestorIds = new[] { seriesId };
            query.IncludeItemTypes = new[] { BaseItemKind.Episode };
            query.ParentIndexNumber = season;
            query.IndexNumber = episode;
            query.Recursive = true;
            query.IsVirtualItem = false;
            query.Limit = 1;
            return _libraryManager.GetItemList(query).FirstOrDefault()?.Id.ToString("N");
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Episode lookup failed");
            return null;
        }
    }

    // HolyArrs's own artwork needs its API key, so only pass on pictures a browser can load (TMDB).
    private static string? WebImage(string? url) =>
        url is not null && url.StartsWith("https://", StringComparison.OrdinalIgnoreCase) ? url : null;

    private sealed record ProgressRow(string JellyfinId, string? Phase, string? Label, double Progress, long? EtaSeconds, string? Covers);
}
