using System.Reflection;
using System.Text.Json.Nodes;
using MediaBrowser.Controller.Configuration;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.HolyArrsRequests.Api;

/// <summary>
/// Title pages for movies and shows that aren't in Jellyfin yet (cast, trailer, links), people (all their movies and shows),
/// and browsing by genre or streaming service.
/// </summary>
public partial class HolyArrsRequestsController
{
    private static readonly object TmdbLock = new();
    private static Type? _tmdbType;
    private static object? _tmdb;
    private static bool _tmdbMissing;

    /// <summary>Everything for a title page: details, cast, trailer, where to watch, links and similar titles.</summary>
    [HttpGet("Title")]
    public async Task<ActionResult> Title([FromQuery] string kind, [FromQuery] string tmdbId)
    {
        var (ok, error) = CheckReady();
        if (!ok)
        {
            return StatusCode(503, new { error });
        }

        if ((kind != "movie" && kind != "show") || string.IsNullOrEmpty(tmdbId) || !DigitsRegex().IsMatch(tmdbId))
        {
            return BadRequest(new { error = "Bad request." });
        }

        var metaTask = GetJson($"/api/v1/metadata/{kind}/{tmdbId}");
        var imdbTask = ImdbId(kind, tmdbId);
        var titlesTask = TitlesByTmdb();
        var tagsTask = TitleTags(kind, tmdbId);
        var watchTask = MyWatchEntry(CurrentUser(), kind, tmdbId);
        await Task.WhenAll(metaTask, imdbTask, titlesTask, tagsTask, watchTask).ConfigureAwait(false);
        var m = metaTask.Result;
        if (m is null)
        {
            return StatusCode(502, new { error = "HolyArrs did not answer." });
        }

        var user = CurrentUser();
        var jellyfinId = FindJellyfinItem(kind, tmdbId, user);
        titlesTask.Result.TryGetValue(kind + ":" + tmdbId, out var titleId);
        var status = jellyfinId is not null ? "available"
            : m["never_add"]?.GetValue<bool>() == true ? "blocked"
            : titleId > 0 || m["ask"] is JsonObject || m["in_library"]?.GetValue<bool>() == true ? "requested"
            : "none";

        var cast = new List<object>();
        var crew = new List<object>();
        foreach (var p in (m["people"] as JsonArray) ?? new JsonArray())
        {
            if (p is null)
            {
                continue;
            }

            var role = Str(p["role"]) ?? string.Empty;
            var person = new { id = Str(p["id"]), name = Str(p["name"]), character = Str(p["character"]), role, profile = WebImage(Str(p["profile"])) };
            if (role == "actor")
            {
                cast.Add(person);
            }
            else
            {
                crew.Add(person);
            }
        }

        // A trailer to play: official English trailers first, then any trailer, then a teaser.
        var videos = ((m["videos"] as JsonArray) ?? new JsonArray()).Where(v => v is not null && !string.IsNullOrEmpty(Str(v["key"]))).ToList();
        var trailer = videos
            .OrderBy(v => Str(v!["type"]) == "Trailer" ? 0 : Str(v!["type"]) == "Teaser" ? 1 : 2)
            .ThenBy(v => v!["official"]?.GetValue<bool>() == true ? 0 : 1)
            .ThenBy(v => Str(v!["language"]) == "en" ? 0 : 1)
            .FirstOrDefault();

        var streaming = ((m["streaming"] as JsonArray) ?? new JsonArray())
            .Where(s => s is not null && Int(s["id"]) is not null)
            .Select(s => new { id = Int(s!["id"]), name = Str(s["name"]), logo = WebImage(Str(s["logo"])) })
            .ToList();

        var similar = new List<SearchResult>();
        AddResults(similar, m["similar"] as JsonArray, kind, user, 20);

        var seasons = ((m["seasons"] as JsonArray) ?? new JsonArray())
            .Where(s => s is not null && Int(s["number"]) > 0)
            .Count();

        // The movie series it belongs to, when there's more than this one.
        object? collection = null;
        if (m["collection"] is JsonObject col && col["parts"] is JsonArray parts && parts.Count > 1)
        {
            var list = new List<SearchResult>();
            AddResults(list, parts, "movie", user, 40);
            collection = new { id = Str(col["id"]), name = Str(col["name"]), parts = list };
        }

        var (companies, networks, keywords) = tagsTask.Result;
        var outDate = OutDateOf(kind, m);

        return Ok(new
        {
            kind,
            tmdbId,
            name = Str(m["name"]),
            year = Int(m["year"]),
            overview = Str(m["overview"]),
            tagline = Str(m["tagline"]),
            poster = WebImage(Str(m["poster"])),
            backdrop = WebImage(Str(m["backdrop"])),
            logo = WebImage(Str(m["logo"])),
            genres = (m["genres"] as JsonArray)?.Select(Str).Where(g => !string.IsNullOrEmpty(g)).ToList(),
            runtime = Int(m["runtime_minutes"]),
            rating = Str(m["rating"]),
            score = Double(m["score"]),
            votes = Int(m["votes"]),
            state = Str(m["status"]),
            released = Str(m["dates"]?["theaters"]) ?? Str(m["dates"]?["digital"]) ?? Str(m["dates"]?["first_air"]),
            lastAired = Str(m["dates"]?["last_air"]),
            seasons = kind == "show" ? seasons : (int?)null,
            studios = (m["studios"] as JsonArray)?.Select(Str).Where(g => !string.IsNullOrEmpty(g)).Take(3).ToList(),
            cast,
            crew,
            trailer = trailer is null ? null : new { key = Str(trailer["key"]), name = Str(trailer["name"]) },
            streaming,
            imdbId = imdbTask.Result,
            status,
            jellyfinId,
            // Admins can manage titles HolyArrs already keeps.
            titleId = titleId > 0 && User.IsInRole("Administrator") ? titleId : (int?)null,
            similar = similar.Where(s => s.TmdbId != tmdbId).ToList(),
            collection,
            companies,
            networks,
            keywords,
            originalLanguage = Str(m["original_language"]),
            onWatchlist = watchTask.Result is not null,
            outDate,
            isOut = outDate is not null && string.CompareOrdinal(outDate, DateTime.UtcNow.ToString("yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture)) <= 0
        });
    }

    /// <summary>Other titles by the director (movies) or creator (shows).</summary>
    [HttpGet("MoreFrom")]
    public async Task<ActionResult> MoreFrom([FromQuery] string kind, [FromQuery] string tmdbId)
    {
        if ((kind != "movie" && kind != "show") || string.IsNullOrEmpty(tmdbId) || !DigitsRegex().IsMatch(tmdbId) || !CheckReady().Ok)
        {
            return Ok(new { results = Array.Empty<object>() });
        }

        var d = await GetJson($"/api/v1/metadata/{kind}/{tmdbId}/more-from").ConfigureAwait(false);
        var results = new List<SearchResult>();
        AddResults(results, d?["items"] as JsonArray, kind, CurrentUser(), 20);
        return Ok(new { person = Str(d?["person"]), role = Str(d?["role"]), results });
    }

    /// <summary>A person and everything they're in: movies (from HolyArrs) and shows (from TMDB, through Jellyfin).</summary>
    [HttpGet("Person")]
    public async Task<ActionResult> Person([FromQuery] string tmdbId)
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

        var haTask = GetJson($"/api/v1/people/{tmdbId}?page_size=100");
        var pid = int.Parse(tmdbId, System.Globalization.CultureInfo.InvariantCulture);
        var tmTask = TmdbCall("GetPersonAsync", pid, "en-US", Region());
        var tvTask = TvCredits(pid);
        var titlesTask = TitlesByTmdb();
        await Task.WhenAll(haTask, tmTask, tvTask, titlesTask).ConfigureAwait(false);
        var ha = haTask.Result;
        var tm = tmTask.Result;
        var tv = tvTask.Result ?? Prop(tm, "TvCredits");
        if (ha is null && tm is null)
        {
            return StatusCode(502, new { error = "Could not find this person." });
        }

        var user = CurrentUser();
        var titles = titlesTask.Result;
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var movies = new List<SearchResult>();
        foreach (var arr in new[] { ha?["coming_soon"] as JsonArray, ha?["movies"] as JsonArray, ha?["library"] as JsonArray })
        {
            foreach (var x in arr ?? new JsonArray())
            {
                var tmdb = Str(x?["ids"]?["tmdb"]) ?? Str(x?["tmdb_id"]);
                if (x is null || string.IsNullOrEmpty(tmdb) || !seen.Add("movie:" + tmdb))
                {
                    continue;
                }

                var chars = (x["characters"] as JsonArray)?.Select(Str).Where(c => !string.IsNullOrWhiteSpace(c)).ToList();
                if (chars is { Count: > 0 } && chars.All(IsSelf))
                {
                    continue;
                }

                var roles = (x["roles"] as JsonArray)?.Select(Str).Where(c => !string.IsNullOrWhiteSpace(c)).ToList();
                movies.Add(MakeResult("movie", tmdb, Str(x["name"]), Int(x["year"]), WebImage(Str(x["poster"])), Str(x["overview"]),
                    Int(x["title_id"]) is not null || titles.ContainsKey("movie:" + tmdb), x["never_add"]?.GetValue<bool>() == true,
                    chars is { Count: > 0 } ? "as " + string.Join(" / ", chars) : roles is { Count: > 0 } && roles[0] != "Actor" ? string.Join(", ", roles) : null,
                    user, Double(x["popularity"])));
            }
        }

        // TMDB movie credits as a fallback, when HolyArrs didn't answer.
        if (ha is null)
        {
            foreach (var r in Items(Prop(Prop(tm, "MovieCredits"), "Cast")))
            {
                var tmdb = Prop(r, "Id")?.ToString();
                if (string.IsNullOrEmpty(tmdb) || !seen.Add("movie:" + tmdb))
                {
                    continue;
                }

                movies.Add(MakeResult("movie", tmdb, Prop(r, "Title") as string, (Prop(r, "ReleaseDate") as DateTime?)?.Year, TmdbImage(Prop(r, "PosterPath") as string), null,
                    titles.ContainsKey("movie:" + tmdb), false, Character(Prop(r, "Character") as string), user, null));
            }
        }

        var shows = new List<SearchResult>();
        foreach (var r in Items(Prop(tv, "Cast")))
        {
            var tmdb = Prop(r, "Id")?.ToString();
            var character = Prop(r, "Character") as string;
            // Talk shows and award nights, where they appear as themselves, aren't what people look for.
            if (string.IsNullOrEmpty(tmdb) || IsSelf(character) || !seen.Add("show:" + tmdb))
            {
                continue;
            }

            var episodes = Prop(r, "EpisodeCount") as int?;
            var sub = Character(character);
            if (episodes > 0)
            {
                sub = (sub is null ? string.Empty : sub + " · ") + episodes + (episodes == 1 ? " episode" : " episodes");
            }

            shows.Add(MakeResult("show", tmdb, Prop(r, "Name") as string, (Prop(r, "FirstAirDate") as DateTime?)?.Year, TmdbImage(Prop(r, "PosterPath") as string), null,
                titles.ContainsKey("show:" + tmdb), false, sub, user, episodes));
        }

        // Directors, writers and creators: their shows from the crew list.
        foreach (var r in Items(Prop(tv, "Crew")))
        {
            var tmdb = Prop(r, "Id")?.ToString();
            if (string.IsNullOrEmpty(tmdb) || !seen.Add("show:" + tmdb))
            {
                continue;
            }

            shows.Add(MakeResult("show", tmdb, Prop(r, "Name") as string, (Prop(r, "FirstAirDate") as DateTime?)?.Year, TmdbImage(Prop(r, "PosterPath") as string), null,
                titles.ContainsKey("show:" + tmdb), false, Prop(r, "Job") as string, user, null));
        }

        var hp = ha?["person"];
        var birthday = Str(hp?["birthday"]) ?? (Prop(tm, "Birthday") as DateTime?)?.ToString("yyyy-MM-dd");
        var deathday = Str(hp?["deathday"]) ?? (Prop(tm, "Deathday") as DateTime?)?.ToString("yyyy-MM-dd");
        return Ok(new
        {
            id = tmdbId,
            name = Str(hp?["name"]) ?? Prop(tm, "Name") as string,
            department = Str(hp?["department"]) ?? Prop(tm, "KnownForDepartment") as string,
            biography = Str(hp?["biography"]) ?? Prop(tm, "Biography") as string,
            profile = WebImage(Str(hp?["profile"])) ?? TmdbImage(Prop(tm, "ProfilePath") as string, "h632"),
            birthday,
            deathday,
            birthplace = Str(hp?["place_of_birth"]) ?? Prop(tm, "PlaceOfBirth") as string,
            imdbId = Prop(tm, "ImdbId") as string,
            jellyfinId = FindJellyfinPerson(tmdbId),
            movies = movies.OrderByDescending(r => r.Year ?? 9999).ToList(),
            shows = shows.OrderByDescending(r => r.Year ?? 9999).ToList(),
            showsNote = tv is null ? "Shows could not be loaded: Jellyfin's TMDB connection didn't answer." : null
        });
    }

    /// <summary>People by name, for the search page.</summary>
    [HttpGet("People")]
    public async Task<ActionResult> People([FromQuery] string query)
    {
        if (string.IsNullOrWhiteSpace(query) || query.Length > 100 || !CheckReady().Ok)
        {
            return Ok(new { people = Array.Empty<object>() });
        }

        var d = await GetJson("/api/v1/people/search?q=" + Uri.EscapeDataString(query.Trim())).ConfigureAwait(false);
        var people = ((d?["people"] as JsonArray) ?? new JsonArray())
            .Where(p => p is not null && !string.IsNullOrEmpty(Str(p["id"])))
            .Take(12)
            .Select(p => new
            {
                id = Str(p!["id"]),
                name = Str(p["name"]),
                department = Str(p["department"]),
                profile = WebImage(Str(p["profile"]))?.Replace("/w185/", "/w342/", StringComparison.Ordinal),
                knownFor = (p["known_for"] as JsonArray)?.Select(k => Str(k?["name"])).Where(n => !string.IsNullOrEmpty(n)).Take(2).ToList()
            })
            .Where(p => p.profile is not null || p.knownFor is { Count: > 0 })
            .ToList();
        return Ok(new { people });
    }

    /// <summary>Genres to browse, from HolyArrs's Explore page.</summary>
    [HttpGet("Genres")]
    public async Task<ActionResult> Genres()
    {
        if (!CheckReady().Ok)
        {
            return Ok(new { genres = Array.Empty<object>() });
        }

        var d = await GetJson("/api/v1/explore/genre-row").ConfigureAwait(false);
        var genres = ((d?["genres"] as JsonArray) ?? new JsonArray())
            .Where(g => g is not null && !string.IsNullOrEmpty(Str(g["name"])))
            .GroupBy(g => Str(g!["name"]))
            .Select(g => new { name = g.Key, backdrop = WebImage(Str(g.First()!["backdrop"])) })
            .ToList();
        return Ok(new { genres });
    }

    // The country for streaming services: the plugin setting, or Jellyfin's metadata country.
    private string Region()
    {
        var r = Plugin.Instance!.Configuration.StreamingRegion?.Trim().ToUpperInvariant();
        if (string.IsNullOrEmpty(r))
        {
            r = HttpContext.RequestServices.GetService<IServerConfigurationManager>()?.Configuration.MetadataCountryCode?.ToUpperInvariant();
        }

        return r is { Length: 2 } && r.All(char.IsAsciiLetterUpper) ? r : "US";
    }

    private SearchResult MakeResult(string kind, string tmdb, string? name, int? year, string? poster, string? overview, bool inHolyArrs, bool neverAdd, string? sub,
        Jellyfin.Database.Implementations.Entities.User? user, double? pop)
    {
        var jf = FindJellyfinItem(kind, tmdb, user);
        return new SearchResult
        {
            Kind = kind,
            TmdbId = tmdb,
            Name = name,
            Year = year,
            Poster = poster,
            Overview = Truncate(overview, 600),
            Status = jf is not null ? "available" : neverAdd ? "blocked" : inHolyArrs ? "requested" : "none",
            JellyfinId = jf,
            Sub = Truncate(sub, 80),
            Pop = pop
        };
    }

    private string? FindJellyfinPerson(string tmdb)
    {
        try
        {
            var q = new MediaBrowser.Controller.Entities.InternalItemsQuery
            {
                IncludeItemTypes = new[] { Jellyfin.Data.Enums.BaseItemKind.Person },
                HasAnyProviderId = new Dictionary<string, string> { { "Tmdb", tmdb } },
                Limit = 1
            };
            return _libraryManager.GetItemList(q).FirstOrDefault()?.Id.ToString("N");
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "Person lookup failed");
            return null;
        }
    }

