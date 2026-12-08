using KukaMiddleware.Api.Kuka;
using Microsoft.Extensions.Options;

namespace KukaMiddleware.Api.Missions;

public record NodeOption(string Code, string Label);

// Map nodes for the New mission form, read from configuration only: KUKA FM has no API listing all map nodes
// (system-definition §8, §14 Decided "Nodes, MOVE, battery").
public static class NodeEndpoints
{
    public static void MapNodeEndpoints(this IEndpointRouteBuilder app) =>
        app.MapGet("/api/nodes", (IOptions<KukaFmOptions> options) => Results.Ok(List(options.Value)));

    public static IReadOnlyList<NodeOption> List(KukaFmOptions options) =>
        [.. options.NodeLabels.Select(label => new NodeOption(options.NodeCode(label), label))];
}
