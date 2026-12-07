using Jellyfin.Plugin.HolyArrsRequests.Configuration;
using MediaBrowser.Common.Configuration;
using MediaBrowser.Common.Plugins;
using MediaBrowser.Model.Plugins;
using MediaBrowser.Model.Serialization;

namespace Jellyfin.Plugin.HolyArrsRequests;

/// <summary>Lets Jellyfin users request movies and shows straight from HolyArrs.</summary>
public class Plugin : BasePlugin<PluginConfiguration>, IHasWebPages
{
    public Plugin(IApplicationPaths applicationPaths, IXmlSerializer xmlSerializer)
        : base(applicationPaths, xmlSerializer)
    {
        Instance = this;
    }

    public static Plugin? Instance { get; private set; }

    public override string Name => "HolyArrs Requests";

    public override Guid Id => Guid.Parse("6f1b7c1e-3a52-4c1d-9b7e-4a1d2b0c7e11");

    public override string Description => "Request movies and shows from Jellyfin search, sent straight to HolyArrs.";

    public IEnumerable<PluginPageInfo> GetPages()
    {
        return new[]
        {
            new PluginPageInfo
            {
                Name = Name,
                EmbeddedResourcePath = GetType().Namespace + ".Web.config.html"
            }
        };
    }
}