    private static bool IsSelf(string? character) =>
        character is not null && System.Text.RegularExpressions.Regex.IsMatch(character, @"^\s*(self|himself|herself|themselves|themself|host|co-host|guest|narrator \(voice\)|various)\b", System.Text.RegularExpressions.RegexOptions.IgnoreCase);

    private static string? Character(string? c) => string.IsNullOrWhiteSpace(c) ? null : "as " + c.Trim();

    private static string? TmdbImage(string? path, string size = "w342") =>
        string.IsNullOrEmpty(path) ? null : "https://image.tmdb.org/t/p/" + size + (path.StartsWith('/') ? path : "/" + path);

    private async Task<string?> ImdbId(string kind, string tmdb)
    {
        var id = int.Parse(tmdb, System.Globalization.CultureInfo.InvariantCulture);
        var o = kind == "movie"
            ? await TmdbCall("GetMovieAsync", id, "en-US", "en", Region()).ConfigureAwait(false)
            : await TmdbCall("GetSeriesAsync", id, "en-US", "en", Region()).ConfigureAwait(false);
        var imdb = (Prop(o, "ImdbId") ?? Prop(Prop(o, "ExternalIds"), "ImdbId")) as string;
        return imdb is not null && imdb.StartsWith("tt", StringComparison.Ordinal) ? imdb : null;
    }

