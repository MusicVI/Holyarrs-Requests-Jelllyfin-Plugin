using System.Net.Http.Headers;
using System.Text.Json.Nodes;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.Movies;
using MediaBrowser.Controller.Entities.TV;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.HolyArrsRequests.Api;

/// <summary>The Requests tab: HolyArrs asks and downloads, for the signed-in user or (admins) everyone.</summary>
public partial class HolyArrsRequestsController
{
    // HolyArrs title id -> (kind, TMDB id), for downloads that have no request (and so no poster).
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<int, (string? Kind, string? Tmdb)> TitleIds = new();

    private static readonly HashSet<string> FinishedPhases = new(StringComparer.Ordinal) { "done", "failed", "removed", "vanished" };

    /// <summary>Downloads and requests. Members see what they asked for through Jellyfin (or every request, when the admin allows it); admins can see everything.</summary>
    [HttpGet("Activity")]
    public async Task<ActionResult> Activity([FromQuery] string? scope)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        // A signed-in user, or an admin-level API key (scripts).
        var user = CurrentUser();
        if (user is null && !User.IsInRole("Administrator"))
        {
            return Unauthorized();
        }

        var userName = user?.Username ?? "API key";

        var isAdmin = User.IsInRole("Administrator");
        // Members see everyone's requests (read-only) when the admin turned that on.
        var canSeeEveryone = isAdmin || Plugin.Instance!.Configuration.ShowEveryoneRequests;
        var everyone = canSeeEveryone && scope != "mine";

        var asksTask = GetJson("/api/v1/asks?limit=500");
        var viewTask = GetJson("/api/v1/downloads/view?limit=150");
        var logTask = ReadLog();
        var reasonsTask = Reasons();
        await Task.WhenAll(asksTask, viewTask, logTask, reasonsTask).ConfigureAwait(false);
        var reasons = reasonsTask.Result;
        if (asksTask.Result is null)
        {
            return StatusCode(502, new { error = "Could not reach HolyArrs." });
        }

        var askers = Askers(logTask.Result);

        bool Mine(string key) => askers.TryGetValue(key, out var who) && who.Contains(userName, StringComparer.OrdinalIgnoreCase);

        // Active download per title, to show progress on its request.
        var downloads = (viewTask.Result?["downloads"] as JsonArray) ?? new JsonArray();
        var activeByTitle = new Dictionary<int, JsonNode>();
        foreach (var d in downloads)
        {
            var tid = Int(d?["title_id"]);
            if (d is not null && tid is not null && !FinishedPhases.Contains(Str(d["phase"]) ?? string.Empty) && !activeByTitle.ContainsKey(tid.Value))
            {
                activeByTitle[tid.Value] = d;
            }
        }

        var requests = new List<object>();
        var posters = new Dictionary<int, string?>();
        var visibleTitles = new HashSet<int>();
        var titleJf = new Dictionary<int, string>();
        foreach (var a in (asksTask.Result["asks"] as JsonArray) ?? new JsonArray())
        {
            var kind = Str(a?["kind"]);
            var tmdb = Str(a?["tmdb_id"]);
            if (a is null || (kind != "movie" && kind != "show") || string.IsNullOrEmpty(tmdb))
            {
                continue;
            }

            var key = kind + ":" + tmdb;
            var mine = Mine(key);
            var titleId = Int(a["title_id"]);
            var poster = Str(a["poster"]);
            if (titleId is not null)
            {
                posters.TryAdd(titleId.Value, poster);
            }

            if (!everyone && !mine)
            {
                continue;
            }

            if (titleId is not null)
            {
                visibleTitles.Add(titleId.Value);
            }

            var state = Str(a["state"]) ?? string.Empty;
            var jf = FindJellyfinItem(kind, tmdb, user);
            if (titleId is not null && jf is not null)
            {
                titleJf.TryAdd(titleId.Value, jf);
            }

            JsonNode? dl = titleId is not null && activeByTitle.TryGetValue(titleId.Value, out var found) ? found : null;
            var quality = Str(a["quality_name"]);
            if (string.IsNullOrWhiteSpace(quality))
            {
                quality = a["four_k"]?.GetValue<bool>() == true || Str(a["quality"]) == "4k" ? "4K" : null;
            }

            requests.Add(new
            {
                id = Int(a["id"]),
                kind,
                tmdbId = tmdb,
                name = Str(a["name"]),
                year = Int(a["year"]),
                poster,
                state,
                stateLabel = Str(a["state_label"]),
                seasons = Str(a["season_words"]),
                futureOnly = a["future_only"]?.GetValue<bool>() == true,
                quality,
                askedAt = Str(a["asked_at"]),
                availableAt = Str(a["available_at"]),
                askedBy = askers.TryGetValue(key, out var who) ? string.Join(", ", who) : Str(a["asked_by"]?["name"]),
                jellyfinId = jf,
                download = dl is null ? null : new { phase = Str(dl["phase"]), label = Str(dl["label"]), progress = Double(dl["progress"]) },
                // Nothing to take back once it is in the library.
                canCancel = (isAdmin && state != "available") || (mine && state == "asked"),
                canDecide = isAdmin && state == "asked",
                reason = state == "turned_down" && reasons.TryGetValue(kind + ":" + tmdb, out var why) ? why.Reason : null
            });
        }

