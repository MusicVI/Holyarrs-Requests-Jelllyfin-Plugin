using System.Globalization;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json.Nodes;
using MediaBrowser.Model.Tasks;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.HolyArrsRequests.Api;

/// <summary>Notifications outside Jellyfin: Discord, ntfy or any webhook.</summary>
public partial class HolyArrsRequestsController
{
    private static readonly SemaphoreSlim NotifyLock = new(1, 1);

    private static string NotifyStatePath => Path.Combine(Plugin.Instance!.DataFolderPath, "notify-state.json");

    /// <summary>Admins: send a test message to every notification channel that is set up.</summary>
    [HttpPost("Notify/Test")]
    public async Task<ActionResult> NotifyTest()
    {
        if (!User.IsInRole("Administrator"))
        {
            return StatusCode(403, new { error = "Only Jellyfin admins can do this." });
        }

        var results = await SendNotice(new Notice("test", "Test from HolyArrs Requests", "Notifications work. You'll hear about requests here.", null, CurrentUser()?.Username, null, null), _logger).ConfigureAwait(false);
        if (results.Count == 0)
        {
            return BadRequest(new { error = "No notification channel is set up. Fill in a Discord, ntfy or webhook address and save first." });
        }

        return Ok(new { results = results.Select(r => new { channel = r.Channel, ok = r.Ok, error = r.Error }) });
    }