    // Jellyfin's own TMDB client (it has Jellyfin's TMDB key). Reached by reflection so the plugin builds without it.
    private object? TmdbClient()
    {
        lock (TmdbLock)
        {
            if (_tmdb is not null || _tmdbMissing)
            {
                return _tmdb;
            }

            _tmdbType ??= AppDomain.CurrentDomain.GetAssemblies()
                .Select(a => a.GetType("MediaBrowser.Providers.Plugins.Tmdb.TmdbClientManager", false))
                .FirstOrDefault(t => t is not null);
            if (_tmdbType is null)
            {
                _tmdbMissing = true;
                _logger.LogWarning("Jellyfin's TMDB client was not found; people pages show movies only");
                return null;
            }

            try
            {
                _tmdb = HttpContext.RequestServices.GetService(_tmdbType) ?? ActivatorUtilities.CreateInstance(HttpContext.RequestServices, _tmdbType);
            }
            catch (Exception ex)
            {
                _tmdbMissing = true;
                _logger.LogWarning(ex, "Could not use Jellyfin's TMDB client; people pages show movies only");
            }

            return _tmdb;
        }
    }

    private async Task<object?> TmdbCall(string method, params object[] args)
    {
        try
        {
            var client = TmdbClient();
            var m = _tmdbType?.GetMethods(BindingFlags.Public | BindingFlags.Instance)
                .FirstOrDefault(x => x.Name == method && x.GetParameters().Length == args.Length + 1 && x.GetParameters()[0].ParameterType == args[0].GetType());
            if (client is null || m is null)
            {
                return null;
            }

            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            var task = (Task)m.Invoke(client, args.Append((object)cts.Token).ToArray())!;
            await task.ConfigureAwait(false);
            return task.GetType().GetProperty("Result")?.GetValue(task);
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "TMDB {Method} failed", method);
            return null;
        }
    }

    // A person's shows. Jellyfin's person lookup leaves them out, so ask its TMDB library client directly (cached for 12 hours).
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<int, (DateTime At, object Credits)> TvCreditsCache = new();

    private async Task<object?> TvCredits(int personId)
    {
        if (TvCreditsCache.TryGetValue(personId, out var hit) && DateTime.UtcNow - hit.At < TimeSpan.FromHours(12))
        {
            return hit.Credits;
        }

        try
        {
            var client = TmdbClient();
            var lib = client?.GetType().GetField("_tmDbClient", BindingFlags.NonPublic | BindingFlags.Instance)?.GetValue(client);
            var m = lib?.GetType().GetMethods().FirstOrDefault(x => x.Name == "GetPersonTvCreditsAsync" && x.GetParameters().Length == 3 && x.GetParameters()[1].ParameterType == typeof(string));
            if (m is null)
            {
                return null;
            }

            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
            var task = (Task)m.Invoke(lib, new object[] { personId, "en-US", cts.Token })!;
            await task.ConfigureAwait(false);
            var credits = task.GetType().GetProperty("Result")?.GetValue(task);
            if (credits is not null)
            {
                if (TvCreditsCache.Count > 500)
                {
                    TvCreditsCache.Clear();
                }

                TvCreditsCache[personId] = (DateTime.UtcNow, credits);
            }

            return credits;
        }
        catch (Exception ex)
        {
            _logger.LogDebug(ex, "TMDB TV credits failed");
            return null;
        }
    }

    private static object? Prop(object? o, string name) => o?.GetType().GetProperty(name)?.GetValue(o);

    private static IEnumerable<object> Items(object? o) =>
        o is System.Collections.IEnumerable e ? e.Cast<object>().Where(x => x is not null) : System.Linq.Enumerable.Empty<object>();
}
