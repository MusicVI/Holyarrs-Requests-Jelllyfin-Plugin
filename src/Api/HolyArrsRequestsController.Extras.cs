using System.Collections.Concurrent;
using System.Globalization;
using System.Reflection;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.HolyArrsRequests.Api;

/// <summary>
/// Browsing TMDB with filters (genre, studio, network, theme, service, language, years, score), collections data,
/// the watchlist ("tell me when it's out") and reasons for turned-down requests.
/// </summary>
public partial class HolyArrsRequestsController
{
    private static readonly ConcurrentDictionary<string, (DateTime At, JsonNode? Data)> TmdbCache = new(StringComparer.Ordinal);
    private static readonly HashSet<string> BrowseSorts = new(StringComparer.Ordinal) { "popular", "rating", "newest", "oldest" };
    private static string? _tmdbKey;

    private static string WatchPath => Path.Combine(Plugin.Instance!.DataFolderPath, "watchlist.json");

    private static string ReasonsPath => Path.Combine(Plugin.Instance!.DataFolderPath, "reasons.json");

    /// <summary>
    /// Movies or shows from TMDB, filtered. One of genre (name), company, network, keyword or services narrows it;
    /// language, years, score and sort refine it.
    /// </summary>
    [HttpGet("Browse")]
    public async Task<ActionResult> Browse(
        [FromQuery] string kind,
        [FromQuery] string? genre,
        [FromQuery] int? company,
        [FromQuery] int? network,
        [FromQuery] int? keyword,
        [FromQuery] string? services,
        [FromQuery] string? language,
        [FromQuery] int? yearFrom,
        [FromQuery] int? yearTo,
        [FromQuery] double? minScore,
        [FromQuery] string? sort,
        [FromQuery] int page = 1)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        sort ??= "popular";
        if ((kind != "movie" && kind != "show") || !BrowseSorts.Contains(sort) || page is < 1 or > 50
            || (genre is not null && (genre.Length > 60 || string.IsNullOrWhiteSpace(genre)))
            || (services is not null && !System.Text.RegularExpressions.Regex.IsMatch(services, "^[0-9]{1,8}(\\|[0-9]{1,8}){0,9}$"))
            || (language is not null && !System.Text.RegularExpressions.Regex.IsMatch(language, "^[a-z]{2}$"))
            || yearFrom is < 1870 or > 2100 || yearTo is < 1870 or > 2100 || minScore is < 0 or > 10
            || company is < 1 || network is < 1 || keyword is < 1)
        {
            return BadRequest(new { error = "Bad request." });
        }

        var user = CurrentUser();
        var tv = kind == "show";
        if (TmdbKey() is null)
        {
            return await BrowseFallback(kind, genre, services, user).ConfigureAwait(false);
        }

        // Networks only make shows.
        if (network is not null && !tv)
        {
            return Ok(new { results = Array.Empty<object>(), page = 1, totalPages = 0 });
        }

        var q = new List<string> { "include_adult=false", "page=" + page.ToString(CultureInfo.InvariantCulture), "language=en-US" };
        var dateField = tv ? "first_air_date" : "primary_release_date";
        q.Add("sort_by=" + sort switch
        {
            "rating" => "vote_average.desc",
            "newest" => dateField + ".desc",
            "oldest" => dateField + ".asc",
            _ => "popularity.desc"
        });

        if (!string.IsNullOrWhiteSpace(genre))
        {
            var gid = await GenreId(tv ? "tv" : "movie", genre).ConfigureAwait(false);
            if (gid is null)
            {
                return Ok(new { results = Array.Empty<object>(), page = 1, totalPages = 0 });
            }

            q.Add("with_genres=" + gid);
        }

        if (company is not null)
        {
            q.Add("with_companies=" + company);
        }

        if (network is not null)
        {
            q.Add("with_networks=" + network);
        }

        if (keyword is not null)
        {
            q.Add("with_keywords=" + keyword);
        }

        if (services is not null)
        {
            q.Add("with_watch_providers=" + Uri.EscapeDataString(services));
            q.Add("watch_region=" + Region());
            q.Add("with_watch_monetization_types=" + Uri.EscapeDataString("flatrate|free|ads"));
        }

