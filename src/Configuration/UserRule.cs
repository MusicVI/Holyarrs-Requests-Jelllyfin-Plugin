namespace Jellyfin.Plugin.HolyArrsRequests.Configuration;

/// <summary>One Jellyfin user's own request rules. Users without one follow the defaults.</summary>
public class UserRule
{
    /// <summary>Jellyfin user id, without dashes.</summary>
    public string UserId { get; set; } = string.Empty;

    /// <summary>May request at all.</summary>
    public bool CanRequest { get; set; } = true;

    /// <summary>Requests go to HolyArrs straight away; otherwise an admin approves them first.</summary>
    public bool AutoApprove { get; set; } = true;

    /// <summary>May pick a 4K quality.</summary>
    public bool Allow4K { get; set; } = true;

    /// <summary>Movie requests per 7 days. 0 means no limit.</summary>
    public int MovieLimit { get; set; }

    /// <summary>Show requests per 7 days. 0 means no limit.</summary>
    public int ShowLimit { get; set; }
}
