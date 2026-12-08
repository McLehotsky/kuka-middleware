using KukaMiddleware.Api.Kuka;
using KukaMiddleware.Api.Missions;

namespace KukaMiddleware.Api.Tests.Missions;

public class NodeEndpointsTests
{
    [Fact]
    public void Nodes_are_listed_in_configuration_order_with_full_code_and_label()
    {
        var options = new KukaFmOptions { MapCode = "Labak", FloorNumber = "CHTN", NodeLabels = ["27", "11", "20"] };

        var nodes = NodeEndpoints.List(options);

        Assert.Equal(
            [new NodeOption("Labak-CHTN-27", "27"), new NodeOption("Labak-CHTN-11", "11"), new NodeOption("Labak-CHTN-20", "20")],
            nodes);
    }

    [Fact]
    public void No_configured_labels_list_no_nodes() =>
        Assert.Empty(NodeEndpoints.List(new KukaFmOptions { NodeLabels = [] }));
}
