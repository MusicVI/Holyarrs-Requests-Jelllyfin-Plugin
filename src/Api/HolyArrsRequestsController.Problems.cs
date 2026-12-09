using System.Text.Json;
using System.Text.Json.Nodes;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.Movies;
using MediaBrowser.Controller.Entities.TV;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.HolyArrsRequests.Api;

/// <summary>Problem reports (Seerr's "Report an issue") and notices when a request or report changes.</summary>
public partial class HolyArrsRequestsController
{
    private static readonly HashSet<string> ReportKinds = new(StringComparer.Ordinal) { "picture", "sound", "subtitles", "wont_play", "other" };
    private static readonly SemaphoreSlim StoreLock = new(1, 1);
    private static readonly SemaphoreSlim TitlesLock = new(1, 1);
    private static Dictionary<string, int> _titlesByTmdb = new(StringComparer.Ordinal);
    private static DateTime _titlesAt = DateTime.MinValue;

    private static string ReportsPath => Path.Combine(Plugin.Instance!.DataFolderPath, "reports.json");

    private static string NoticesPath => Path.Combine(Plugin.Instance!.DataFolderPath, "notices.json");

    /// <summary>Report a problem with a movie, show, season or episode. It goes to HolyArrs's Problem reports.</summary>
    [HttpPost("Report")]
    public async Task<ActionResult> Report([FromBody] ReportBody body)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        var user = CurrentUser();
        if (user is null)
        {
            return Unauthorized();
        }

        if (body is null || body.ItemId == Guid.Empty || body.Kind is null || !ReportKinds.Contains(body.Kind) || (body.Note?.Length ?? 0) > 400)
        {
            return BadRequest(new { error = "Bad request." });
        }

        var item = _libraryManager.GetItemById(body.ItemId);
        if (item is null || !item.IsVisible(user))
        {
            return NotFound(new { error = "That title isn't in Jellyfin." });
        }

        var target = await ReportTarget(item).ConfigureAwait(false);
        if (target is null)
        {
            return NotFound(new { error = "HolyArrs doesn't manage this title, so it can't take a report for it." });
        }

        var (titleId, season, itemId, what) = target.Value;
        var note = "From " + user.Username + " in Jellyfin" + (string.IsNullOrWhiteSpace(body.Note) ? "." : ": " + body.Note.Trim());
        var payload = new JsonObject { ["title_id"] = titleId, ["kind"] = body.Kind, ["note"] = Truncate(note, 499) };
        if (season is not null)
        {
            payload["season"] = season;
        }

        if (itemId is not null)
        {
            payload["item_id"] = itemId;
        }

        var (status, text) = await Send(HttpMethod.Post, "/api/v1/reports", payload).ConfigureAwait(false);
        if (status is < 200 or >= 300)
        {
            _logger.LogWarning("HolyArrs refused a problem report ({Status}): {Text}", status, Truncate(text, 300));
            return StatusCode(502, new { error = Str(ParseOrNull(text)?["error"]) ?? "HolyArrs didn't take the report." });
        }

