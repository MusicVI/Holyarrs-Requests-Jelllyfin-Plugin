using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.HolyArrsRequests.Api;

/// <summary>Admin tools: search now, why nothing was found, pick a release, keep seasons up to date, and control downloads.</summary>
public partial class HolyArrsRequestsController
{
    private static readonly HashSet<string> DownloadActions = new(StringComparer.Ordinal) { "pause", "resume", "remove", "replace" };

    /// <summary>Admins: what HolyArrs knows about a title (seasons, last search, releases found).</summary>
    [HttpGet("Admin/Title")]
    public async Task<ActionResult> AdminTitle([FromQuery] string kind, [FromQuery] string tmdbId)
    {
        var denied = AdminOnly();
        if (denied is not null)
        {
            return denied;
        }

        if ((kind != "movie" && kind != "show") || string.IsNullOrEmpty(tmdbId) || !DigitsRegex().IsMatch(tmdbId))
        {
            return BadRequest(new { error = "Bad request." });
        }

        var map = await TitlesByTmdb().ConfigureAwait(false);
        if (!map.TryGetValue(kind + ":" + tmdbId, out var id))
        {
            // Maybe added in the last few minutes.
            _titlesAt = DateTime.MinValue;
            map = await TitlesByTmdb().ConfigureAwait(false);
            if (!map.TryGetValue(kind + ":" + tmdbId, out id))
            {
                return Ok(new { titleId = (int?)null });
            }
        }

        var titleTask = GetJson($"/api/v1/titles/{id}");
        var outcomeTask = GetJson($"/api/v1/titles/{id}/search-outcome");
        var releasesTask = GetJson($"/api/v1/titles/{id}/releases?limit=30");
        var seasonsTask = kind == "show" ? GetJson($"/api/v1/titles/{id}/seasons") : Task.FromResult<JsonNode?>(null);
        await Task.WhenAll(titleTask, outcomeTask, releasesTask, seasonsTask).ConfigureAwait(false);

        var t = titleTask.Result;
        var slots = ((t?["slots"] as JsonArray) ?? new JsonArray())
            .Where(s => s is not null)
            .Select(s => new { version = Str(s!["version"]), state = Str(s["state"]), label = Str(s["state_label"]), reason = Str(s["reason"]) })
            .ToList();

        var releases = ((releasesTask.Result?["releases"] as JsonArray) ?? new JsonArray())
            .Where(r => r is not null && Int(r["id"]) is not null)
            .Select(r => new
            {
                id = Int(r!["id"]),
                name = Str(r["name"]),
                size = Long(r["size"]),
                protocol = Str(r["protocol"]),
                source = Str(r["source_name"]),
                state = Str(r["state"]),
                outcome = Str(r["outcome"]),
                passed = r["passed"]?.GetValue<bool>() == true,
                rank = Int(r["rank"]),
                points = Int(r["points"]),
                step = Str(r["step"]),
                needsForce = r["needs_force"]?.GetValue<bool>() == true,
                publishedAt = Str(r["published_at"]),
                // The reasons that matter: what failed or warned, then the points.
                reasons = ((r["reasons"] as JsonArray) ?? new JsonArray())
                    .Where(x => Str(x?["effect"]) is "fail" or "warn" or "refuse")
                    .Select(x => Str(x?["text"]))
                    .Where(x => !string.IsNullOrEmpty(x))
                    .Take(6)
                    .ToList()
            })
            .ToList();

        var seasons = ((seasonsTask.Result?["seasons"] as JsonArray) ?? new JsonArray())
            .Where(s => s is not null && Int(s["number"]) is not null)
            .Select(s => new
            {
                number = Int(s!["number"]),
                name = Str(s["name"]),
                keep = s["keep_up_to_date"]?.GetValue<bool>() == true,
                episodes = Int(s["episodes"]),
                aired = Int(s["aired"]),
                inLibrary = Int(s["in_library"]),
                missing = Int(s["missing"]),
                downloading = Int(s["downloading"])
            })
            .ToList();

        var outcome = outcomeTask.Result;
        return Ok(new
        {
            titleId = id,
            name = Str(t?["name"]),
            keep = t?["keep_up_to_date"]?.GetValue<bool>() == true,
            gate = Str(t?["gate_reason"]),
            folder = Str(t?["folder_path"]),
            rules = Str(t?["pick_rules_name"]),
            slots,
            nothingFound = outcome?["empty"]?.GetValue<bool>() == true,
            outcome = SearchOutcomeText(outcome),
            releases,
            releasesTotal = Int(releasesTask.Result?["total"]),
            seasons
        });
    }

    /// <summary>Admins: search for a title now.</summary>
    [HttpPost("Admin/Title/{id:int}/Search")]
    public async Task<ActionResult> AdminSearch([FromRoute] int id)
    {
        var denied = AdminOnly();
        if (denied is not null)
        {
            return denied;
        }

        return await Relay(HttpMethod.Post, $"/api/v1/titles/{id}/search", new JsonObject(), "searched title " + id).ConfigureAwait(false);
    }

