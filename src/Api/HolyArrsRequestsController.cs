using System.Net.Http.Headers;
using System.Reflection;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;
using Jellyfin.Data.Enums;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Entities.TV;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.HolyArrsRequests.Api;

/// <summary>Search, discover and request endpoints. Every call except the script needs a signed-in Jellyfin user.</summary>
[ApiController]
[Authorize]
[Route("HolyArrsRequests")]
public partial class HolyArrsRequestsController : ControllerBase
{
    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(20) };
    private static readonly SemaphoreSlim LogLock = new(1, 1);
    private static readonly HashSet<string> DiscoverRows = new(StringComparer.Ordinal) { "trending", "popular", "upcoming" };

    private readonly ILibraryManager _libraryManager;
    private readonly IUserManager _userManager;
    private readonly ILogger<HolyArrsRequestsController> _logger;

    public HolyArrsRequestsController(ILibraryManager libraryManager, IUserManager userManager, ILogger<HolyArrsRequestsController> logger)
    {
        _libraryManager = libraryManager;
        _userManager = userManager;
        _logger = logger;
    }

    [GeneratedRegex("^[0-9]{1,10}$")]
    private static partial Regex DigitsRegex();

    /// <summary>Serves the browser script.</summary>
    [HttpGet("ClientScript")]
    [AllowAnonymous]
    [Produces("application/javascript")]
    public ActionResult GetClientScript()
    {
        var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(typeof(Plugin).Namespace + ".Web.holyarrs-requests.js");
        if (stream is null)
        {
            return NotFound();
        }

        Response.Headers["Cache-Control"] = "no-cache";
        return File(stream, "application/javascript");
    }

    /// <summary>Finds movies and shows in HolyArrs.</summary>
    [HttpGet("Search")]
    public async Task<ActionResult> Search([FromQuery] string query)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        if (string.IsNullOrWhiteSpace(query) || query.Length > 200)
        {
            return BadRequest(new { error = "Type something to search for." });
        }

        var user = CurrentUser();
        var term = Uri.EscapeDataString(query.Trim());
        var moviesTask = GetJson($"/api/v1/titles/lookup?term={term}");
        var showsTask = GetJson($"/api/v1/shows/lookup?term={term}");
        await Task.WhenAll(moviesTask, showsTask).ConfigureAwait(false);

        if (moviesTask.Result is null && showsTask.Result is null)
        {
            return StatusCode(502, new { error = "HolyArrs did not answer." });
        }

        var results = new List<SearchResult>();
        AddResults(results, moviesTask.Result?["movies"] as JsonArray, "movie", user, 12);
        AddResults(results, showsTask.Result?["shows"] as JsonArray, "show", user, 12);
        _logger.LogInformation("HolyArrs search by {User} for \"{Query}\": {Count} results", user?.Username ?? "api key", Truncate(query.Trim(), 60), results.Count);

        return Ok(new { results = results.OrderByDescending(r => r.Votes).ToList() });
    }

    /// <summary>One Explore row from HolyArrs: trending, popular or upcoming movies or shows.</summary>
    [HttpGet("Discover")]
    public async Task<ActionResult> Discover([FromQuery] string row, [FromQuery] string? kind)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        if ((!DiscoverRows.Contains(row ?? string.Empty) && row != "genre" && row != "services") || (kind is not null && kind != "movie" && kind != "show"))
        {
            return BadRequest(new { error = "Bad request." });
        }

        var path = "/api/v1/discover?row=" + row + (kind is null ? string.Empty : "&kind=" + kind);
        if (row == "genre")
        {
            var g = Request.Query["g"].ToString();
            if (string.IsNullOrWhiteSpace(g) || g.Length > 60)
            {
                return BadRequest(new { error = "Bad request." });
            }

            path += "&g=" + Uri.EscapeDataString(g);
        }
        else if (row == "services")
        {
            var sv = Request.Query["services"].ToString();
            if (!System.Text.RegularExpressions.Regex.IsMatch(sv, "^[0-9]{1,8}(\\|[0-9]{1,8}){0,9}$"))
            {
                return BadRequest(new { error = "Bad request." });
            }

            path += "&services=" + Uri.EscapeDataString(sv) + "&region=" + Region();
        }
        var data = await GetJson(path).ConfigureAwait(false);
        if (data is null)
        {
            return StatusCode(502, new { error = "HolyArrs did not answer." });
        }

        var results = new List<SearchResult>();
        AddResults(results, data["items"] as JsonArray, kind ?? "movie", CurrentUser(), 20);
        return Ok(new { results });
    }

    /// <summary>Titles like a Jellyfin movie or show, from HolyArrs, that are not in Jellyfin yet.</summary>
    [HttpGet("Similar")]
    public async Task<ActionResult> Similar([FromQuery] Guid itemId)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        var item = itemId == Guid.Empty ? null : _libraryManager.GetItemById(itemId);
        item = item switch
        {
            Episode e => e.Series,
            Season s => s.Series,
            _ => item
        };

        string? kind = item switch
        {
            Series => "show",
            MediaBrowser.Controller.Entities.Movies.Movie => "movie",
            _ => null
        };
        var tmdb = item is null ? null : TmdbOf(item);
        if (kind is null || tmdb is null || !DigitsRegex().IsMatch(tmdb))
        {
            return Ok(new { results = Array.Empty<SearchResult>() });
        }

        var data = await GetJson($"/api/v1/metadata/{kind}/{tmdb}").ConfigureAwait(false);
        var results = new List<SearchResult>();
        AddResults(results, data?["similar"] as JsonArray, kind, CurrentUser(), 20);
        return Ok(new { results = results.Where(r => r.Status != "available" && r.Status != "blocked").ToList() });
    }

    /// <summary>A show's seasons, each marked as in Jellyfin, partly there, requested, or not asked for.</summary>
    [HttpGet("Show")]
    public async Task<ActionResult> Show([FromQuery] string tmdbId)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        if (string.IsNullOrEmpty(tmdbId) || !DigitsRegex().IsMatch(tmdbId))
        {
            return BadRequest(new { error = "Bad request." });
        }

        var meta = await GetJson($"/api/v1/metadata/show/{tmdbId}").ConfigureAwait(false);
        if (meta is null)
        {
            return StatusCode(502, new { error = "HolyArrs did not answer." });
        }

        // What each season looks like: 3 have, 2 partly, 1 requested, 0 nothing.
        var rank = new Dictionary<int, int>();
        void Mark(int season, int level)
        {
            if (!rank.TryGetValue(season, out var old) || level > old)
            {
                rank[season] = level;
            }
        }

        var counts = new Dictionary<int, int>();
        foreach (var s in (meta["seasons"] as JsonArray) ?? new JsonArray())
        {
            var n = Int(s?["number"]);
            if (n is not null)
            {
                counts[n.Value] = Int(s?["episode_count"]) ?? 0;
                Mark(n.Value, 0);
            }
        }

        foreach (var n in (meta["ask"]?["seasons"] as JsonArray) ?? new JsonArray())
        {
            if (Int(n) is int sn)
            {
                Mark(sn, 1);
            }
        }

        var titleId = Int(meta["title_id"]);
        if (titleId is not null)
        {
            var seasons = await GetJson($"/api/v1/titles/{titleId}/seasons").ConfigureAwait(false);
            foreach (var s in (seasons?["seasons"] as JsonArray) ?? new JsonArray())
            {
                if (Int(s?["number"]) is not int sn)
                {
                    continue;
                }

                var aired = Int(s?["aired"]) ?? 0;
                var have = Int(s?["in_library"]) ?? 0;
                if (aired > 0 && have >= aired)
                {
                    Mark(sn, 3);
                }
                else if (have > 0)
                {
                    Mark(sn, 2);
                }
                else if (s?["keep_up_to_date"]?.GetValue<bool>() == true)
                {
                    Mark(sn, 1);
                }
            }
        }

        var user = CurrentUser();
        var jellyfinId = FindJellyfinItem("show", tmdbId, user);
        if (jellyfinId is not null)
        {
            foreach (var (sn, have) in JellyfinEpisodeCounts(Guid.Parse(jellyfinId), user))
            {
                counts.TryGetValue(sn, out var total);
                Mark(sn, total > 0 && have >= total ? 3 : 2);
            }
        }

        var list = rank.OrderBy(kv => kv.Key == 0 ? int.MaxValue : kv.Key).Select(kv => new
        {
            number = kv.Key,
            episodes = counts.TryGetValue(kv.Key, out var c) ? c : (int?)null,
            state = kv.Value switch { 3 => "have", 2 => "partial", 1 => "requested", _ => "none" }
        }).ToList();

        return Ok(new
        {
            name = Str(meta["name"]),
            year = Int(meta["year"]),
            overview = Str(meta["overview"]),
            poster = Str(meta["poster"]),
            status = Str(meta["status"]),
            jellyfinId,
            inHolyArrs = titleId is not null,
            neverAdd =meta["never_add"]?.GetValue<bool>() ?? false,
            seasons = list
        });
    }

    /// <summary>Request choices: qualities for everyone; library folders and Pick rules for admins.</summary>
    [HttpGet("Options")]
    public async Task<ActionResult> Options([FromQuery] string kind)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        if (kind != "movie" && kind != "show")
        {
            return BadRequest(new { error = "Bad request." });
        }

        var settingsTask = GetJson("/api/v1/settings/asks");
        var isAdmin = User.IsInRole("Administrator");
        var foldersTask = isAdmin ? GetJson("/api/v1/library-folders") : Task.FromResult<JsonNode?>(null);
        var rulesTask = isAdmin ? GetJson("/api/v1/pick-rules") : Task.FromResult<JsonNode?>(null);
        await Task.WhenAll(settingsTask, foldersTask, rulesTask).ConfigureAwait(false);

        var me = CurrentUser();
        var mine = RulesFor(me);
        var note = me is null ? null : await RulesNote(mine, me.Username, kind).ConfigureAwait(false);
        var qualities = new List<object>();
        foreach (var q in (settingsTask.Result?["qualities"]?[kind] as JsonArray) ?? new JsonArray())
        {
            var id = Str(q?["id"]);
            if (id is null || q?["hidden"]?.GetValue<bool>() == true || q?["ready"]?.GetValue<bool>() == false)
            {
                continue;
            }

            var label = Str(q?["label"]);
            label = string.IsNullOrWhiteSpace(label) ? Str(q?["name"]) : label;
            label = string.IsNullOrWhiteSpace(label) ? (id == "4k" ? "4K" : id == "standard" ? "Standard" : id) : label;
            if (!mine.Allow4K && (Is4K(id) || Is4K(label)))
            {
                continue;
            }

            qualities.Add(new { id, label });
        }

        var folders = new List<object>();
        foreach (var f in (foldersTask.Result?["library_folders"] as JsonArray) ?? new JsonArray())
        {
            var label = Str(f?["label"]) ?? Str(f?["path"]) ?? string.Empty;
            if (Str(f?["kind"]) != kind || f?["look_only"]?.GetValue<bool>() == true || label.Contains("not managed", StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }

            folders.Add(new { id = Int(f?["id"]), label, path = Str(f?["path"]), defaultRulesId = Int(f?["default_pick_rules_id"]) });
        }

        var rules = new List<object>();
        foreach (var r in (rulesTask.Result?["pick_rules"] as JsonArray) ?? new JsonArray())
        {
            if ((r?["kinds"] as JsonArray)?.Any(k => Str(k) == kind) == true)
            {
                rules.Add(new { id = Int(r?["id"]), name = Str(r?["name"]) });
            }
        }

        return Ok(new { isAdmin, qualities, folders, rules, note });
    }

    /// <summary>Asks HolyArrs for a movie, a whole show, or chosen seasons.</summary>
    [HttpPost("Ask")]
    public async Task<ActionResult> Ask([FromBody] AskBody body)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        if (body is null || (body.Kind != "movie" && body.Kind != "show") || string.IsNullOrEmpty(body.TmdbId) || !DigitsRegex().IsMatch(body.TmdbId)
            || (body.Seasons is not null && (body.Seasons.Length > 200 || body.Seasons.Any(s => s < 0 || s > 500))))
        {
            return BadRequest(new { error = "Bad request." });
        }

        var user = CurrentUser();
        if (user is null)
        {
            return Unauthorized();
        }

        if (body.Quality is not null && !QualityRegex().IsMatch(body.Quality))
        {
            return BadRequest(new { error = "Bad request." });
        }

        var rules = RulesFor(user);
        var refused = await CheckRules(rules, user.Username, body).ConfigureAwait(false);
        if (refused is not null)
        {
            return refused;
        }

        var what = body.Kind == "show"
            ? body.FutureOnly ? "future episodes" : body.Seasons is { Length: > 0 } ? "seasons " + string.Join(",", body.Seasons.OrderBy(s => s)) : "all seasons"
            : "movie";

        try
        {
            if (body.LibraryFolderId > 0 || body.PickRulesId > 0)
            {
                if (!User.IsInRole("Administrator"))
                {
                    return StatusCode(403, new { error = "Only admins can choose the folder or quality profile." });
                }

                return await AddDirect(body, user, what).ConfigureAwait(false);
            }

            if (!rules.AutoApprove)
            {
                body.LibraryFolderId = 0;
                body.PickRulesId = 0;
                return await Hold(user, body, what).ConfigureAwait(false);
            }

            return await SendAsk(body, user.Username, what).ConfigureAwait(false);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException)
        {
            _logger.LogWarning(ex, "Could not reach HolyArrs");
            return StatusCode(502, new { error = "Could not reach HolyArrs." });
        }
    }

    // Sends a request to HolyArrs as the API key's owner and remembers which Jellyfin user it was for.
    private async Task<ActionResult> SendAsk(AskBody body, string userName, string what)
    {
        var payload = new JsonObject { ["id"] = "tmdb:" + body.TmdbId, ["kind"] = body.Kind };
        if (!string.IsNullOrEmpty(body.Quality))
        {
            payload["quality"] = body.Quality;
            if (!what.Contains(" in " + body.Quality, StringComparison.Ordinal))
            {
                what += " in " + body.Quality;
            }
        }

        if (body.Kind == "show")
        {
            if (body.Seasons is { Length: > 0 })
            {
                payload["seasons"] = new JsonArray(body.Seasons.Distinct().OrderBy(s => s).Select(s => (JsonNode)s).ToArray());
            }

            if (body.FutureOnly)
            {
                payload["future_only"] = true;
            }
        }

        var (status, text) = await Send(HttpMethod.Post, "/api/v1/asks", payload).ConfigureAwait(false);
        if (status is < 200 or > 299)
        {
            return Refused(userName, body, what, status, text);
        }

        _logger.LogInformation("{User} requested {Name} tmdb:{Id} ({What}) in HolyArrs", userName, body.Name, body.TmdbId, what);
        await AppendLog(userName, body, what).ConfigureAwait(false);
        return Ok(new { ok = true, state = Str(ParseOrNull(text)?["ask"]?["state_label"]) ?? "Requested" });
    }

    // Admin path: adds the title straight into the HolyArrs Library with the chosen folder and Pick rules,
    // the way Seerr adds to Radarr or Sonarr with a chosen root folder and quality profile.
    private async Task<ActionResult> AddDirect(AskBody body, Jellyfin.Database.Implementations.Entities.User user, string what)
    {
        var payload = new JsonObject { ["id"] = "tmdb:" + body.TmdbId, ["keep_up_to_date"] = true };
        if (body.LibraryFolderId > 0)
        {
            payload["library_folder_id"] = body.LibraryFolderId;
        }

        if (body.PickRulesId > 0)
        {
            payload["pick_rules_id"] = body.PickRulesId;
        }

        var seasons = body.Seasons?.Distinct().OrderBy(s => s).ToArray() ?? Array.Empty<int>();
        var pickSeasons = false;
        string path;
        if (body.Kind == "movie")
        {
            path = "/api/v1/titles";
            payload["search_on_add"] = true;
        }
        else
        {
            path = "/api/v1/shows";
            if (body.FutureOnly)
            {
                payload["seasons"] = "future";
                payload["new_seasons"] = "all";
                payload["search_on_add"] = true;
            }
            else if (seasons.Length == 0)
            {
                payload["seasons"] = "all";
                payload["new_seasons"] = "all";
                payload["search_on_add"] = true;
            }
            else
            {
                payload["seasons"] = "none";
                payload["new_seasons"] = "none";
                payload["search_on_add"] = false;
                pickSeasons = true;
            }
        }

        what += $" (folder {body.LibraryFolderId}, rules {body.PickRulesId})";
        var (status, text) = await Send(HttpMethod.Post, path, payload).ConfigureAwait(false);
        if (status is < 200 or > 299)
        {
            return Refused(user.Username, body, what, status, text);
        }

        if (pickSeasons)
        {
            var titleId = Int(ParseOrNull(text)?["title"]?["id"]);
            if (titleId is null)
            {
                _logger.LogWarning("HolyArrs added {Name} but gave no title id; seasons were not switched on", body.Name);
                return StatusCode(502, new { error = "Added, but HolyArrs did not say which title, so no season was switched on." });
            }

            foreach (var s in seasons)
            {
                var (ss, st) = await Send(HttpMethod.Put, $"/api/v1/titles/{titleId}/seasons/{s}", new JsonObject { ["keep_up_to_date"] = true }).ConfigureAwait(false);
                if (ss is < 200 or > 299)
                {
                    _logger.LogWarning("HolyArrs would not keep season {Season} of {Name} up to date: {Status} {Body}", s, body.Name, ss, Truncate(st, 200));
                }
            }

            var (sr, stx) = await Send(HttpMethod.Post, $"/api/v1/titles/{titleId}/search", new JsonObject()).ConfigureAwait(false);
            if (sr is < 200 or > 299)
            {
                _logger.LogWarning("HolyArrs search for {Name} did not start: {Status} {Body}", body.Name, sr, Truncate(stx, 200));
            }
        }

        _logger.LogInformation("{User} added {Name} tmdb:{Id} ({What}) to HolyArrs", user.Username, body.Name, body.TmdbId, what);
        await AppendLog(user.Username, body, what).ConfigureAwait(false);
        return Ok(new { ok = true, state = "Added" });
    }

    private ObjectResult Refused(string userName, AskBody body, string what, int status, string text)
    {
        _logger.LogWarning("HolyArrs refused {User}'s request for {Name} tmdb:{Id} ({What}): {Status} {Body}", userName, body.Name, body.TmdbId, what, status, Truncate(text, 300));
        return StatusCode(502, new { error = Str(ParseOrNull(text)?["error"]) ?? "HolyArrs refused the request." });
    }

    private async Task<(int Status, string Text)> Send(HttpMethod method, string path, JsonNode body)
    {
        var cfg = Plugin.Instance!.Configuration;
        using var req = new HttpRequestMessage(method, cfg.HolyArrsUrl.TrimEnd('/') + path)
        {
            Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json")
        };
        req.Headers.Add("X-Api-Key", cfg.ApiKey);
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        using var resp = await Http.SendAsync(req).ConfigureAwait(false);
        return ((int)resp.StatusCode, await resp.Content.ReadAsStringAsync().ConfigureAwait(false));
    }

    private static JsonNode? ParseOrNull(string text)
    {
        try
        {
            return JsonNode.Parse(text);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    [GeneratedRegex("^[a-z0-9_-]{1,40}$")]
    private static partial Regex QualityRegex();

    /// <summary>The signed-in user's recent requests made through this plugin.</summary>
    [HttpGet("MyRequests")]
    public async Task<ActionResult> MyRequests()
    {
        var user = CurrentUser();
        if (user is null)
        {
            return Unauthorized();
        }

        var all = await ReadLog().ConfigureAwait(false);
        return Ok(all.Where(e => string.Equals(e.User, user.Username, StringComparison.OrdinalIgnoreCase)).OrderByDescending(e => e.At).Take(50));
    }

    // Works for both HolyArrs shapes: lookups (ids.tmdb, owned_on, title_id) and Explore items (tmdb_id, kind, in_library, ask).
    private void AddResults(List<SearchResult> results, JsonArray? items, string defaultKind, Jellyfin.Database.Implementations.Entities.User? user, int max)
    {
        if (items is null)
        {
            return;
        }

        foreach (var node in items.Take(max))
        {
            if (node is not JsonObject item)
            {
                continue;
            }

            var tmdb = Str(item["tmdb_id"]) ?? Str(item["ids"]?["tmdb"]);
            if (string.IsNullOrEmpty(tmdb))
            {
                continue;
            }

            var kind = Str(item["kind"]) is "show" or "movie" ? Str(item["kind"])! : defaultKind;
            var ownedOn = (item["owned_on"] as JsonArray)?.Select(Str).ToList() ?? new List<string?>();
            var jellyfinId = FindJellyfinItem(kind, tmdb, user);

            string status;
            if (jellyfinId is not null || ownedOn.Contains("Jellyfin"))
            {
                status = "available";
            }
            else if (item["never_add"]?.GetValue<bool>() == true)
            {
                status = "blocked";
            }
            else if (item["title_id"] is not null || item["ask"] is JsonObject || item["in_library"]?.GetValue<bool>() == true)
            {
                status = "requested";
            }
            else
            {
                status = "none";
            }

            results.Add(new SearchResult
            {
                Votes = Int(item["votes"]) ?? 0,
                Kind = kind,
                TmdbId = tmdb,
                Name = Str(item["name"]),
                Year = Int(item["year"]),
                Poster = Str(item["poster"]),
                Overview = Truncate(Str(item["overview"]), 600),
                Status = status,
                JellyfinId = jellyfinId
            });
        }
    }

    private string? FindJellyfinItem(string kind, string tmdb, Jellyfin.Database.Implementations.Entities.User? user)
    {
        try
        {
            var query = user is null ? new InternalItemsQuery() : new InternalItemsQuery(user);
            query.IncludeItemTypes = new[] { kind == "movie" ? BaseItemKind.Movie : BaseItemKind.Series };
            query.HasAnyProviderId = new Dictionary<string, string> { { "Tmdb", tmdb } };
            query.Recursive = true;
            query.Limit = 1;
            return _libraryManager.GetItemList(query).FirstOrDefault()?.Id.ToString("N");
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Lookup by TMDB id failed");
            return null;
        }
    }

    private Dictionary<int, int> JellyfinEpisodeCounts(Guid seriesId, Jellyfin.Database.Implementations.Entities.User? user)
    {
        try
        {
            var query = user is null ? new InternalItemsQuery() : new InternalItemsQuery(user);
            query.AncestorIds = new[] { seriesId };
            query.IncludeItemTypes = new[] { BaseItemKind.Episode };
            query.Recursive = true;
            query.IsVirtualItem = false;
            return _libraryManager.GetItemList(query)
                .OfType<Episode>()
                .Where(e => e.ParentIndexNumber is not null)
                .GroupBy(e => e.ParentIndexNumber!.Value)
                .ToDictionary(g => g.Key, g => g.Select(e => e.IndexNumber).Distinct().Count());
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Episode count failed");
            return new Dictionary<int, int>();
        }
    }

    private static string? TmdbOf(BaseItem item)
    {
        foreach (var kv in item.ProviderIds)
        {
            if (string.Equals(kv.Key, "Tmdb", StringComparison.OrdinalIgnoreCase) && !string.IsNullOrWhiteSpace(kv.Value))
            {
                return kv.Value.Trim();
            }
        }

        return null;
    }

    private Jellyfin.Database.Implementations.Entities.User? CurrentUser()
    {
        var claim = User.FindFirst("Jellyfin-UserId")?.Value;
        return Guid.TryParse(claim, out var id) && id != Guid.Empty ? _userManager.GetUserById(id) : null;
    }

    private static (bool Ok, string? Error) CheckReady()
    {
        var cfg = Plugin.Instance?.Configuration;
        if (cfg is null || string.IsNullOrWhiteSpace(cfg.HolyArrsUrl) || string.IsNullOrWhiteSpace(cfg.ApiKey))
        {
            return (false, "HolyArrs Requests is not set up yet. An admin needs to enter the HolyArrs address and API key in the plugin settings.");
        }

        return (true, null);
    }

    private async Task<JsonNode?> GetJson(string path)
    {
        var cfg = Plugin.Instance!.Configuration;
        using var req = new HttpRequestMessage(HttpMethod.Get, cfg.HolyArrsUrl.TrimEnd('/') + path);
        req.Headers.Add("X-Api-Key", cfg.ApiKey);
        try
        {
            using var resp = await Http.SendAsync(req).ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode)
            {
                _logger.LogWarning("HolyArrs {Path} answered {Status}", path.Split('?')[0], (int)resp.StatusCode);
                return null;
            }

            return JsonNode.Parse(await resp.Content.ReadAsStringAsync().ConfigureAwait(false));
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException)
        {
            _logger.LogWarning(ex, "HolyArrs {Path} failed", path.Split('?')[0]);
            return null;
        }
    }

    private static string? Str(JsonNode? n)
    {
        if (n is not JsonValue v)
        {
            return null;
        }

        if (v.TryGetValue<string>(out var s))
        {
            return s;
        }

        return v.GetValueKind() is JsonValueKind.Number ? v.ToJsonString() : null;
    }

    private static int? Int(JsonNode? n)
    {
        if (n is not JsonValue v)
        {
            return null;
        }

        if (v.TryGetValue<int>(out var i))
        {
            return i;
        }

        if (v.TryGetValue<double>(out var d))
        {
            return (int)d;
        }

        return v.TryGetValue<string>(out var s) && int.TryParse(s, out var p) ? p : null;
    }

    private static string LogPath => Path.Combine(Plugin.Instance!.DataFolderPath, "requests.json");

    private static async Task<List<LogEntry>> ReadLog()
    {
        await LogLock.WaitAsync().ConfigureAwait(false);
        try
        {
            if (!System.IO.File.Exists(LogPath))
            {
                return new List<LogEntry>();
            }

            var text = await System.IO.File.ReadAllTextAsync(LogPath).ConfigureAwait(false);
            return JsonSerializer.Deserialize<List<LogEntry>>(text) ?? new List<LogEntry>();
        }
        catch (JsonException)
        {
            return new List<LogEntry>();
        }
        finally
        {
            LogLock.Release();
        }
    }

    private static async Task AppendLog(string user, AskBody body, string what)
    {
        var entries = await ReadLog().ConfigureAwait(false);
        entries.Add(new LogEntry { User = user, Kind = body.Kind!, TmdbId = body.TmdbId!, Name = body.Name, Poster = body.Poster, What = what, At = DateTime.UtcNow });
        if (entries.Count > 2000)
        {
            entries = entries.Skip(entries.Count - 2000).ToList();
        }

        await LogLock.WaitAsync().ConfigureAwait(false);
        try
        {
            Directory.CreateDirectory(Plugin.Instance!.DataFolderPath);
            await System.IO.File.WriteAllTextAsync(LogPath, JsonSerializer.Serialize(entries)).ConfigureAwait(false);
        }
        finally
        {
            LogLock.Release();
        }
    }

    private static string? Truncate(string? s, int max) => s is null || s.Length <= max ? s : s[..max] + "…";

    public class SearchResult
    {
        [JsonIgnore]
        public int Votes { get; set; }

        [JsonPropertyName("kind")]
        public string Kind { get; set; } = string.Empty;

        [JsonPropertyName("tmdbId")]
        public string TmdbId { get; set; } = string.Empty;

        [JsonPropertyName("name")]
        public string? Name { get; set; }

        [JsonPropertyName("year")]
        public int? Year { get; set; }

        [JsonPropertyName("poster")]
        public string? Poster { get; set; }

        [JsonPropertyName("overview")]
        public string? Overview { get; set; }

        [JsonPropertyName("status")]
        public string Status { get; set; } = "none";

        [JsonPropertyName("jellyfinId")]
        public string? JellyfinId { get; set; }

        /// <summary>A line under the title, such as the character someone plays.</summary>
        [JsonPropertyName("sub")]
        public string? Sub { get; set; }

        [JsonPropertyName("pop")]
        public double? Pop { get; set; }
    }

    public class AskBody
    {
        [JsonPropertyName("kind")]
        public string? Kind { get; set; }

        [JsonPropertyName("tmdbId")]
        public string? TmdbId { get; set; }

        [JsonPropertyName("name")]
        public string? Name { get; set; }

        [JsonPropertyName("poster")]
        public string? Poster { get; set; }

        [JsonPropertyName("seasons")]
        public int[]? Seasons { get; set; }

        [JsonPropertyName("futureOnly")]
        public bool FutureOnly { get; set; }

        [JsonPropertyName("quality")]
        public string? Quality { get; set; }

        [JsonPropertyName("libraryFolderId")]
        public int LibraryFolderId { get; set; }

        [JsonPropertyName("pickRulesId")]
        public int PickRulesId { get; set; }
    }

    public class LogEntry
    {
        public string User { get; set; } = string.Empty;

        public string Kind { get; set; } = string.Empty;

        public string TmdbId { get; set; } = string.Empty;

        public string? Name { get; set; }

        public string? Poster { get; set; }

        public string? What { get; set; }

        public DateTime At { get; set; }
    }
}