    /// <summary>
    /// Looks at requests, approvals, problem reports and watchlists, and sends what changed since last time.
    /// The first run only remembers how things are, so turning notifications on doesn't send old news.
    /// </summary>
    internal static async Task RunNotifier(ILogger logger, CancellationToken cancellationToken)
    {
        var cfg = Plugin.Instance?.Configuration;
        if (cfg is null || !CheckReady().Ok || !await NotifyLock.WaitAsync(0, cancellationToken).ConfigureAwait(false))
        {
            return;
        }

        try
        {
            await RefreshWatchDates(logger, cancellationToken).ConfigureAwait(false);

            var asksTask = FetchJson("/api/v1/asks?limit=500", logger);
            var reportsTask = FetchJson("/api/v1/reports?limit=200", logger);
            var log = await ReadLog().ConfigureAwait(false);
            var held = await ReadStore<List<HeldAsk>>(HeldPath).ConfigureAwait(false);
            var localReports = await ReadStore<List<ReportEntry>>(ReportsPath).ConfigureAwait(false);
            var watch = await ReadStore<List<WatchEntry>>(WatchPath).ConfigureAwait(false);
            var reasons = await Reasons().ConfigureAwait(false);
            var asks = await asksTask.ConfigureAwait(false);
            var reports = await reportsTask.ConfigureAwait(false);
            if (asks is null)
            {
                return;
            }

            var askers = log.GroupBy(e => e.Kind + ":" + e.TmdbId)
                .ToDictionary(g => g.Key, g => g.Select(e => e.User).Distinct(StringComparer.OrdinalIgnoreCase).ToList(), StringComparer.Ordinal);

            // Every thing worth a message, with its current state.
            var now = new Dictionary<string, (string State, Func<string?, Notice?> Message)>(StringComparer.Ordinal);
            foreach (var a in (asks["asks"] as JsonArray) ?? new JsonArray())
            {
                if (a is null || Int(a["id"]) is not int id)
                {
                    continue;
                }

                var kind = Str(a["kind"]) ?? "movie";
                var tmdb = Str(a["tmdb_id"]) ?? string.Empty;
                var key = kind + ":" + tmdb;
                var name = NameYear(Str(a["name"]), Int(a["year"]));
                var poster = Str(a["poster"]);
                var who = askers.TryGetValue(key, out var w) ? w : new List<string>();
                var whoText = who.Count > 0 ? string.Join(", ", who) : Str(a["asked_by"]?["name"]);
                var seasons = Str(a["season_words"]);
                var reason = reasons.TryGetValue(key, out var r) ? r.Reason : null;
                now["ask:" + id] = (Str(a["state"]) ?? string.Empty, before => (Str(a["state"]), before) switch
                {
                    ("asked", null) => new Notice("waiting", "Waiting for approval: " + name, (whoText ?? "Someone") + " asked for " + (kind == "show" ? (seasons ?? "a show") + " of " : string.Empty) + name + ". Approve it in the Requests tab.", poster, null, kind, tmdb, true),
                    ("approved", "asked") when who.Count > 0 => new Notice("approved", "Approved: " + name, name + " will download soon.", poster, string.Join(", ", who), kind, tmdb),
                    ("turned_down", not "turned_down") when who.Count > 0 => new Notice("turned_down", "Turned down: " + name, string.IsNullOrWhiteSpace(reason) ? "An admin turned down this request." : "Reason: " + reason, poster, string.Join(", ", who), kind, tmdb),
                    ("available", not "available" and not null) when who.Count > 0 => new Notice("available", "Ready to watch: " + name, (kind == "show" && !string.IsNullOrWhiteSpace(seasons) ? char.ToUpperInvariant(seasons[0]) + seasons[1..] + " of " + name : name) + " is in Jellyfin.", poster, string.Join(", ", who), kind, tmdb),
                    _ => null
                });
            }

            foreach (var h in held)
            {
                var b = h.Body;
                var name = b.Name ?? "a title";
                now["held:" + h.Id] = (h.State, before => (h.State, before) switch
                {
                    ("waiting", null) => new Notice("waiting", "Waiting for approval: " + name, h.User + " asked for " + (b.Kind == "show" ? (b.FutureOnly ? "new episodes" : SeasonWords(b.Seasons)) + " of " : string.Empty) + name + ". Approve it in Jellyfin's Requests tab.", b.Poster, null, b.Kind, b.TmdbId, true),
                    ("turned_down", "waiting") => new Notice("turned_down", "Turned down: " + name, string.IsNullOrWhiteSpace(h.Reason) ? "An admin turned down this request." : "Reason: " + h.Reason, b.Poster, h.User, b.Kind, b.TmdbId),
                    _ => null
                });
            }

            var remote = ((reports?["reports"] as JsonArray) ?? new JsonArray()).Where(x => Int(x?["id"]) is not null).ToDictionary(x => Int(x!["id"])!.Value);
            foreach (var rep in localReports.Where(x => x.Id > 0).GroupBy(x => x.Id).Select(g => g.Last()))
            {
                remote.TryGetValue(rep.Id, out var rr);
                var state = Str(rr?["state"]) ?? "open";
                var name = Str(rr?["title_name"]) ?? rep.Name ?? "a title";
                var reply = Str(rr?["reply"]);
                now["report:" + rep.Id] = (state, before => (state, before) switch
                {
                    (not "fixed", null) => new Notice("problem", "Problem reported: " + name, rep.User + " reported " + (rep.What ?? "a problem") + (string.IsNullOrWhiteSpace(rep.Kind) ? "" : " (" + rep.Kind.Replace('_', ' ') + ")") + ".", null, null, null, null, true),
                    ("fixed", not "fixed" and not null) => new Notice("fixed", "Fixed: " + name, string.IsNullOrWhiteSpace(reply) ? "The problem you reported is fixed." : reply, null, rep.User, null, null),
                    _ => null
                });
            }

            var asked = ((asks["asks"] as JsonArray) ?? new JsonArray()).Select(x => Str(x?["kind"]) + ":" + Str(x?["tmdb_id"])).ToHashSet(StringComparer.Ordinal);
            foreach (var wl in watch)
            {
                var already = asked.Contains(wl.Kind + ":" + wl.TmdbId);
                var state = IsOut(wl) ? "out" : "soon";
                var name = NameYear(wl.Name, wl.Year);
                now["watch:" + wl.UserId + ":" + wl.Kind + ":" + wl.TmdbId] = (state, before => state == "out" && before == "soon"
                    ? new Notice("watch_out", "Out now: " + name, name + " from your watchlist is out." + (already ? " It's already requested." : " Request it in Jellyfin."), wl.Poster, wl.User, wl.Kind, wl.TmdbId)
                    : null);
            }

            var seenBefore = System.IO.File.Exists(NotifyStatePath);
            var seen = await ReadStore<Dictionary<string, string>>(NotifyStatePath).ConfigureAwait(false);
            var toSend = new List<Notice>();
            foreach (var (key, v) in now)
            {
                seen.TryGetValue(key, out var before);
                if (seenBefore && before != v.State)
                {
                    var n = v.Message(before);
                    if (n is not null && (n.ForAdmins ? cfg.NotifyAdmins : cfg.NotifyMembers))
                    {
                        toSend.Add(n);
                    }
                }
            }

            // Remember the new states (and forget what's gone) before sending, so a failing channel can't repeat messages forever.
            await UpdateStore<Dictionary<string, string>>(NotifyStatePath, all =>
            {
                all.Clear();
                foreach (var (key, v) in now)
                {
                    all[key] = v.State;
                }
            }).ConfigureAwait(false);

            foreach (var n in toSend.Take(25))
            {
                cancellationToken.ThrowIfCancellationRequested();
                await SendNotice(n, logger).ConfigureAwait(false);
            }
        }
        catch (OperationCanceledException)
        {
        }
        catch (Exception ex)
        {
            logger.LogWarning(ex, "HolyArrs Requests notifications failed");
        }
        finally
        {
            NotifyLock.Release();
        }
    }