        var id = Int(ParseOrNull(text)?["report"]?["id"]);
        var name = item is Episode ep ? ep.SeriesName : item is Season se ? se.SeriesName : item.Name;
        await UpdateStore<List<ReportEntry>>(ReportsPath, list =>
        {
            list.Add(new ReportEntry { Id = id ?? 0, User = user.Username, ItemId = body.ItemId.ToString("N"), Name = name, What = what, Kind = body.Kind, At = DateTime.UtcNow });
            if (list.Count > 1000)
            {
                list.RemoveRange(0, list.Count - 1000);
            }
        }).ConfigureAwait(false);
        _logger.LogInformation("{User} reported a problem ({Kind}) with {Name} {What}", user.Username, body.Kind, name, what);
        return Ok(new { id });
    }

    /// <summary>Whether a Jellyfin item is a title HolyArrs manages (so a report can go there).</summary>
    [HttpGet("CanReport")]
    public async Task<ActionResult> CanReport([FromQuery] Guid itemId)
    {
        var user = CurrentUser();
        var item = itemId == Guid.Empty ? null : _libraryManager.GetItemById(itemId);
        if (!CheckReady().Ok || user is null || item is null || !item.IsVisible(user))
        {
            return Ok(new { ok = false });
        }

        BaseItem? top = item switch { Movie => item, Series => item, Season s => s.Series, Episode e => e.Series, _ => null };
        var tmdb = top is null ? null : TmdbOf(top);
        var map = tmdb is null ? null : await TitlesByTmdb().ConfigureAwait(false);
        return Ok(new { ok = map is not null && map.ContainsKey((top is Movie ? "movie" : "show") + ":" + tmdb) });
    }

    /// <summary>Problem reports: admins see all of them, members only the ones they made through Jellyfin.</summary>
    [HttpGet("Problems")]
    public async Task<ActionResult> Problems()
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

        var isAdmin = User.IsInRole("Administrator");
        var data = await GetJson("/api/v1/reports?limit=200").ConfigureAwait(false);
        if (data is null)
        {
            return StatusCode(502, new { error = "Could not reach HolyArrs." });
        }

        var mine = await ReadStore<List<ReportEntry>>(ReportsPath).ConfigureAwait(false);
        var byId = mine.Where(m => m.Id > 0).GroupBy(m => m.Id).ToDictionary(g => g.Key, g => g.Last());
        await TitlesByTmdb().ConfigureAwait(false);
        var list = new List<object>();
        var open = 0;
        foreach (var r in (data["reports"] as JsonArray) ?? new JsonArray())
        {
            var id = Int(r?["id"]);
            if (r is null || id is null)
            {
                continue;
            }

            byId.TryGetValue(id.Value, out var local);
            var isMine = local is not null && user is not null && string.Equals(local.User, user.Username, StringComparison.OrdinalIgnoreCase);
            if (!isAdmin && !isMine)
            {
                continue;
            }

            var titleKind = Str(r["title_kind"]);
            string? jf = local?.ItemId;
            if (jf is null && titleKind is "movie" or "show")
            {
                var tmdb = TmdbForTitle(Int(r["title_id"]));
                if (tmdb is not null)
                {
                    jf = FindJellyfinItem(titleKind, tmdb, user);
                }
            }

            var season = Int(r["season"]);
            if (Str(r["state"]) == "open")
            {
                open++;
            }

            list.Add(new
            {
                id,
                name = Str(r["title_name"]) ?? local?.Name,
                year = Int(r["year"]),
                what = local?.What ?? (season is not null ? "Season " + season : null),
                kind = Str(r["kind"]),
                kindLabel = Str(r["kind_label"]),
                note = Str(r["note"]),
                reply = Str(r["reply"]),
                state = Str(r["state"]),
                at = Str(r["created_at"]),
                reportedBy = local?.User ?? Str(r["made_by"]?["name"]),
                jellyfinId = jf,
                canFix = isAdmin
            });
        }

        return Ok(new { isAdmin, open, reports = list });
    }

    /// <summary>Admins: mark a problem fixed (with an optional reply) or open it again.</summary>
    [HttpPost("Problems/{id:int}/Fix")]
    public Task<ActionResult> FixProblem([FromRoute] int id, [FromQuery] string? reply) => ProblemAction(id, "fix", reply);

    [HttpPost("Problems/{id:int}/Reopen")]
    public Task<ActionResult> ReopenProblem([FromRoute] int id) => ProblemAction(id, "reopen", null);

    private async Task<ActionResult> ProblemAction(int id, string action, string? reply)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        if (!User.IsInRole("Administrator"))
        {
            return StatusCode(403, new { error = "Only admins can do that." });
        }

        var body = new JsonObject();
        if (!string.IsNullOrWhiteSpace(reply))
        {
            body["reply"] = Truncate(reply.Trim(), 499);
        }

        var (status, text) = await Send(HttpMethod.Post, $"/api/v1/reports/{id}/{action}", body).ConfigureAwait(false);
        if (status == 404)
        {
            return NotFound(new { error = "That report is gone." });
        }

        return status is >= 200 and < 300 ? Ok(new { ok = true }) : StatusCode(502, new { error = Str(ParseOrNull(text)?["error"]) ?? "HolyArrs didn't take that." });
    }

    /// <summary>
    /// What changed for the signed-in person since they last looked: their requests approved, turned down or ready,
    /// and their problem reports fixed. HolyArrs only knows the API key's owner, so the plugin keeps track per Jellyfin user.
    /// </summary>
    [HttpGet("Notices")]
    public async Task<ActionResult> Notices()
    {
        var (ok, _) = CheckReady();
        var user = CurrentUser();
        if (!ok || user is null)
        {
            return Ok(new { notices = Array.Empty<object>() });
        }

        var log = await ReadLog().ConfigureAwait(false);
        var reports = await ReadStore<List<ReportEntry>>(ReportsPath).ConfigureAwait(false);
        var myAsks = log.Where(e => string.Equals(e.User, user.Username, StringComparison.OrdinalIgnoreCase))
            .Select(e => e.Kind + ":" + e.TmdbId).ToHashSet(StringComparer.Ordinal);
        var myReports = reports.Where(r => r.Id > 0 && string.Equals(r.User, user.Username, StringComparison.OrdinalIgnoreCase))
            .GroupBy(r => r.Id).ToDictionary(g => g.Key, g => g.Last());
        var myHeld = await HeldStates(user).ConfigureAwait(false);
        var uid = user.Id.ToString("N");
        var myWatch = (await ReadStore<List<WatchEntry>>(WatchPath).ConfigureAwait(false)).Where(w => w.UserId == uid).ToList();
        var reasons = await Reasons().ConfigureAwait(false);
        if (myAsks.Count == 0 && myReports.Count == 0 && myHeld.Count == 0 && myWatch.Count == 0)
        {
            return Ok(new { notices = Array.Empty<object>() });
        }

        // Current states: "ask:<kind>:<tmdb>" and "report:<id>".
        var now = new Dictionary<string, (string State, string? Name, string? Extra, string? JellyfinId)>(StringComparer.Ordinal);
        if (myAsks.Count > 0)
        {
            var asks = await GetJson("/api/v1/asks?limit=500").ConfigureAwait(false);
            if (asks is null)
            {
                return Ok(new { notices = Array.Empty<object>() });
            }

            foreach (var a in (asks["asks"] as JsonArray) ?? new JsonArray())
            {
                var k = Str(a?["kind"]) + ":" + Str(a?["tmdb_id"]);
                if (a is null || !myAsks.Contains(k))
                {
                    continue;
                }

                var state = Str(a["state"]) ?? string.Empty;
                var kind = Str(a["kind"])!;
                now["ask:" + k] = (state, Str(a["name"]), state == "turned_down" ? (reasons.TryGetValue(k, out var why) ? why.Reason : null) : Str(a["season_words"]),
                    state == "available" ? FindJellyfinItem(kind, Str(a["tmdb_id"])!, user) : null);
            }
        }

        if (myReports.Count > 0)
        {
            var data = await GetJson("/api/v1/reports?limit=200").ConfigureAwait(false);
            foreach (var r in (data?["reports"] as JsonArray) ?? new JsonArray())
            {
                if (Int(r?["id"]) is int id && myReports.TryGetValue(id, out var mine))
                {
                    now["report:" + id] = (Str(r!["state"]) ?? string.Empty, Str(r["title_name"]) ?? mine.Name, Str(r["reply"]), mine.ItemId);
                }
            }
        }

        foreach (var (k, v) in myHeld)
        {
            now[k] = (v.State, v.Name, v.Reason, null);
        }

        // Watchlist titles coming out: "watch:<kind>:<tmdb>" (the "jellyfin id" slot carries kind:tmdb to open its page).
        foreach (var w in myWatch)
        {
            now["watch:" + w.Kind + ":" + w.TmdbId] = (IsOut(w) ? "out" : "soon", w.Name, null, w.Kind + ":" + w.TmdbId);
        }

        var notices = new List<object>();
        await UpdateStore<Dictionary<string, Dictionary<string, string>>>(NoticesPath, all =>
        {
            var key = user.Id.ToString("N");
            var firstLook = !all.TryGetValue(key, out var seen);
            seen ??= new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var (k, v) in now)
            {
                seen.TryGetValue(k, out var before);
                if (!firstLook && before != v.State)
                {
                    var n = k.StartsWith("watch:", StringComparison.Ordinal)
                        ? (v.State == "out" && before == "soon" ? new { type = "watch_out", text = "Out now: " + v.Name + ". " + "Request it from your watchlist.", jellyfinId = (string?)null, title = v.JellyfinId } : null)
                        : k.StartsWith("report:", StringComparison.Ordinal)
                        ? (v.State == "fixed" ? NoticeOf("fixed", "Fixed: the problem you reported with " + v.Name + (string.IsNullOrWhiteSpace(v.Extra) ? "." : ". \"" + v.Extra + "\""), v.JellyfinId) : null)
                        : v.State switch
                        {
                            "approved" when before is null or "asked" => NoticeOf("approved", "Approved: " + v.Name + ". It will download soon.", null),
                            "turned_down" => NoticeOf("turned_down", "Turned down: " + v.Name + "." + (string.IsNullOrWhiteSpace(v.Extra) ? string.Empty : " \"" + v.Extra + "\""), null),
                            "available" => NoticeOf("available", "Ready to watch: " + v.Name + (string.IsNullOrWhiteSpace(v.Extra) ? "" : " (" + v.Extra + ")") + ".", v.JellyfinId),
                            _ => null
                        };
                    if (n is not null)
                    {
                        notices.Add(n);
                    }
                }

                seen[k] = v.State;
            }

            all[key] = seen;
        }).ConfigureAwait(false);

        return Ok(new { notices });
    }

    private static object NoticeOf(string type, string text, string? jellyfinId) => new { type, text, jellyfinId, title = (string?)null };

    /// <summary>The HolyArrs title (and season or episode) a Jellyfin item stands for.</summary>
    private async Task<(int TitleId, int? Season, int? ItemId, string? What)?> ReportTarget(BaseItem item)
    {
        BaseItem? top = item switch
        {
            Movie => item,
            Series => item,
            Season s => s.Series,
            Episode e => e.Series,
            _ => null
        };
        var tmdb = top is null ? null : TmdbOf(top);
        if (tmdb is null)
        {
            return null;
        }

        var map = await TitlesByTmdb().ConfigureAwait(false);
        if (!map.TryGetValue((top is Movie ? "movie" : "show") + ":" + tmdb, out var titleId))
        {
            return null;
        }

        switch (item)
        {
            case Season s when s.IndexNumber is int sn:
                return (titleId, sn, null, sn == 0 ? "Specials" : "Season " + sn);
            case Episode e when e.ParentIndexNumber is int es && e.IndexNumber is int en:
                var eps = await GetJson($"/api/v1/titles/{titleId}/episodes?season={es}").ConfigureAwait(false);
                var match = ((eps?["episodes"] as JsonArray) ?? new JsonArray()).FirstOrDefault(x => Int(x?["season"]) == es && Int(x?["episode"]) == en);
                return (titleId, es, Int(match?["id"]), "S" + es + " · E" + en + (string.IsNullOrEmpty(e.Name) ? string.Empty : " · " + e.Name));
            default:
                return (titleId, null, null, null);
        }
    }

    /// <summary>kind:tmdb -> HolyArrs title id, from the whole Library (refreshed every 10 minutes).</summary>
    private async Task<Dictionary<string, int>> TitlesByTmdb()
    {
        if (DateTime.UtcNow - _titlesAt < TimeSpan.FromMinutes(10))
        {
            return _titlesByTmdb;
        }

        await TitlesLock.WaitAsync().ConfigureAwait(false);
        try
        {
            if (DateTime.UtcNow - _titlesAt < TimeSpan.FromMinutes(10))
            {
                return _titlesByTmdb;
            }

            var data = await GetJson("/api/v1/titles").ConfigureAwait(false);
            if (data?["titles"] is not JsonArray titles)
            {
                return _titlesByTmdb;
            }

            var map = new Dictionary<string, int>(StringComparer.Ordinal);
            foreach (var t in titles)
            {
                var kind = Str(t?["kind"]);
                var tmdb = Str(t?["ids"]?["tmdb"]) ?? Str(t?["tmdb_id"]);
                if (Int(t?["id"]) is int id && kind is "movie" or "show" && !string.IsNullOrEmpty(tmdb))
                {
                    map.TryAdd(kind + ":" + tmdb, id);
                    TitleIds.TryAdd(id, (kind, tmdb));
                }
            }

            _titlesByTmdb = map;
            _titlesAt = DateTime.UtcNow;
            return map;
        }
        finally
        {
            TitlesLock.Release();
        }
    }

    private static string? TmdbForTitle(int? titleId) =>
        titleId is int t && TitleIds.TryGetValue(t, out var ids) ? ids.Tmdb : null;

    private static async Task<T> ReadStore<T>(string path)
        where T : new()
    {
        await StoreLock.WaitAsync().ConfigureAwait(false);
        try
        {
            return ReadStoreUnlocked<T>(path);
        }
        finally
        {
            StoreLock.Release();
        }
    }

    private static T ReadStoreUnlocked<T>(string path)
        where T : new()
    {
        try
        {
            return System.IO.File.Exists(path) ? JsonSerializer.Deserialize<T>(System.IO.File.ReadAllText(path)) ?? new T() : new T();
        }
        catch (JsonException)
        {
            return new T();
        }
    }

    private static async Task UpdateStore<T>(string path, Action<T> change)
        where T : new()
    {
        await StoreLock.WaitAsync().ConfigureAwait(false);
        try
        {
            var value = ReadStoreUnlocked<T>(path);
            change(value);
            Directory.CreateDirectory(Plugin.Instance!.DataFolderPath);
            await System.IO.File.WriteAllTextAsync(path, JsonSerializer.Serialize(value)).ConfigureAwait(false);
        }
        finally
        {
            StoreLock.Release();
        }
    }

    public class ReportBody
    {
        public Guid ItemId { get; set; }

        public string? Kind { get; set; }

        public string? Note { get; set; }
    }

    public class ReportEntry
    {
        public int Id { get; set; }

        public string User { get; set; } = string.Empty;

        public string? ItemId { get; set; }

        public string? Name { get; set; }

        public string? What { get; set; }

        public string? Kind { get; set; }

        public DateTime At { get; set; }
    }
}
