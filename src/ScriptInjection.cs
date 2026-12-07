using System.Reflection;
using System.Runtime.Loader;
using System.Text.Json.Serialization;
using MediaBrowser.Model.Tasks;
using Microsoft.Extensions.Logging;
using Newtonsoft.Json.Linq;

namespace Jellyfin.Plugin.HolyArrsRequests;

/// <summary>Body File Transformation hands to the callback.</summary>
public class PatchRequestPayload
{
    [JsonPropertyName("contents")]
    public string? Contents { get; set; }
}

/// <summary>Adds the client script tag to Jellyfin's index.html.</summary>
public static class IndexHtmlPatcher
{
    private const string Tag = "<script plugin=\"HolyArrsRequests\" defer src=\"../HolyArrsRequests/ClientScript\"></script>";

    public static string Patch(PatchRequestPayload payload)
    {
        var html = payload.Contents ?? string.Empty;
        // Only touch the real page; never a script file whose name merely looks like index.html.
        if (html.IndexOf("</body>", StringComparison.OrdinalIgnoreCase) < 0 || html.Contains("HolyArrsRequests/ClientScript", StringComparison.Ordinal))
        {
            return html;
        }

        var i = html.LastIndexOf("</body>", StringComparison.OrdinalIgnoreCase);
        return html.Insert(i, Tag);
    }
}

/// <summary>Registers the index.html patch with File Transformation when the server starts.</summary>
public class RegisterScriptTask : IScheduledTask
{
    private readonly ILogger<RegisterScriptTask> _logger;

    public RegisterScriptTask(ILogger<RegisterScriptTask> logger)
    {
        _logger = logger;
    }

    public string Name => "HolyArrs Requests startup";

    public string Key => "HolyArrsRequestsStartup";

    public string Description => "Adds the HolyArrs request button to Jellyfin's web page.";

    public string Category => "HolyArrs Requests";

    public Task ExecuteAsync(IProgress<double> progress, CancellationToken cancellationToken)
    {
        var ft = AssemblyLoadContext.All
            .SelectMany(c => c.Assemblies)
            .FirstOrDefault(a => a.FullName?.Contains(".FileTransformation", StringComparison.Ordinal) ?? false);
        if (ft is null)
        {
            _logger.LogError("HolyArrs Requests needs the File Transformation plugin, which is not loaded");
            return Task.CompletedTask;
        }

        var iface = ft.GetType("Jellyfin.Plugin.FileTransformation.PluginInterface");
        var register = iface?.GetMethod("RegisterTransformation");
        if (register is null)
        {
            _logger.LogError("File Transformation's RegisterTransformation was not found");
            return Task.CompletedTask;
        }

        var payload = new JObject
        {
            { "id", "6f1b7c1e-3a52-4c1d-9b7e-4a1d2b0c7e12" },
            { "fileNamePattern", "index.html" },
            { "callbackAssembly", typeof(IndexHtmlPatcher).Assembly.FullName },
            { "callbackClass", typeof(IndexHtmlPatcher).FullName },
            { "callbackMethod", nameof(IndexHtmlPatcher.Patch) }
        };
        register.Invoke(null, new object?[] { payload });
        _logger.LogInformation("HolyArrs Requests script registered with File Transformation");
        return Task.CompletedTask;
    }

    public IEnumerable<TaskTriggerInfo> GetDefaultTriggers()
    {
        yield return new TaskTriggerInfo { Type = TaskTriggerInfoType.StartupTrigger };
    }
}