        // Requests that wait in Jellyfin for an admin (or were turned down there) come first.
        requests.InsertRange(0, await HeldRows(user, everyone, isAdmin).ConfigureAwait(false));

        // Pick the downloads to show first, then fill in Jellyfin links for titles nobody requested.
        var cutoff = DateTime.UtcNow.AddHours(-48);
        var activeRows = new List<JsonNode>();
        var recentRows = new List<JsonNode>();
        foreach (var d in downloads)
        {
            if (d is null)
            {
                continue;
            }

            var tid = Int(d["title_id"]);
            // Only admins see downloads nobody requested.
            if (!(isAdmin && everyone) && (tid is null || !visibleTitles.Contains(tid.Value)))
            {
                continue;
            }

            if (!FinishedPhases.Contains(Str(d["phase"]) ?? string.Empty))
            {
                activeRows.Add(d);
            }
            else if (recentRows.Count < 12 && DateTime.TryParse(Str(d["finished_at"]) ?? Str(d["updated_at"]), out var when) && when.ToUniversalTime() > cutoff)
            {
                recentRows.Add(d);
            }
        }

        var missing = activeRows.Concat(recentRows)
            .Select(d => Int(d["title_id"]))
            .Where(t => t is not null && !titleJf.ContainsKey(t.Value) && !TitleIds.ContainsKey(t.Value))
            .Select(t => t!.Value)
            .Distinct()
            .Take(25)
            .ToList();
        await Task.WhenAll(missing.Select(async t =>
        {
            var title = await GetJson($"/api/v1/titles/{t}").ConfigureAwait(false);
            var node = title?["title"] ?? title;
            if (node is not null)
            {
                TitleIds[t] = (Str(node["kind"]), Str(node["ids"]?["tmdb"]) ?? Str(node["tmdb_id"]));
            }
        })).ConfigureAwait(false);

        string? JellyfinFor(int? tid, string? kind)
        {
            if (tid is null)
            {
                return null;
            }

            if (titleJf.TryGetValue(tid.Value, out var known))
            {
                return known;
            }

            if (TitleIds.TryGetValue(tid.Value, out var ids) && !string.IsNullOrEmpty(ids.Tmdb) && (ids.Kind ?? kind) is "movie" or "show")
            {
                var found = FindJellyfinItem((ids.Kind ?? kind)!, ids.Tmdb!, user);
                if (found is not null)
                {
                    titleJf[tid.Value] = found;
                }

                return found;
            }

            return null;
        }

