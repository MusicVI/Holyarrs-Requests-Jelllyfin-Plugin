using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.HolyArrsRequests.Configuration;

public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>HolyArrs address as Jellyfin's server reaches it, e.g. http://192.168.1.99:6262.</summary>
    public string HolyArrsUrl { get; set; } = "http://192.168.1.99:6262";

    /// <summary>HolyArrs address as people's browsers reach it, for the admin link. Blank: same as HolyArrsUrl.</summary>
    public string HolyArrsWebUrl { get; set; } = string.Empty;

    /// <summary>HolyArrs API key. Kept server-side; never sent to browsers.</summary>
    public string ApiKey { get; set; } = string.Empty;

    /// <summary>Whether non-admin users may request. Admins always may.</summary>
    public bool AllowAllUsers { get; set; } = true;

    /// <summary>Show the Calendar tab.</summary>
    public bool ShowCalendar { get; set; } = true;

    /// <summary>Show download progress on Jellyfin posters and title pages.</summary>
    public bool ShowPosterProgress { get; set; } = true;

    /// <summary>Show admins a "Manage in HolyArrs" link on movie and show pages.</summary>
    public bool ShowAdminLink { get; set; } = true;
}
