namespace MassagePlatform.WebApi.Services;

/// <summary>
/// Payment slips attached to renewal requests, kept as files named by the request id under
/// <c>Storage:RenewalSlipsPath</c> (default <c>App_Data/renewal-slips</c> in the content root). One slip per
/// request: uploading again replaces it. The directory must survive deployments.
/// </summary>
public sealed class RenewalSlipStore(IConfiguration configuration, IHostEnvironment environment)
{
    public const long MaxBytes = 5 * 1024 * 1024;

    private static readonly (string ContentType, string Extension)[] Kinds =
    [
        ("image/jpeg", ".jpg"), ("image/png", ".png"), ("image/webp", ".webp"), ("application/pdf", ".pdf")
    ];

    private string Directory => configuration["Storage:RenewalSlipsPath"] is { Length: > 0 } configured
        ? configured
        : Path.Combine(environment.ContentRootPath, "App_Data", "renewal-slips");

    /// <summary>Saves the slip, replacing any earlier one; returns a Thai error instead when the file is refused.</summary>
    public async Task<string?> SaveAsync(Guid renewalId, IFormFile file, CancellationToken ct)
    {
        if (file.Length == 0) return "ไฟล์สลิปว่างเปล่า";
        if (file.Length > MaxBytes) return "ไฟล์สลิปต้องมีขนาดไม่เกิน 5 MB";

        var header = new byte[12];
        await using (var stream = file.OpenReadStream())
            _ = await stream.ReadAtLeastAsync(header, header.Length, throwOnEndOfStream: false, ct);
        var kind = Detect(header);
        if (kind is null) return "รองรับเฉพาะไฟล์รูป JPG, PNG, WebP หรือ PDF";

        System.IO.Directory.CreateDirectory(Directory);
        Delete(renewalId);
        var path = Path.Combine(Directory, renewalId.ToString("N") + kind.Value.Extension);
        await using (var target = File.Create(path))
        await using (var source = file.OpenReadStream())
            await source.CopyToAsync(target, ct);
        return null;
    }

    public (string Path, string ContentType)? Find(Guid renewalId)
    {
        foreach (var (contentType, extension) in Kinds)
        {
            var path = Path.Combine(Directory, renewalId.ToString("N") + extension);
            if (File.Exists(path)) return (path, contentType);
        }
        return null;
    }

    public bool Exists(Guid renewalId) => Find(renewalId) is not null;

    public void Delete(Guid renewalId)
    {
        foreach (var (_, extension) in Kinds)
        {
            var path = Path.Combine(Directory, renewalId.ToString("N") + extension);
            if (File.Exists(path)) File.Delete(path);
        }
    }

    /// <summary>Recognizes the file from its first bytes, not from the name or the type the browser claims.</summary>
    public static (string ContentType, string Extension)? Detect(ReadOnlySpan<byte> header)
    {
        if (header.Length >= 3 && header[0] == 0xFF && header[1] == 0xD8 && header[2] == 0xFF) return Kinds[0];
        if (header.Length >= 8 && header[..8].SequenceEqual(new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A }))
            return Kinds[1];
        if (header.Length >= 12 && header[..4].SequenceEqual("RIFF"u8) && header[8..12].SequenceEqual("WEBP"u8))
            return Kinds[2];
        if (header.Length >= 5 && header[..5].SequenceEqual("%PDF-"u8)) return Kinds[3];
        return null;
    }
}
