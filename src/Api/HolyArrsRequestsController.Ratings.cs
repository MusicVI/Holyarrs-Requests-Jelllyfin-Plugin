using System.Globalization;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.Extensions.Logging;

namespace Jellyfin.Plugin.HolyArrsRequests.Api;

/// <summary>
/// Scores from IMDb, Rotten Tomatoes, Metacritic, Letterboxd and Trakt, through MDBList.
/// Every answer is saved in ratings.json and reused for a week, so MDBList is asked at most once a week per title,
/// and a page of cards costs one batched lookup.
/// </summary>
public partial class HolyArrsRequestsController
{
    private static readonly SemaphoreSlim RatingsLock = new(1, 1);
    private static readonly SemaphoreSlim RatingsFetchLock = new(1, 1);
    private static Dictionary<string, RatingEntry>? _ratings;
    private static int _mdbRemaining = int.MaxValue;
    private static DateTime _mdbResetAt = DateTime.MinValue;

    private static string RatingsPath => Path.Combine(Plugin.Instance!.DataFolderPath, "ratings.json");

    private static bool ScoresEnabled => !string.IsNullOrWhiteSpace(Plugin.Instance?.Configuration.MdbListApiKey);

    /// <summary>
    /// Scores for up to 60 titles, as "movie:438631,show:1399". Saved scores come straight from disk;
    /// the rest are looked up in one batch per kind.
    /// </summary>
    [HttpGet("Scores")]
    public async Task<ActionResult> Scores([FromQuery] string items)
    {
        if (!ScoresEnabled || string.IsNullOrWhiteSpace(items))
        {
            return Ok(new { scores = new Dictionary<string, object?>() });
        }

        var keys = items.Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries)
            .Where(k => k.Split(':') is [("movie" or "show"), var id] && int.TryParse(id, NumberStyles.None, CultureInfo.InvariantCulture, out var n) && n > 0)
            .Distinct(StringComparer.Ordinal)
            .Take(60)
            .ToList();

        var found = await GetRatings(keys).ConfigureAwait(false);
        var scores = new Dictionary<string, object?>(StringComparer.Ordinal);
        foreach (var k in keys)
        {
            scores[k] = found.TryGetValue(k, out var r) && r.HasAny ? r : null;
        }

