using MediaBrowser.Model.Plugins;

namespace Jellyfin.Plugin.HolyArrsRequests.Configuration;

public class PluginConfiguration : BasePluginConfiguration
{
    /// <summary>HolyArrs address as Jellyfin's server reaches it, for example http://holyarrs:6262 or http://192.168.1.10:6262.</summary>
    public string HolyArrsUrl { get; set; } = string.Empty;

    /// <summary>HolyArrs API key. Kept server-side; never sent to browsers.</summary>
    public string ApiKey { get; set; } = string.Empty;

    /// <summary>Whether non-admin users may request. Admins always may.</summary>
    public bool AllowAllUsers { get; set; } = true;
}
