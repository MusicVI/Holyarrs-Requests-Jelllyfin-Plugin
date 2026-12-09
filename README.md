# HolyArrs Requests for Jellyfin

Request movies and shows from inside Jellyfin, sent straight to [HolyArrs](https://github.com/HolyArrs/HolyArrs). You don't need Seerr, Jellyseerr, Sonarr or Radarr.

The plugin adds to the Jellyfin web app:

- **Search:** a "Request from HolyArrs" row under the normal results, with movies and shows mixed and the most popular first. Each title shows whether it's *In library*, *Requested*, or new.
- **Discover:** when the search box is empty, rows for **Trending now**, **Popular movies**, **Popular shows** and **Coming soon**.
- **More like this to request:** on every movie and show page, similar titles you don't have yet.
- **Title pages:** tap any poster for a full page about the movie or show, even when it isn't in Jellyfin yet: backdrop, description, genres, rating, runtime, cast, the trailer, where to watch it, links to IMDb and TMDB, more from the director or creator, and more like this. Request it from the same page:
  - **Season picker** for shows. Every season is marked *In library*, *Partly here* or *Requested*. Use *Select all missing*, or *Only new episodes from now on*.
  - **Quality:** Standard or 4K, the request qualities set up in HolyArrs.
  - **Advanced (admins only):** choose the HolyArrs **library folder** and **quality profile** (Pick rules), as Seerr's advanced request options do.
- **Scores from IMDb, Rotten Tomatoes, Metacritic, Letterboxd and Trakt** (optional, with a free [MDBList](https://mdblist.com) key): a row of score badges on every title page, each linking to that site, and IMDb and Rotten Tomatoes scores under posters.
- **Open:** titles already in your library open their Jellyfin page.
- **People:** tap anyone in the cast, or a director or creator, for everything they're in: movies and shows, newest first, with *In library* or *Requested* on each. Filter by movies or shows, or hide what you already have. Jellyfin's own person pages get a *Request from HolyArrs* row with their movies and shows that aren't in your library. Searching a name also shows matching people.
- **Collections:** a movie that's part of a series shows every part on its title page, with what you have, and a *Request all missing* button.
- **Browse by genre, streaming service, studio, network or theme:** tap a genre on a title page (or under *Browse by genre* on the empty search page), a service under *Where to watch*, a studio or network under the description, or a theme under *Themes*. Every list can be filtered: movies or shows, popular, top rated or newest, original language, decade and score, with *Show more* for the next page.
- **Watchlist:** *+ Watchlist* on a title page saves it to request later. For titles not out yet the button reads *Tell me when it's out*, and you get a notice on release (digital release for movies). Your watchlist is in the Requests tab and on the home page.
- **Home page rows:** *Coming to your library* (your requests with their progress) and *Your watchlist*, near the top of Jellyfin's home page.
- **Admin tools (admins only):** a *HolyArrs tools* button on Jellyfin movie and show pages, and a panel on title pages: the title's state, *Search now*, why the last search found nothing, every release found with HolyArrs's verdict and reasons, *Download this* (or *Download anyway* for one HolyArrs refused), and which seasons to keep up to date. In the Requests tab, admins can pause, resume or remove a download, or replace it with another release.
- **Request more seasons:** on a show's Jellyfin page, a button appears when seasons are missing. It opens the season picker.
- **Report a problem:** a flag button on movie, show, season and episode pages. Pick what's wrong (picture, sound, subtitles, won't play, something else) and add details if you like. The report goes to HolyArrs's Problem reports, noting who sent it from Jellyfin. The button only appears on titles HolyArrs manages.
- **Notices:** a message pops up in Jellyfin when your request is approved, turned down (with the admin's reason, if they gave one) or ready to watch, when a watchlist title comes out, or when a problem you reported is fixed. If you weren't using Jellyfin when it happened, you see it next time. Select a "ready" notice to open the title.
- **Notifications outside Jellyfin:** to Discord, ntfy or any webhook: requests approved, turned down (with the reason) or ready to watch, and watchlist titles out; for admins, requests waiting for approval and new problem reports. With ntfy, `{user}` in the topic address gives each person their own topic.
- **Request rules:** like Seerr's user permissions, set for everyone or per person on the settings page:
  - Who may request.
  - Who needs approval. Their requests wait in Jellyfin, and only go to HolyArrs once an admin approves them in the Requests tab. Admins get a reminder when requests are waiting.
  - Who may request 4K. The 4K choice is hidden for people who may not.
  - Weekly limits for movies and shows. The request window shows what's left, for example *2 of 3 movie requests left this week*.
  - Admins can always request, never wait for approval and have no limits.
- **Requests tab:** a **Requests** tab on the Home page, next to Home and Favorites:
  - **Downloading now:** live progress, speed and time left for each download in HolyArrs. It refreshes every 5 seconds while something downloads. Stalled and failed downloads say why.
  - **Finished in the last 2 days:** completed and failed downloads.
  - **Requests:** every request and where it is: *Waiting for approval*, *Approved · looking for a release*, *Downloading 42%*, *Ready to watch* or *Turned down*. Filter by status, and open a title in Jellyfin or pick more seasons.
  - **Problem reports:** admins see every report and can mark it fixed, with an optional reply to the person who reported it, or reopen it. Members see the reports they sent.
  - **Members** see what they requested through Jellyfin and can cancel a request that's still waiting. **Admins** can also see everyone's requests, approve or turn down waiting ones, and remove requests.
- **Calendar tab:** a **Calendar** tab next to Requests, with upcoming episodes and movie release dates (in cinemas, digital, on disc) for everything HolyArrs keeps:
  - Grouped by day, for the next 45 days. *Past 2 weeks* shows what aired recently, with *In library* or *Not here yet*.
  - Filter by shows or movies. Episodes with an exact air time show it in your own time zone.
  - Open an episode or movie in Jellyfin straight from the calendar.
  - Titles in libraries you can't open stay hidden, as in the rest of Jellyfin.
- **Download progress on posters:** while HolyArrs downloads a movie or episodes of a show that's already in Jellyfin, its poster shows a progress bar, and its page shows the progress and time left.
- **Manage in HolyArrs (admins only):** a link on movie and show pages that opens the title in HolyArrs.
- **Tabs:** Requests and Calendar are added through [Jellyfin Enhanced](https://github.com/n00bcodr/Jellyfin-Enhanced)'s tab support. Without Jellyfin Enhanced, buttons in the header open the same views.
- **If you use Jellyfin Enhanced:** turn off the features that read Sonarr, Radarr and Seerr, since this plugin replaces them with HolyArrs: *Downloads page*, *Calendar page*, **arr links*, **arr tags* and **arr poster progress*.
- **Every screen size:**
  - **TV layout and remotes:** arrow keys move between posters and inside the request window. OK selects. Back closes the window without leaving the page. Cards and text are larger for viewing from across the room.
  - **Phones:** the request window opens as a bottom sheet with the request button always in reach, and tap targets are larger.
  - **Keyboard:** Tab stays inside the request window, and Esc closes it.

The HolyArrs API key stays on the Jellyfin server. Browsers only talk to Jellyfin, using the signed-in user's own session.

## Requirements

- Jellyfin **12.x**.
- The [File Transformation](https://github.com/IAmParadox27/jellyfin-plugin-file-transformation) plugin, which adds the plugin's script to the Jellyfin web app.
- A HolyArrs server Jellyfin can reach, and a HolyArrs API key.

## Install

### From the plugin catalog (recommended)

1. In Jellyfin, go to **Dashboard → Plugins → Repositories → +** and add:
   ```
   https://raw.githubusercontent.com/strikerromanov/Holyarrs-Requests-Jelllyfin-Plugin/main/manifest.json
   ```
   If you don't have File Transformation yet, add its repository too:
   ```
   https://www.iamparadox.dev/jellyfin/plugins/manifest.json
   ```
2. In **Catalog**, install **File Transformation** and **HolyArrs Requests**, then restart Jellyfin.

### By hand

Download the zip from [Releases](https://github.com/strikerromanov/Holyarrs-Requests-Jelllyfin-Plugin/releases), unzip it into `<jellyfin config>/plugins/HolyArrs Requests_1.10.0.0/`, and restart Jellyfin.

## Set up

1. Go to **Dashboard → Plugins → HolyArrs Requests**.
2. Enter:
   - **HolyArrs address**, as the *Jellyfin server* reaches it. For example `http://holyarrs:6262` on a shared Docker network, or `http://192.168.1.10:6262`.
   - **HolyArrs API key**.
   - **Request rules** for everyone: may request, send straight away or wait for an admin's approval, allow 4K, and movie and show requests per week (0 = no limit).
   - **Rules for each person**, for anyone who needs different rules. Untick *Use the rules above* under their name.
   - **HolyArrs address in a browser** (optional), for the admins' *Manage in HolyArrs* link. Leave it blank if browsers use the same address as the server.
   - **Streaming country** (optional), for *Where to watch* and browsing by service. Blank uses Jellyfin's metadata country.
   - **MDBList API key** (optional), for IMDb, Rotten Tomatoes, Metacritic, Letterboxd and Trakt scores. Get a free key at mdblist.com under Preferences → API.
   - **Notifications** (optional): a Discord webhook, an ntfy topic (with `{user}` for one topic per person) and token, or any webhook address. *Save and send a test message* checks them.
   - **Calendar tab**, **home page rows**, **download progress on posters** and the **Manage in HolyArrs link** can each be turned off.
3. Save, then reload Jellyfin in your browser (Ctrl+Shift+R).

## How requests reach HolyArrs

| What you do | What the plugin calls in HolyArrs |
|---|---|
| Request a movie | `POST /api/v1/asks` with `kind: movie` |
| Request a show, some seasons, or only new episodes | `POST /api/v1/asks` with `seasons` or `future_only` |
| Pick Standard or 4K | adds `quality` to the ask |
| Admin picks a folder or quality profile | adds the title directly: `POST /api/v1/titles` or `POST /api/v1/shows`, then switches on the chosen seasons and starts a search |

Good to know:

- **Requests are made as the owner of the API key.** HolyArrs only lets an outside app act as a member when it has that member's password. In HolyArrs, requests therefore show under the key's owner. The plugin records which Jellyfin user asked in the Jellyfin log and in `requests.json` in the plugin's data folder. Problem reports are kept the same way in `reports.json` (and the note in HolyArrs says who sent it). `notices.json` remembers what each person has already been told. Requests waiting for an admin's approval are kept in `held.json` and sent to HolyArrs when approved. Watchlists are in `watchlist.json`, reasons for turned-down requests in `reasons.json`, and `notify-state.json` remembers what notifications were sent.
- **Studio, network, theme pages and filters use TMDB through Jellyfin's own TMDB connection** (no key to set up). Without it, genre and service pages still work, unfiltered.
- **Scores are saved in `ratings.json`** and reused for a week per movie or show (never per episode), so MDBList is only asked again after that. A page of posters is one batched lookup, so the free allowance of 1,000 lookups a day is plenty. If fewer than 25 are left, the plugin shows only saved scores until the allowance resets.
- **Notifications are sent by a scheduled task** (*HolyArrs Requests notifications*, every 2 minutes), so they arrive within a couple of minutes. The first run after setting them up sends nothing old. Give the API key to a HolyArrs user who may auto-approve, so approved requests download straight away.
- **Direct adds (Advanced) skip HolyArrs's Requests page**, the same way Seerr adds straight to Radarr or Sonarr.
- **Web app only.** The buttons are added to the Jellyfin web app. It works in browsers (desktop, phone, and Jellyfin's TV layout) and in apps that show the server's web app, such as the Android app. The LG webOS and Samsung Tizen apps also show the web app, so they should work, but they haven't been tested. Native apps such as Android TV, Roku, Swiftfin and Infuse don't run web plugins.
- Library folders whose name contains "not managed" are hidden from the Advanced folder list.

## API

Every endpoint needs a signed-in Jellyfin user, except `ClientScript`. `Activity`, `Cancel`, `Decide`, the `Held` actions, `Calendar`, `Problems`, `Fix` and `Reopen` also accept an admin API key.

| Endpoint | Use |
|---|---|
| `GET /HolyArrsRequests/Search?query=` | Movies and shows from HolyArrs, with library and request status |
| `GET /HolyArrsRequests/Discover?row=trending\|popular\|upcoming&kind=movie\|show` | One Discover row |
| `GET /HolyArrsRequests/Similar?itemId=` | Titles like a Jellyfin movie or show that aren't in Jellyfin |
| `GET /HolyArrsRequests/Show?tmdbId=` | A show's seasons and the status of each |
| `GET /HolyArrsRequests/Options?kind=` | Qualities; folders and quality profiles for admins |
| `POST /HolyArrsRequests/Ask` | `{kind, tmdbId, seasons?, futureOnly?, quality?, libraryFolderId?, pickRulesId?}` |
| `GET /HolyArrsRequests/MyRequests` | The signed-in user's recent requests made through the plugin |
| `GET /HolyArrsRequests/Activity?scope=mine\|all` | Downloads and requests for the Requests tab. `all` is for admins only |
| `POST /HolyArrsRequests/Requests/{id}/Cancel` | Cancel a request: members while it waits, admins any request not yet in the library |
| `POST /HolyArrsRequests/Requests/{id}/Decide?approve=true\|false&reason=` | Admins: approve or turn down a request waiting in HolyArrs, with an optional reason |
| `POST /HolyArrsRequests/Held/{id}/Decide?approve=true\|false&reason=` | Admins: approve (send to HolyArrs) or turn down a request waiting in Jellyfin, with an optional reason |
| `POST /HolyArrsRequests/Held/{id}/Cancel` | Cancel a request waiting in Jellyfin: members their own, admins any |
| `GET /HolyArrsRequests/Calendar?back=&ahead=` | Episodes and movie release dates, by default from 14 days back to 45 days ahead |
| `GET /HolyArrsRequests/Progress` | Active downloads by Jellyfin item, for the progress bars |
| `GET /HolyArrsRequests/Info` | Which extras are on, and (admins only) HolyArrs's browser address |
| `GET /HolyArrsRequests/CanReport?itemId=` | Whether HolyArrs manages a Jellyfin item, so it can take a report |
| `POST /HolyArrsRequests/Report` | `{itemId, kind, note?}`: report a problem with a movie, show, season or episode |
| `GET /HolyArrsRequests/Problems` | Problem reports: all for admins, your own for members |
| `POST /HolyArrsRequests/Problems/{id}/Fix?reply=` | Admins: mark a report fixed |
| `POST /HolyArrsRequests/Problems/{id}/Reopen` | Admins: open a report again |
| `GET /HolyArrsRequests/Title?kind=&tmdbId=` | A title page: details, cast, trailer, where to watch, IMDb id, similar titles |
| `GET /HolyArrsRequests/MoreFrom?kind=&tmdbId=` | More from the director (movies) or creator (shows) |
| `GET /HolyArrsRequests/Person?tmdbId=` | A person and all their movies and shows |
| `GET /HolyArrsRequests/People?query=` | People by name |
| `GET /HolyArrsRequests/Genres` | Genres to browse |
| `GET /HolyArrsRequests/Discover?row=genre&g=` or `row=services&services=` | Popular titles in a genre or on a streaming service |
| `GET /HolyArrsRequests/Admin/Title?kind=&tmdbId=` | Admins: a title's state, last search, releases and seasons |
| `POST /HolyArrsRequests/Admin/Title/{id}/Search` | Admins: search now |
| `POST /HolyArrsRequests/Admin/Release/{id}/Choose?force=` | Admins: download a found release |
| `POST /HolyArrsRequests/Admin/Title/{id}/Season/{n}?keep=` | Admins: keep a season up to date or stop |
| `POST /HolyArrsRequests/Admin/Download/{id}/pause\|resume\|remove\|replace` | Admins: control a download |
| `GET /HolyArrsRequests/Browse?kind=&genre=\|company=\|network=\|keyword=\|services=&language=&yearFrom=&yearTo=&minScore=&sort=&page=` | Movies or shows from TMDB, filtered |
| `GET /HolyArrsRequests/BrowseName?type=company\|network\|keyword&id=` | The name and logo of a studio, network or theme |
| `GET /HolyArrsRequests/Scores?items=movie:438631,show:1399` | Saved (or freshly looked up) scores for up to 60 titles |
| `GET /HolyArrsRequests/Watchlist` | My watchlist, with release dates |
| `POST /HolyArrsRequests/Watchlist` | Add a title (`{kind, tmdbId}`) |
| `DELETE /HolyArrsRequests/Watchlist?kind=&tmdbId=` | Remove a title |
| `POST /HolyArrsRequests/Notify/Test` | Admins: send a test notification |
| `GET /HolyArrsRequests/Notices` | What changed for you since you last looked (requests and reports) |

## Build

You need the .NET 10 SDK, or Docker:

```bash
docker run --rm -v "$PWD":/w -w /w/src mcr.microsoft.com/dotnet/sdk:10.0 dotnet build -c Release -o /w/artifacts/build
```

Copy `artifacts/build/Jellyfin.Plugin.HolyArrsRequests.dll` into a folder under `<jellyfin config>/plugins/`.

## Credits

- [HolyArrs](https://github.com/HolyArrs/HolyArrs) ([holyarrs.com](https://holyarrs.com)) does all the real work. This plugin only uses its public API (`/api/v1/openapi.json`). Questions about HolyArrs itself belong in the [HolyArrs Community](https://community.holyarrs.com).
- Shows for people pages, and IMDb ids, come from TMDB through Jellyfin's own TMDB connection. Trailers play from YouTube (youtube-nocookie.com). Scores come from [MDBList](https://mdblist.com).
- [File Transformation](https://github.com/IAmParadox27/jellyfin-plugin-file-transformation) by IAmParadox27 makes it possible to add the script to the Jellyfin web app.
- [Jellyfin](https://jellyfin.org).

Found a bug in this plugin? Open an issue here, not in the HolyArrs repository.

## License

MIT. See [LICENSE](LICENSE). This is a community plugin, not made by or affiliated with the Jellyfin or HolyArrs projects.