        return Ok(new { scores });
    }

    private async Task<Dictionary<string, RatingEntry>> GetRatings(List<string> keys)
    {
        var store = await LoadRatings().ConfigureAwait(false);
        var now = DateTime.UtcNow;
        var result = new Dictionary<string, RatingEntry>(StringComparer.Ordinal);
        var missing = new List<string>();
        lock (store)
        {
            foreach (var k in keys)
            {
                if (store.TryGetValue(k, out var r))
                {
                    result[k] = r;
                    // Found: fresh for 7 days. Not known to MDBList yet: ask again after 2 days.
                    if (now - r.At < TimeSpan.FromDays(r.HasAny ? 7 : 2))
                    {
                        continue;
                    }
                }

                missing.Add(k);
            }
        }

        if (missing.Count == 0)
        {
            return result;
        }

        // One lookup at a time, so two pages opening together don't ask for the same titles twice.
        await RatingsFetchLock.WaitAsync().ConfigureAwait(false);
        try
        {
            // Another request may have saved them while this one waited.
            lock (store)
            {
                missing.RemoveAll(k => store.TryGetValue(k, out var r) && now - r.At < TimeSpan.FromDays(r.HasAny ? 7 : 2) && (result[k] = r) is not null);
            }

            var fetched = new Dictionary<string, RatingEntry>(StringComparer.Ordinal);
            foreach (var group in missing.GroupBy(k => k.Split(':')[0]))
            {
                var got = await FetchMdbList(group.Key, group.Select(k => k.Split(':')[1]).ToList()).ConfigureAwait(false);
                if (got is null)
                {
                    continue; // MDBList unreachable or out of lookups: keep what was saved.
                }

                foreach (var k in group)
                {
                    fetched[k] = got.TryGetValue(k.Split(':')[1], out var r) ? r : new RatingEntry { At = now };
                }
            }

            if (fetched.Count > 0)
            {
                lock (store)
                {
                    foreach (var (k, r) in fetched)
                    {
                        store[k] = r;
                        result[k] = r;
                    }

                    // Keep the file small: drop entries nobody looked at for 60 days.
                    if (store.Count > 5000)
                    {
                        foreach (var old in store.Where(p => now - p.Value.At > TimeSpan.FromDays(60)).Select(p => p.Key).ToList())
                        {
                            store.Remove(old);
                        }
                    }
                }

                await SaveRatings(store).ConfigureAwait(false);
            }
        }
        finally
        {
            RatingsFetchLock.Release();
        }

        return result;
    }

    // One batched MDBList lookup for up to 200 TMDB ids of one kind. Null when it can't be asked.
    private async Task<Dictionary<string, RatingEntry>?> FetchMdbList(string kind, List<string> ids)
    {
        var key = Plugin.Instance!.Configuration.MdbListApiKey.Trim();
        if (string.IsNullOrEmpty(key) || ids.Count == 0)
        {
            return null;
        }

        // Leave some of the daily allowance alone; wait for it to reset.
        if (_mdbRemaining < 25 && DateTime.UtcNow < _mdbResetAt)
        {
            return null;
        }

        var outp = new Dictionary<string, RatingEntry>(StringComparer.Ordinal);
        foreach (var chunk in ids.Chunk(200))
        {
            try
            {
                using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15));
                using var req = new HttpRequestMessage(HttpMethod.Post, "https://api.mdblist.com/tmdb/" + kind + "?apikey=" + Uri.EscapeDataString(key));
                req.Content = new StringContent(
                    JsonSerializer.Serialize(new { ids = chunk.Select(i => int.Parse(i, CultureInfo.InvariantCulture)).ToArray(), append_to_response = new[] { "ratings" } }),
                    System.Text.Encoding.UTF8,
                    "application/json");
                using var resp = await Http.SendAsync(req, cts.Token).ConfigureAwait(false);
                if (resp.Headers.TryGetValues("x-ratelimit-remaining", out var rem) && int.TryParse(rem.FirstOrDefault(), out var left))
                {
                    _mdbRemaining = left;
                }

                if (resp.Headers.TryGetValues("x-ratelimit-reset", out var rs) && long.TryParse(rs.FirstOrDefault(), out var unix))
                {
                    _mdbResetAt = DateTimeOffset.FromUnixTimeSeconds(unix).UtcDateTime;
                }

                if (!resp.IsSuccessStatusCode)
                {
                    _logger.LogWarning("MDBList answered {Status} for {Count} {Kind} scores", (int)resp.StatusCode, chunk.Length, kind);
                    if ((int)resp.StatusCode == 429)
                    {
                        _mdbRemaining = 0;
                        if (_mdbResetAt < DateTime.UtcNow)
                        {
                            _mdbResetAt = DateTime.UtcNow.AddHours(1);
                        }
                    }

                    return outp.Count > 0 ? outp : null;
                }

                var arr = JsonNode.Parse(await resp.Content.ReadAsStringAsync(cts.Token).ConfigureAwait(false));
                var list = arr as JsonArray ?? (arr is JsonObject one ? new JsonArray(one.DeepClone()) : new JsonArray());
                foreach (var m in list)
                {
                    var tmdb = Int(m?["ids"]?["tmdb"])?.ToString(CultureInfo.InvariantCulture);
                    if (m is null || tmdb is null)
                    {
                        continue;
                    }

                    outp[tmdb] = ParseRatings(m, kind);
                }
            }
            catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or FormatException)
            {
                _logger.LogDebug(ex, "MDBList lookup failed");
                return outp.Count > 0 ? outp : null;
            }
        }

        return outp;
    }

    private static RatingEntry ParseRatings(JsonNode m, string kind)
    {
        var r = new RatingEntry { At = DateTime.UtcNow, ImdbId = Str(m["ids"]?["imdb"]), TraktId = Int(m["ids"]?["trakt"]) };
        foreach (var s in (m["ratings"] as JsonArray) ?? new JsonArray())
        {
            if (s is null)
            {
                continue;
            }

            var val = Double(s["value"]);
            var score = Double(s["score"]);
            var votes = Int(s["votes"]) ?? 0;
            var url = s["url"] is JsonValue uv && uv.TryGetValue<string>(out var us) ? us : null;
            switch (Str(s["source"]))
            {
                case "imdb" when val > 0:
                    r.Imdb = Math.Round(val.Value, 1);
                    r.ImdbVotes = votes;
                    break;
                case "tomatoes" when score > 0:
                    r.Rt = (int)Math.Round(score.Value);
                    r.RtUrl = url;
                    break;
                case "popcorn" when score > 0:
                    r.Popcorn = (int)Math.Round(score.Value);
                    break;
                case "metacritic" when score > 0:
                    r.Metacritic = (int)Math.Round(score.Value);
                    r.MetacriticUrl = url is null ? null : (kind == "show" ? "/tv" : "/movie") + url;
                    break;
                case "letterboxd" when score > 0:
                    // MDBList's "value" for Letterboxd isn't always out of 5; its 0–100 score is.
                    r.Letterboxd = Math.Round(score.Value / 20, 1);
                    r.LetterboxdUrl = url;
                    break;
                case "trakt" when score > 0:
                    r.Trakt = (int)Math.Round(score.Value);
                    break;
            }
        }

        return r;
    }

    private async Task<Dictionary<string, RatingEntry>> LoadRatings()
    {
        if (_ratings is not null)
        {
            return _ratings;
        }

        await RatingsLock.WaitAsync().ConfigureAwait(false);
        try
        {
            if (_ratings is null)
            {
                Dictionary<string, RatingEntry>? loaded = null;
                if (System.IO.File.Exists(RatingsPath))
                {
                    try
                    {
                        loaded = JsonSerializer.Deserialize<Dictionary<string, RatingEntry>>(await System.IO.File.ReadAllTextAsync(RatingsPath).ConfigureAwait(false));
                    }
                    catch (Exception ex) when (ex is JsonException or IOException)
                    {
                        _logger.LogWarning(ex, "Could not read saved scores; starting fresh");
                    }
                }

                _ratings = new Dictionary<string, RatingEntry>(loaded ?? new Dictionary<string, RatingEntry>(), StringComparer.Ordinal);
            }

            return _ratings;
        }
        finally
        {
            RatingsLock.Release();
        }
    }

    private async Task SaveRatings(Dictionary<string, RatingEntry> store)
    {
        string json;
        lock (store)
        {
            json = JsonSerializer.Serialize(store);
        }

        await RatingsLock.WaitAsync().ConfigureAwait(false);
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(RatingsPath)!);
            var tmp = RatingsPath + ".tmp";
            await System.IO.File.WriteAllTextAsync(tmp, json).ConfigureAwait(false);
            System.IO.File.Move(tmp, RatingsPath, true);
        }
        catch (IOException ex)
        {
            _logger.LogWarning(ex, "Could not save scores");
        }
        finally
        {
            RatingsLock.Release();
        }
    }

    /// <summary>Saved scores for one title.</summary>
    public class RatingEntry
    {
        [JsonPropertyName("at")]
        public DateTime At { get; set; }

        [JsonPropertyName("imdbId")]
        public string? ImdbId { get; set; }

        [JsonPropertyName("traktId")]
        public int? TraktId { get; set; }

        [JsonPropertyName("imdb")]
        public double? Imdb { get; set; }

        [JsonPropertyName("imdbVotes")]
        public int ImdbVotes { get; set; }

        [JsonPropertyName("rt")]
        public int? Rt { get; set; }

        [JsonPropertyName("rtUrl")]
        public string? RtUrl { get; set; }

        [JsonPropertyName("popcorn")]
        public int? Popcorn { get; set; }

        [JsonPropertyName("metacritic")]
        public int? Metacritic { get; set; }

        [JsonPropertyName("metacriticUrl")]
        public string? MetacriticUrl { get; set; }

        [JsonPropertyName("letterboxd")]
        public double? Letterboxd { get; set; }

        [JsonPropertyName("letterboxdUrl")]
        public string? LetterboxdUrl { get; set; }

        [JsonPropertyName("trakt")]
        public int? Trakt { get; set; }

        [JsonIgnore]
        public bool HasAny => Imdb is not null || Rt is not null || Popcorn is not null || Metacritic is not null || Letterboxd is not null || Trakt is not null;
    }
}
