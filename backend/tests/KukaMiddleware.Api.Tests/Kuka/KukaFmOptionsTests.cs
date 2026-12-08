using KukaMiddleware.Api.Kuka;

namespace KukaMiddleware.Api.Tests.Kuka;

// Node configuration rules (system-definition §11); an invalid configuration fails at startup.
public class KukaFmOptionsTests
{
    private static readonly KukaFmOptions Valid = new()
    {
        BaseUrl = "https://kukafm.test",
        OrgId = "UNIVERSAL",
        MapCode = "Labak",
        FloorNumber = "CHTN",
        NodeLabels = ["11", "27"],
    };

    [Fact]
    public void Node_labels_with_map_and_floor_are_valid() => Assert.True(Valid.IsValid());

    [Fact]
    public void Empty_node_labels_are_valid_without_map_and_floor() =>
        Assert.True((Valid with { NodeLabels = [], MapCode = "", FloorNumber = "" }).IsValid());

    [Theory]
    [InlineData("")]
    [InlineData(" ")]
    public void Node_labels_need_a_map_code(string mapCode) =>
        Assert.False((Valid with { MapCode = mapCode }).IsValid());

    [Theory]
    [InlineData("")]
    [InlineData(" ")]
    public void Node_labels_need_a_floor_number(string floorNumber) =>
        Assert.False((Valid with { FloorNumber = floorNumber }).IsValid());

    [Theory]
    [InlineData("")]
    [InlineData("  ")]
    public void Blank_node_label_is_invalid(string label) =>
        Assert.False((Valid with { NodeLabels = ["11", label] }).IsValid());

    [Fact]
    public void Duplicate_node_label_is_invalid() =>
        Assert.False((Valid with { NodeLabels = ["11", "27", "11"] }).IsValid());

    // "Labak-CHTN-" is 11 characters, so a 53-character label builds a 64-character code.
    [Fact]
    public void Node_code_of_64_characters_is_valid() =>
        Assert.True((Valid with { NodeLabels = [new string('9', 53)] }).IsValid());

    [Fact]
    public void Node_code_of_65_characters_is_invalid() =>
        Assert.False((Valid with { NodeLabels = [new string('9', 54)] }).IsValid());

    [Fact]
    public void Node_code_is_map_floor_and_label() => Assert.Equal("Labak-CHTN-27", Valid.NodeCode("27"));

    [Fact]
    public void Defaults_are_the_lab_map_and_floor()
    {
        var options = new KukaFmOptions();

        Assert.Equal("Labak", options.MapCode);
        Assert.Equal("CHTN", options.FloorNumber);
        Assert.Empty(options.NodeLabels);
    }
}