        if (language is not null)
        {
            q.Add("with_original_language=" + language);
        }

        if (yearFrom is not null)
        {
            q.Add(dateField + ".gte=" + yearFrom + "-01-01");
        }

        // Newest first means released ones, not announcements years away.
        var lte = yearTo is not null ? yearTo + "-12-31" : sort == "newest" ? DateTime.UtcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture) : null;
        if (lte is not null)
        {
            q.Add(dateField + ".lte=" + lte);
        }

        if (minScore is not null)
        {
            q.Add("vote_average.gte=" + minScore.Value.ToString("0.#", CultureInfo.InvariantCulture));
        }

        // Top rated and score filters: skip titles hardly anyone rated.
        if (sort == "rating" || minScore is not null)
        {
            q.Add("vote_count.gte=" + (sort == "rating" ? "300" : "50"));
        }

        var d = await TmdbGet("/discover/" + (tv ? "tv" : "movie") + "?" + string.Join("&", q)).ConfigureAwait(false);
        if (d is null)
        {
            return await BrowseFallback(kind, genre, services, user).ConfigureAwait(false);
        }

        var titles = await TitlesByTmdb().ConfigureAwait(false);
        var results = new List<SearchResult>();
        foreach (var r in (d["results"] as JsonArray) ?? new JsonArray())
        {
            var id = Int(r?["id"])?.ToString(CultureInfo.InvariantCulture);
            if (r is null || id is null)
            {
                continue;
            }

            var date = Str(r[tv ? "first_air_date" : "release_date"]);
            int? year = date is { Length: >= 4 } && int.TryParse(date[..4], out var y) ? y : null;
            var score = Double(r["vote_average"]);
            var votes = Int(r["vote_count"]) ?? 0;
            results.Add(MakeResult(kind, id, Str(r[tv ? "name" : "title"]), year, TmdbImage(Str(r["poster_path"])), Str(r["overview"]),
                titles.ContainsKey(kind + ":" + id), false, score > 0 && votes >= 20 ? "★ " + score.Value.ToString("0.0", CultureInfo.InvariantCulture) : null,
                user, Double(r["popularity"])));
        }

        return Ok(new { results, page = Int(d["page"]) ?? page, totalPages = Math.Min(Int(d["total_pages"]) ?? 1, 50) });
    }

    /// <summary>The name (and logo) of a studio, network or theme, for page headings.</summary>
    [HttpGet("BrowseName")]
    public async Task<ActionResult> BrowseName([FromQuery] string type, [FromQuery] int id)
    {
        if (type is not ("company" or "network" or "keyword") || id < 1 || !CheckReady().Ok)
        {
            return BadRequest(new { error = "Bad request." });
        }

        var d = await TmdbGet("/" + type + "/" + id).ConfigureAwait(false);
        return Ok(new { name = Str(d?["name"]), logo = TmdbImage(Str(d?["logo_path"]), "w300"), country = Str(d?["origin_country"]) });
    }

    // Without a TMDB key: HolyArrs's own genre and service rows, unfiltered.
    private async Task<ActionResult> BrowseFallback(string kind, string? genre, string? services, Jellyfin.Database.Implementations.Entities.User? user)
    {
        string? path = !string.IsNullOrWhiteSpace(genre) ? "/api/v1/discover?row=genre&kind=" + kind + "&g=" + Uri.EscapeDataString(genre)
            : services is not null ? "/api/v1/discover?row=services&kind=" + kind + "&services=" + Uri.EscapeDataString(services) + "&region=" + Region()
            : null;
        var results = new List<SearchResult>();
        if (path is not null)
        {
            AddResults(results, (await GetJson(path).ConfigureAwait(false))?["items"] as JsonArray, kind, user, 20);
        }

        return Ok(new { results, page = 1, totalPages = 1, limited = true });
    }

    // TMDB's genre id for a name; shows have combined genres ("Action & Adventure", "Sci-Fi & Fantasy").
    private async Task<int?> GenreId(string type, string name)
    {
        var d = await TmdbGet("/genre/" + type + "/list?language=en-US").ConfigureAwait(false);
        var list = ((d?["genres"] as JsonArray) ?? new JsonArray()).Where(g => g is not null).Select(g => (Id: Int(g!["id"]), Name: Str(g["name"]) ?? string.Empty)).ToList();
        var alias = name switch
        {
            "Science Fiction" or "Fantasy" when type == "tv" => "Sci-Fi & Fantasy",
            "Action" or "Adventure" when type == "tv" => "Action & Adventure",
            "War" when type == "tv" => "War & Politics",
            "Sci-Fi & Fantasy" when type == "movie" => "Science Fiction",
            "Action & Adventure" when type == "movie" => "Action",
            "War & Politics" when type == "movie" => "War",
            _ => name
        };
        return list.FirstOrDefault(g => string.Equals(g.Name, alias, StringComparison.OrdinalIgnoreCase)).Id
            ?? list.FirstOrDefault(g => g.Name.Contains(name, StringComparison.OrdinalIgnoreCase)).Id;
    }

    // Jellyfin's TMDB key: the one its TMDB client uses (a custom key if set), else the built-in one.
    private string? TmdbKey()
    {
        if (_tmdbKey is not null)
        {
            return _tmdbKey;
        }

        string? key = null;
        try
        {
            var client = TmdbClient();
            var lib = client?.GetType().GetField("_tmDbClient", BindingFlags.NonPublic | BindingFlags.Instance)?.GetValue(client);
            key = Prop(lib, "ApiKey") as string;
            if (string.IsNullOrEmpty(key))
            {
                var utils = AppDomain.CurrentDomain.GetAssemblies()
                    .Select(a => a.GetType("MediaBrowser.Providers.Plugins.Tmdb.TmdbUtils", false))
                    .FirstOrDefault(t => t is not null);
                key = utils?.GetField("ApiKey", BindingFlags.Public | BindingFlags.Static)?.GetValue(null) as string;
            }
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "TMDB key lookup failed");
        }

        _tmdbKey = string.IsNullOrEmpty(key) ? null : key;
        return _tmdbKey;
    }

    // A TMDB API call, cached for 30 minutes.
    private async Task<JsonNode?> TmdbGet(string path)
    {
        if (TmdbCache.TryGetValue(path, out var hit) && DateTime.UtcNow - hit.At < TimeSpan.FromMinutes(30))
        {
            return hit.Data;
        }

        var key = TmdbKey();
        if (key is null)
        {
            return null;
        }

        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
            using var req = new HttpRequestMessage(HttpMethod.Get, "https://api.themoviedb.org/3" + path + (path.Contains('?', StringComparison.Ordinal) ? "&" : "?") + "api_key=" + Uri.EscapeDataString(key));
            using var resp = await Http.SendAsync(req, cts.Token).ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode)
            {
                _logger.LogDebug("TMDB {Path} answered {Status}", path.Split('?')[0], (int)resp.StatusCode);
                return null;
            }

            var data = JsonNode.Parse(await resp.Content.ReadAsStringAsync(cts.Token).ConfigureAwait(false));
            if (TmdbCache.Count > 2000)
            {
                TmdbCache.Clear();
            }

            TmdbCache[path] = (DateTime.UtcNow, data);
            return data;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException)
        {
            _logger.LogDebug(ex, "TMDB {Path} failed", path.Split('?')[0]);
            return null;
        }
    }

    // Studios, networks and themes of a title, with TMDB ids so they can be browsed.
    private async Task<(List<object> Companies, List<object> Networks, List<object> Keywords)> TitleTags(string kind, string tmdbId)
    {
        var d = await TmdbGet("/" + (kind == "show" ? "tv" : "movie") + "/" + tmdbId + "?append_to_response=keywords&language=en-US").ConfigureAwait(false);
        static List<object> Named(JsonNode? arr, int max) => ((arr as JsonArray) ?? new JsonArray())
            .Where(x => x is not null && Int(x["id"]) is not null && !string.IsNullOrEmpty(Str(x["name"])))
            .Take(max)
            .Select(x => (object)new { id = Int(x!["id"]), name = Str(x["name"]), logo = TmdbImage(Str(x["logo_path"]), "w185") })
            .ToList();
        var kw = d?["keywords"]?["keywords"] ?? d?["keywords"]?["results"];
        return (Named(d?["production_companies"], 4), Named(d?["networks"], 3), Named(kw, 14));
    }

    /* ---------- Watchlist ---------- */

    /// <summary>My watchlist: titles to request later, with whether they're out yet.</summary>
    [HttpGet("Watchlist")]
    public async Task<ActionResult> Watchlist()
    {
        var user = CurrentUser();
        if (user is null)
        {
            return Ok(new { items = Array.Empty<object>() });
        }

        var titles = CheckReady().Ok ? await TitlesByTmdb().ConfigureAwait(false) : new Dictionary<string, int>();
        var mine = (await ReadStore<List<WatchEntry>>(WatchPath).ConfigureAwait(false))
            .Where(w => string.Equals(w.UserId, user.Id.ToString("N"), StringComparison.OrdinalIgnoreCase))
            .OrderByDescending(w => w.AddedAt);
        var items = mine.Select(w =>
        {
            var r = MakeResult(w.Kind, w.TmdbId, w.Name, w.Year, w.Poster, null, titles.ContainsKey(w.Kind + ":" + w.TmdbId), false, WatchSub(w), user, null);
            return new { kind = r.Kind, tmdbId = r.TmdbId, name = r.Name, year = r.Year, poster = r.Poster, status = r.Status, jellyfinId = r.JellyfinId, sub = r.Sub, isOut = IsOut(w), outDate = w.OutDate };
        }).ToList();
        return Ok(new { items });
    }

    /// <summary>Put a title on my watchlist.</summary>
    [HttpPost("Watchlist")]
    public async Task<ActionResult> AddToWatchlist([FromBody] AskBody body)
    {
        var user = CurrentUser();
        if (user is null)
        {
            return Unauthorized();
        }

        if (body is null || (body.Kind != "movie" && body.Kind != "show") || string.IsNullOrEmpty(body.TmdbId) || !DigitsRegex().IsMatch(body.TmdbId))
        {
            return BadRequest(new { error = "Bad request." });
        }

        var m = CheckReady().Ok ? await GetJson($"/api/v1/metadata/{body.Kind}/{body.TmdbId}").ConfigureAwait(false) : null;
        var entry = new WatchEntry
        {
            UserId = user.Id.ToString("N"),
            User = user.Username,
            Kind = body.Kind,
            TmdbId = body.TmdbId,
            Name = Truncate(Str(m?["name"]) ?? body.Name, 200),
            Poster = WebImage(Str(m?["poster"])) ?? body.Poster,
            Year = Int(m?["year"]),
            AddedAt = DateTime.UtcNow,
            CheckedAt = DateTime.UtcNow,
            OutDate = OutDateOf(body.Kind, m)
        };
        var full = false;
        await UpdateStore<List<WatchEntry>>(WatchPath, list =>
        {
            list.RemoveAll(w => w.UserId == entry.UserId && w.Kind == entry.Kind && w.TmdbId == entry.TmdbId);
            if (list.Count(w => w.UserId == entry.UserId) >= 300)
            {
                full = true;
                return;
            }

            list.Add(entry);
        }).ConfigureAwait(false);
        if (full)
        {
            return StatusCode(429, new { error = "Your watchlist is full (300 titles)." });
        }

        return Ok(new { ok = true, isOut = IsOut(entry), outDate = entry.OutDate });
    }

    /// <summary>Take a title off my watchlist.</summary>
    [HttpDelete("Watchlist")]
    public async Task<ActionResult> RemoveFromWatchlist([FromQuery] string kind, [FromQuery] string tmdbId)
    {
        var user = CurrentUser();
        if (user is null)
        {
            return Unauthorized();
        }

        var id = user.Id.ToString("N");
        await UpdateStore<List<WatchEntry>>(WatchPath, list => list.RemoveAll(w => w.UserId == id && w.Kind == kind && w.TmdbId == tmdbId)).ConfigureAwait(false);
        return Ok(new { ok = true });
    }

    private static async Task<WatchEntry?> MyWatchEntry(Jellyfin.Database.Implementations.Entities.User? user, string kind, string tmdbId)
    {
        if (user is null)
        {
            return null;
        }

        var id = user.Id.ToString("N");
        return (await ReadStore<List<WatchEntry>>(WatchPath).ConfigureAwait(false)).FirstOrDefault(w => w.UserId == id && w.Kind == kind && w.TmdbId == tmdbId);
    }

    // When a title can be watched at home: a movie's digital (or disc) release, else 90 days after cinemas; a show's first episode.
    private static string? OutDateOf(string kind, JsonNode? m)
    {
        var dates = m?["dates"];
        if (dates is null)
        {
            return null;
        }

        if (kind == "show")
        {
            return Day(Str(dates["first_air"]));
        }

        var home = Day(Str(dates["digital"])) ?? Day(Str(dates["physical"]));
        if (home is not null)
        {
            return home;
        }

        var cinema = Day(Str(dates["theaters"]));
        return cinema is not null && DateTime.TryParse(cinema, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var c)
            ? c.AddDays(90).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)
            : null;
    }

    private static string? Day(string? s) => s is { Length: >= 10 } && DateTime.TryParse(s[..10], CultureInfo.InvariantCulture, DateTimeStyles.None, out _) ? s[..10] : null;

    private static bool IsOut(WatchEntry w) =>
        w.OutDate is not null && string.CompareOrdinal(w.OutDate, DateTime.UtcNow.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)) <= 0;

    private static string? WatchSub(WatchEntry w)
    {
        if (w.OutDate is null)
        {
            return "No release date yet";
        }

        if (IsOut(w))
        {
            return "Out now";
        }

        var d = DateTime.Parse(w.OutDate, CultureInfo.InvariantCulture);
        return "Out " + d.ToString(d.Year == DateTime.UtcNow.Year ? "d MMM" : "d MMM yyyy", CultureInfo.InvariantCulture);
    }

    /* ---------- Reasons for turned-down requests ---------- */

    private static async Task SaveReason(string? kind, string? tmdbId, string? reason)
    {
        if (string.IsNullOrEmpty(kind) || string.IsNullOrEmpty(tmdbId))
        {
            return;
        }

        var text = Truncate(reason?.Trim(), 300);
        await UpdateStore<Dictionary<string, ReasonEntry>>(ReasonsPath, all =>
        {
            foreach (var old in all.Where(x => x.Value.At < DateTime.UtcNow.AddDays(-60)).Select(x => x.Key).ToList())
            {
                all.Remove(old);
            }

            if (string.IsNullOrEmpty(text))
            {
                all.Remove(kind + ":" + tmdbId);
            }
            else
            {
                all[kind + ":" + tmdbId] = new ReasonEntry { Reason = text, At = DateTime.UtcNow };
            }
        }).ConfigureAwait(false);
    }

    private static async Task<Dictionary<string, ReasonEntry>> Reasons() =>
        await ReadStore<Dictionary<string, ReasonEntry>>(ReasonsPath).ConfigureAwait(false);

    public class WatchEntry
    {
        public string UserId { get; set; } = string.Empty;

        public string User { get; set; } = string.Empty;

        public string Kind { get; set; } = string.Empty;

        public string TmdbId { get; set; } = string.Empty;

        public string? Name { get; set; }

        public string? Poster { get; set; }

        public int? Year { get; set; }

        public DateTime AddedAt { get; set; }

        /// <summary>yyyy-MM-dd when it can be watched at home, if known.</summary>
        public string? OutDate { get; set; }

        public DateTime CheckedAt { get; set; }
    }

    public class ReasonEntry
    {
        [JsonPropertyName("reason")]
        public string? Reason { get; set; }

        [JsonPropertyName("at")]
        public DateTime At { get; set; }
    }
}