        object Row(JsonNode d)
        {
            var tid = Int(d["title_id"]);
            var size = Long(d["size"]);
            var progress = Double(d["progress"]) ?? 0;
            var speed = Long(d["speed"]) ?? 0;
            long? eta = speed > 0 && size is not null ? (long)((1 - progress) * size.Value / speed) : null;
            return new
            {
                id = Int(d["id"]),
                titleId = tid,
                title = Str(d["title"]) ?? Str(d["name"]),
                year = Int(d["year"]),
                kind = Str(d["kind"]),
                covers = Str(d["covers"]),
                phase = Str(d["phase"]),
                label = Str(d["label"]),
                text = Str(d["text"]),
                progress,
                speed,
                size,
                etaSeconds = eta,
                startedAt = Str(d["started_at"]),
                finishedAt = Str(d["finished_at"]),
                poster = tid is not null && posters.TryGetValue(tid.Value, out var p) ? p : null,
                jellyfinId = JellyfinFor(tid, Str(d["kind"]))
            };
        }

        var active = activeRows.Select(Row).ToList();
        var recent = recentRows.Select(Row).ToList();

        return Ok(new { isAdmin, canSeeEveryone, scope = everyone ? "all" : "mine", downloads = active, recent, requests });
    }

    /// <summary>Who asked for this Jellyfin title, and when. Members only see others' names when the admin allows it.</summary>
    [HttpGet("ItemRequest")]
    public async Task<ActionResult> ItemRequest([FromQuery] Guid itemId)
    {
        var none = new { asked = false };
        var user = CurrentUser();
        var item = itemId == Guid.Empty ? null : _libraryManager.GetItemById(itemId);
        if (!CheckReady().Ok || user is null || item is null || !item.IsVisible(user))
        {
            return Ok(none);
        }

        BaseItem? top = item switch { Movie => item, Series => item, Season s => s.Series, Episode e => e.Series, _ => null };
        var tmdb = top is null ? null : TmdbOf(top);
        if (tmdb is null)
        {
            return Ok(none);
        }

        var key = (top is Movie ? "movie" : "show") + ":" + tmdb;
        var asksTask = GetJson("/api/v1/asks?limit=500");
        var logTask = ReadLog();
        await Task.WhenAll(asksTask, logTask).ConfigureAwait(false);
        var ask = ((asksTask.Result?["asks"] as JsonArray) ?? new JsonArray())
            .FirstOrDefault(a => a is not null && Str(a["kind"]) + ":" + Str(a["tmdb_id"]) == key);
        if (ask is null)
        {
            return Ok(none);
        }

        var names = Askers(logTask.Result).TryGetValue(key, out var who) ? who : new List<string>();
        if (names.Count == 0 && Str(ask["asked_by"]?["name"]) is { Length: > 0 } holyArrsName)
        {
            names.Add(holyArrsName);
        }

        var mine = names.Contains(user.Username, StringComparer.OrdinalIgnoreCase);
        var everyone = User.IsInRole("Administrator") || Plugin.Instance!.Configuration.ShowEveryoneRequests;
        if (!everyone && !mine)
        {
            return Ok(none);
        }

        // The viewer's own name first (the page says "you"); other names only when they may be seen.
        var shown = new List<string>();
        if (mine)
        {
            shown.Add(user.Username);
        }

        if (everyone)
        {
            shown.AddRange(names.Where(n => !string.Equals(n, user.Username, StringComparison.OrdinalIgnoreCase)));
        }

        return Ok(new { asked = true, mine, names = shown, askedAt = Str(ask["asked_at"]), state = Str(ask["state"]), stateLabel = Str(ask["state_label"]) });
    }

    /// <summary>Take a request back. Members: their own, while it waits. Admins: any request (only the ask goes; files stay).</summary>
    [HttpPost("Requests/{id:int}/Cancel")]
    public async Task<ActionResult> CancelRequest([FromRoute] int id)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        // A signed-in user, or an admin-level API key (scripts).
        var user = CurrentUser();
        if (user is null && !User.IsInRole("Administrator"))
        {
            return Unauthorized();
        }

        var userName = user?.Username ?? "API key";

        var ask = await GetJson($"/api/v1/asks/{id}").ConfigureAwait(false);
        var a = ask?["ask"] ?? ask;
        if (a is null || Int(a["id"]) != id)
        {
            return NotFound(new { error = "That request is gone." });
        }

        if (!User.IsInRole("Administrator"))
        {
            var key = Str(a["kind"]) + ":" + Str(a["tmdb_id"]);
            var log = await ReadLog().ConfigureAwait(false);
            var mine = log.Any(e => e.Kind + ":" + e.TmdbId == key && string.Equals(e.User, userName, StringComparison.OrdinalIgnoreCase));
            if (!mine || Str(a["state"]) != "asked")
            {
                return StatusCode(403, new { error = "You can only cancel your own requests while they wait for approval." });
            }
        }

        var (status, text) = await SendEmpty(HttpMethod.Delete, $"/api/v1/asks/{id}").ConfigureAwait(false);
        if (status is < 200 or >= 300)
        {
            return StatusCode(502, new { error = Str(ParseOrNull(text)?["error"]) ?? "HolyArrs refused." });
        }

        _logger.LogInformation("{User} cancelled request {Id} ({Name}) in HolyArrs", userName, id, Str(a["name"]));
        return Ok(new { ok = true });
    }

    /// <summary>Admins: approve or turn down a waiting request.</summary>
    [HttpPost("Requests/{id:int}/Decide")]
    public async Task<ActionResult> DecideRequest([FromRoute] int id, [FromQuery] bool approve, [FromQuery] string? reason)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        // A signed-in user, or an admin-level API key (scripts).
        var user = CurrentUser();
        if (user is null && !User.IsInRole("Administrator"))
        {
            return Unauthorized();
        }

        var userName = user?.Username ?? "API key";

        if (!User.IsInRole("Administrator"))
        {
            return StatusCode(403, new { error = "Only Jellyfin admins can approve requests." });
        }

        var (status, text) = await Send(HttpMethod.Post, $"/api/v1/asks/{id}/" + (approve ? "approve" : "turn-down"), new JsonObject()).ConfigureAwait(false);
        if (status is < 200 or >= 300)
        {
            return StatusCode(502, new { error = Str(ParseOrNull(text)?["error"]) ?? "HolyArrs refused." });
        }

        if (!approve && !string.IsNullOrWhiteSpace(reason))
        {
            // HolyArrs keeps no reason; remember it here for the person's notice and the Requests tab.
            var ask = ((await GetJson("/api/v1/asks?limit=500").ConfigureAwait(false))?["asks"] as JsonArray)?.FirstOrDefault(a => Int(a?["id"]) == id);
            await SaveReason(Str(ask?["kind"]), Str(ask?["tmdb_id"]), reason).ConfigureAwait(false);
        }

        _logger.LogInformation("{User} {Action} request {Id} in HolyArrs", userName, approve ? "approved" : "turned down", id);
        return Ok(new { ok = true });
    }

    private async Task<(int Status, string Text)> SendEmpty(HttpMethod method, string path)
    {
        var cfg = Plugin.Instance!.Configuration;
        using var req = new HttpRequestMessage(method, cfg.HolyArrsUrl.TrimEnd('/') + path);
        req.Headers.Add("X-Api-Key", cfg.ApiKey);
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        using var resp = await Http.SendAsync(req).ConfigureAwait(false);
        return ((int)resp.StatusCode, await resp.Content.ReadAsStringAsync().ConfigureAwait(false));
    }

    // Which Jellyfin users asked for what, keyed "kind:tmdb" (HolyArrs only sees the API key's owner).
    private static Dictionary<string, List<string>> Askers(List<LogEntry> log)
    {
        var askers = new Dictionary<string, List<string>>(StringComparer.Ordinal);
        foreach (var e in log)
        {
            var k = e.Kind + ":" + e.TmdbId;
            if (!askers.TryGetValue(k, out var list))
            {
                askers[k] = list = new List<string>();
            }

            if (!list.Contains(e.User, StringComparer.OrdinalIgnoreCase))
            {
                list.Add(e.User);
            }
        }

        return askers;
    }

    private static double? Double(JsonNode? n) => n is JsonValue v && v.TryGetValue<double>(out var d) ? d : null;

    private static long? Long(JsonNode? n)
    {
        if (n is not JsonValue v)
        {
            return null;
        }

        if (v.TryGetValue<long>(out var l))
        {
            return l;
        }

        return v.TryGetValue<double>(out var d) ? (long)d : null;
    }
}