    // Release dates move; look again twice a day for titles that aren't out yet.
    private static async Task RefreshWatchDates(ILogger logger, CancellationToken cancellationToken)
    {
        var list = await ReadStore<List<WatchEntry>>(WatchPath).ConfigureAwait(false);
        var due = list.Where(w => !IsOut(w) && DateTime.UtcNow - w.CheckedAt > TimeSpan.FromHours(12))
            .GroupBy(w => w.Kind + ":" + w.TmdbId).Take(20).ToList();
        if (due.Count == 0)
        {
            return;
        }

        var dates = new Dictionary<string, string?>(StringComparer.Ordinal);
        foreach (var g in due)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var first = g.First();
            var m = await FetchJson($"/api/v1/metadata/{first.Kind}/{first.TmdbId}", logger).ConfigureAwait(false);
            if (m is not null)
            {
                dates[g.Key] = OutDateOf(first.Kind, m);
            }
        }

        await UpdateStore<List<WatchEntry>>(WatchPath, all =>
        {
            foreach (var w in all)
            {
                if (dates.TryGetValue(w.Kind + ":" + w.TmdbId, out var d))
                {
                    w.OutDate = d;
                    w.CheckedAt = DateTime.UtcNow;
                }
            }
        }).ConfigureAwait(false);
    }

    private static async Task<JsonNode?> FetchJson(string path, ILogger logger)
    {
        var cfg = Plugin.Instance!.Configuration;
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Get, cfg.HolyArrsUrl.TrimEnd('/') + path);
            req.Headers.Add("X-Api-Key", cfg.ApiKey);
            using var resp = await Http.SendAsync(req).ConfigureAwait(false);
            return resp.IsSuccessStatusCode ? JsonNode.Parse(await resp.Content.ReadAsStringAsync().ConfigureAwait(false)) : null;
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or System.Text.Json.JsonException)
        {
            logger.LogDebug(ex, "HolyArrs {Path} failed", path.Split('?')[0]);
            return null;
        }
    }

    private static string NameYear(string? name, int? year)
    {
        var n = string.IsNullOrWhiteSpace(name) ? "Unknown" : name.Trim();
        return year is null || n.EndsWith(")", StringComparison.Ordinal) ? n : n + " (" + year.Value.ToString(CultureInfo.InvariantCulture) + ")";
    }

    // Sends one notice to every channel that is set up; returns how each went.
    private static async Task<List<(string Channel, bool Ok, string? Error)>> SendNotice(Notice n, ILogger logger)
    {
        var cfg = Plugin.Instance!.Configuration;
        var results = new List<(string, bool, string?)>();
        var forWhom = n.User is null ? string.Empty : n.User + ": ";
        var poster = n.Poster is not null && n.Poster.StartsWith("http", StringComparison.Ordinal) ? n.Poster : null;
        var link = n.Kind is not null && n.TmdbId is not null ? "https://www.themoviedb.org/" + (n.Kind == "show" ? "tv" : "movie") + "/" + n.TmdbId : null;

        if (IsHttpUrl(cfg.NotifyDiscordUrl))
        {
            var embed = new JsonObject
            {
                ["title"] = n.Title,
                ["description"] = (n.User is null ? string.Empty : "**" + n.User + "**\n") + n.Text,
                ["color"] = n.Type switch { "available" => 0x2e7d32, "approved" or "watch_out" => 0x1565c0, "turned_down" => 0xc62828, "waiting" or "problem" => 0xef6c00, _ => 0x00a4dc }
            };
            if (poster is not null)
            {
                embed["thumbnail"] = new JsonObject { ["url"] = poster };
            }

            if (link is not null)
            {
                embed["url"] = link;
            }

            var body = new JsonObject { ["username"] = "HolyArrs Requests", ["embeds"] = new JsonArray(embed) };
            results.Add(await Post("Discord", cfg.NotifyDiscordUrl, body.ToJsonString(), null, logger).ConfigureAwait(false));
        }

        if (IsHttpUrl(cfg.NotifyNtfyUrl.Replace("{user}", "x", StringComparison.Ordinal)))
        {
            // Publish as JSON to the server root, so titles with accents arrive intact.
            var url = cfg.NotifyNtfyUrl.Trim().TrimEnd('/');
            var who = n.ForAdmins || n.User is null ? "admin" : n.User.Split(',')[0].Trim();
            url = url.Replace("{user}", TopicPart(who), StringComparison.Ordinal);
            var cut = url.LastIndexOf('/');
            var body = new JsonObject
            {
                ["topic"] = url[(cut + 1)..],
                ["title"] = n.Title,
                ["message"] = (cfg.NotifyNtfyUrl.Contains("{user}", StringComparison.Ordinal) ? string.Empty : forWhom) + n.Text,
                ["tags"] = new JsonArray(n.Type switch { "available" => "tv", "approved" => "white_check_mark", "turned_down" => "x", "waiting" => "hourglass", "problem" => "warning", "fixed" => "wrench", "watch_out" => "popcorn", _ => "bell" })
            };
            if (poster is not null)
            {
                body["icon"] = poster;
            }

            if (link is not null)
            {
                body["click"] = link;
            }

            results.Add(await Post("ntfy", url[..cut], body.ToJsonString(), string.IsNullOrWhiteSpace(cfg.NotifyNtfyToken) ? null : cfg.NotifyNtfyToken.Trim(), logger).ConfigureAwait(false));
        }

        if (IsHttpUrl(cfg.NotifyWebhookUrl))
        {
            var body = new JsonObject
            {
                ["event"] = n.Type,
                ["title"] = n.Title,
                ["message"] = n.Text,
                ["user"] = n.User,
                ["forAdmins"] = n.ForAdmins,
                ["kind"] = n.Kind,
                ["tmdbId"] = n.TmdbId,
                ["poster"] = poster,
                ["at"] = DateTime.UtcNow.ToString("o", CultureInfo.InvariantCulture)
            };
            results.Add(await Post("Webhook", cfg.NotifyWebhookUrl, body.ToJsonString(), null, logger).ConfigureAwait(false));
        }

        return results;
    }

    private static string TopicPart(string s)
    {
        var t = new string(s.ToLowerInvariant().Select(c => char.IsAsciiLetterOrDigit(c) || c == '-' || c == '_' ? c : '-').ToArray());
        return string.IsNullOrEmpty(t) ? "user" : t;
    }

    private static bool IsHttpUrl(string? s) =>
        !string.IsNullOrWhiteSpace(s) && Uri.TryCreate(s.Trim(), UriKind.Absolute, out var u) && (u.Scheme == Uri.UriSchemeHttp || u.Scheme == Uri.UriSchemeHttps);

    private static async Task<(string Channel, bool Ok, string? Error)> Post(string channel, string url, string json, string? token, ILogger logger)
    {
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Post, url.Trim()) { Content = new StringContent(json, Encoding.UTF8, "application/json") };
            if (token is not null)
            {
                req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            }

            using var resp = await Http.SendAsync(req).ConfigureAwait(false);
            if (resp.IsSuccessStatusCode)
            {
                return (channel, true, null);
            }

            var text = await resp.Content.ReadAsStringAsync().ConfigureAwait(false);
            logger.LogWarning("{Channel} notification refused: {Status} {Body}", channel, (int)resp.StatusCode, Truncate(text, 200));
            return (channel, false, "Answered " + (int)resp.StatusCode);
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or UriFormatException or InvalidOperationException)
        {
            logger.LogWarning(ex, "{Channel} notification failed", channel);
            return (channel, false, ex.Message);
        }
    }

    internal sealed record Notice(string Type, string Title, string Text, string? Poster, string? User, string? Kind, string? TmdbId, bool ForAdmins = false);
}

/// <summary>Checks every 2 minutes what changed and sends notifications.</summary>
public class NotifyTask : IScheduledTask
{
    private readonly ILogger<NotifyTask> _logger;

    public NotifyTask(ILogger<NotifyTask> logger)
    {
        _logger = logger;
    }

    public string Name => "HolyArrs Requests notifications";

    public string Key => "HolyArrsRequestsNotify";

    public string Description => "Sends request updates to Discord, ntfy or a webhook, and checks watchlist release dates.";

    public string Category => "HolyArrs Requests";

    public Task ExecuteAsync(IProgress<double> progress, CancellationToken cancellationToken) =>
        HolyArrsRequestsController.RunNotifier(_logger, cancellationToken);

    public IEnumerable<TaskTriggerInfo> GetDefaultTriggers()
    {
        yield return new TaskTriggerInfo { Type = TaskTriggerInfoType.IntervalTrigger, IntervalTicks = TimeSpan.FromMinutes(2).Ticks };
    }
}