    /// <summary>Admins: send a found release now. Force sends one HolyArrs would refuse.</summary>
    [HttpPost("Admin/Release/{id:int}/Choose")]
    public async Task<ActionResult> AdminChoose([FromRoute] int id, [FromQuery] bool force)
    {
        var denied = AdminOnly();
        if (denied is not null)
        {
            return denied;
        }

        return await Relay(HttpMethod.Post, $"/api/v1/releases/{id}/choose", new JsonObject { ["force"] = force }, "chose release " + id + (force ? " (forced)" : string.Empty)).ConfigureAwait(false);
    }

    /// <summary>Admins: keep a season up to date (monitor it) or stop.</summary>
    [HttpPost("Admin/Title/{id:int}/Season/{number:int}")]
    public async Task<ActionResult> AdminSeason([FromRoute] int id, [FromRoute] int number, [FromQuery] bool keep)
    {
        var denied = AdminOnly();
        if (denied is not null)
        {
            return denied;
        }

        return await Relay(HttpMethod.Put, $"/api/v1/titles/{id}/seasons/{number}", new JsonObject { ["keep_up_to_date"] = keep }, (keep ? "kept" : "stopped keeping") + $" season {number} of title {id} up to date").ConfigureAwait(false);
    }

    /// <summary>Admins: pause, resume or remove a download; replace removes it and looks for another release.</summary>
    [HttpPost("Admin/Download/{id:int}/{action}")]
    public async Task<ActionResult> AdminDownload([FromRoute] int id, [FromRoute] string action)
    {
        var denied = AdminOnly();
        if (denied is not null)
        {
            return denied;
        }

        if (!DownloadActions.Contains(action))
        {
            return BadRequest(new { error = "Bad request." });
        }

        _progressAt = DateTime.MinValue;
        return action switch
        {
            "pause" => await Relay(HttpMethod.Post, $"/api/v1/downloads/{id}/pause", new JsonObject(), "paused download " + id).ConfigureAwait(false),
            "resume" => await Relay(HttpMethod.Post, $"/api/v1/downloads/{id}/resume", new JsonObject(), "resumed download " + id).ConfigureAwait(false),
            "remove" => await Relay(HttpMethod.Post, $"/api/v1/downloads/{id}/remove", new JsonObject { ["delete_files"] = true, ["turn_down"] = false, ["search_again"] = false }, "removed download " + id).ConfigureAwait(false),
            _ => await Relay(HttpMethod.Post, $"/api/v1/downloads/{id}/remove", new JsonObject { ["delete_files"] = true, ["turn_down"] = true, ["search_again"] = true }, "replaced download " + id).ConfigureAwait(false)
        };
    }

    private ObjectResult? AdminOnly()
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        return User.IsInRole("Administrator") ? null : StatusCode(403, new { error = "Only Jellyfin admins can do this." });
    }

    private async Task<ActionResult> Relay(HttpMethod method, string path, JsonNode body, string what)
    {
        try
        {
            var (status, text) = await Send(method, path, body).ConfigureAwait(false);
            if (status is < 200 or > 299)
            {
                _logger.LogWarning("HolyArrs refused: {What}: {Status} {Body}", what, status, Truncate(text, 300));
                return StatusCode(502, new { error = Str(ParseOrNull(text)?["error"]) ?? "HolyArrs refused." });
            }

            _logger.LogInformation("{User} {What} in HolyArrs", CurrentUser()?.Username ?? "API key", what);
            var reply = ParseOrNull(text);
            return Ok(new { ok = true, warning = Str(reply?["warning"]) });
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            _logger.LogWarning(ex, "Could not reach HolyArrs");
            return StatusCode(502, new { error = "Could not reach HolyArrs." });
        }
    }

    // "Why a search found nothing" in plain words, with paused or failing sources when HolyArrs says so.
    private static string? SearchOutcomeText(JsonNode? o)
    {
        if (o is null || o["empty"]?.GetValue<bool>() != true)
        {
            return null;
        }

        var parts = new List<string> { "The last search found nothing." };
        foreach (var key in new[] { "paused", "failed", "sources_paused", "sources_failed" })
        {
            if (o[key] is JsonArray a && a.Count > 0)
            {
                var names = a.Select(x => Str(x?["name"]) ?? Str(x)).Where(n => !string.IsNullOrEmpty(n));
                parts.Add((key.Contains("paused", StringComparison.Ordinal) ? "Paused sources: " : "Sources that failed: ") + string.Join(", ", names) + ".");
            }
        }

        var reason = Str(o["reason"]) ?? Str(o["text"]) ?? Str(o["message"]);
        if (!string.IsNullOrEmpty(reason))
        {
            parts.Add(reason);
        }

        return string.Join(" ", parts);
    }
}
