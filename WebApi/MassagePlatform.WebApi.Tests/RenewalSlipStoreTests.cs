using System.Text;
using MassagePlatform.WebApi.Services;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Xunit;

namespace MassagePlatform.WebApi.Tests;

public sealed class RenewalSlipStoreTests : IDisposable
{
    private readonly string directory = Path.Combine(Path.GetTempPath(), "slip-tests-" + Guid.NewGuid().ToString("N"));
    private readonly RenewalSlipStore store;

    public RenewalSlipStoreTests()
    {
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?> { ["Storage:RenewalSlipsPath"] = directory })
            .Build();
        store = new RenewalSlipStore(configuration, new FakeEnvironment());
    }

    public void Dispose()
    {
        if (Directory.Exists(directory)) Directory.Delete(directory, recursive: true);
    }

    [Theory]
    [InlineData(new byte[] { 0xFF, 0xD8, 0xFF, 0xE0 }, "image/jpeg")]
    [InlineData(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }, "image/png")]
    public void Recognizes_images_from_their_first_bytes(byte[] header, string contentType) =>
        Assert.Equal(contentType, RenewalSlipStore.Detect(header)?.ContentType);

    [Fact]
    public void Recognizes_webp_and_pdf_and_rejects_anything_else()
    {
        Assert.Equal("image/webp", RenewalSlipStore.Detect("RIFF\0\0\0\0WEBP"u8)?.ContentType);
        Assert.Equal("application/pdf", RenewalSlipStore.Detect("%PDF-1.7"u8)?.ContentType);
        Assert.Null(RenewalSlipStore.Detect("<html>slip"u8));
        Assert.Null(RenewalSlipStore.Detect([]));
    }

    [Fact]
    public async Task Saves_one_slip_per_request_and_replaces_it_on_upload()
    {
        var id = Guid.NewGuid();
        Assert.Null(await store.SaveAsync(id, File([0xFF, 0xD8, 0xFF, 0xE0, 1, 2, 3]), CancellationToken.None));
        Assert.Equal("image/jpeg", store.Find(id)?.ContentType);

        Assert.Null(await store.SaveAsync(id, File(Encoding.ASCII.GetBytes("%PDF-1.7 slip")), CancellationToken.None));
        Assert.Equal("application/pdf", store.Find(id)?.ContentType);
        Assert.Single(Directory.GetFiles(directory));

        store.Delete(id);
        Assert.False(store.Exists(id));
    }

    [Fact]
    public async Task Refuses_empty_oversized_and_unknown_files()
    {
        var id = Guid.NewGuid();
        Assert.NotNull(await store.SaveAsync(id, File([]), CancellationToken.None));
        Assert.NotNull(await store.SaveAsync(id, File(Encoding.ASCII.GetBytes("MZ executable")), CancellationToken.None));
        var huge = new byte[RenewalSlipStore.MaxBytes + 1];
        huge[0] = 0xFF; huge[1] = 0xD8; huge[2] = 0xFF;
        Assert.NotNull(await store.SaveAsync(id, File(huge), CancellationToken.None));
        Assert.False(store.Exists(id));
    }

    private static IFormFile File(byte[] content) =>
        new FormFile(new MemoryStream(content), 0, content.Length, "file", "slip");

    private sealed class FakeEnvironment : IHostEnvironment
    {
        public string EnvironmentName { get; set; } = "Testing";
        public string ApplicationName { get; set; } = "Tests";
        public string ContentRootPath { get; set; } = Path.GetTempPath();
        public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    }
}
