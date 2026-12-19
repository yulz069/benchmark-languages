// C#-Variante des AOT-Benchmarks: REST-API + Postgres (Native AOT).
// Abhängigkeiten: ASP.NET Core Minimal API, System.Text.Json (Source-Gen), Npgsql + Dapper.AOT,
// Microsoft.Extensions.Validation (DataAnnotations), HealthChecks.NpgSql, OpenTelemetry + Prometheus.
using System.ComponentModel.DataAnnotations;
using System.Text.Json.Serialization;
using Dapper;
using Npgsql;
using OpenTelemetry.Metrics;

[module: DapperAot]

var builder = WebApplication.CreateSlimBuilder(args);

builder.Logging.ClearProviders();
builder.Logging.AddJsonConsole();
builder.Logging.AddFilter("Microsoft.AspNetCore", LogLevel.Warning);

builder.Services.ConfigureHttpJsonOptions(o =>
    o.SerializerOptions.TypeInfoResolverChain.Insert(0, AppJsonContext.Default));

var connectionString = builder.Configuration.GetConnectionString("Default")
    ?? throw new InvalidOperationException("ConnectionStrings__Default fehlt");
builder.Services.AddSingleton(NpgsqlDataSource.Create(connectionString));

builder.Services.AddValidation();
builder.Services.AddHealthChecks().AddNpgSql();
builder.Services.AddOpenTelemetry().WithMetrics(m => m
    .AddAspNetCoreInstrumentation()
    .AddRuntimeInstrumentation()
    .AddPrometheusExporter());

var app = builder.Build();

app.MapHealthChecks("/health");
app.MapPrometheusScrapingEndpoint("/metrics");

const string Columns =
    "id AS Id, sku AS Sku, name AS Name, description AS Description, " +
    "price_cents AS PriceCents, quantity AS Quantity, created_at AS CreatedAt";

var items = app.MapGroup("/items");

items.MapGet("/{id:long}", async Task<IResult> (long id, NpgsqlDataSource db) =>
{
    await using var conn = await db.OpenConnectionAsync();
    var item = await conn.QuerySingleOrDefaultAsync<Item>(
        $"SELECT {Columns} FROM items WHERE id = @id", new { id });
    return item is null ? TypedResults.NotFound(new ErrorResponse("item not found")) : TypedResults.Ok(item);
});

items.MapGet("/", async Task<IResult> (NpgsqlDataSource db, int limit = 50, int offset = 0) =>
{
    if (limit is < 1 or > 500 || offset < 0)
        return TypedResults.BadRequest(new ErrorResponse("limit must be 1..500, offset >= 0"));

    await using var conn = await db.OpenConnectionAsync();
    var list = await conn.QueryAsync<Item>(
        $"SELECT {Columns} FROM items ORDER BY id LIMIT @limit OFFSET @offset", new { limit, offset });
    return TypedResults.Ok(list.AsList());
});

items.MapPost("/", async Task<IResult> (CreateItem input, NpgsqlDataSource db) =>
{
    await using var conn = await db.OpenConnectionAsync();
    try
    {
        var item = await conn.QuerySingleAsync<Item>(
            $"""
            INSERT INTO items (sku, name, description, price_cents, quantity)
            VALUES (@Sku, @Name, @Description, @PriceCents, @Quantity)
            RETURNING {Columns}
            """, input);
        return TypedResults.Created($"/items/{item.Id}", item);
    }
    catch (PostgresException e) when (e.SqlState == PostgresErrorCodes.UniqueViolation)
    {
        return TypedResults.Conflict(new ErrorResponse("sku already exists"));
    }
});

app.Run();

public sealed class Item
{
    public long Id { get; set; }
    public string Sku { get; set; } = "";
    public string Name { get; set; } = "";
    public string Description { get; set; } = "";
    public long PriceCents { get; set; }
    public int Quantity { get; set; }
    public DateTime CreatedAt { get; set; }
}

public sealed class CreateItem
{
    [Required, StringLength(32, MinimumLength = 3)]
    public string Sku { get; set; } = "";

    [Required, StringLength(100, MinimumLength = 1)]
    public string Name { get; set; } = "";

    [StringLength(1000)]
    public string Description { get; set; } = "";

    [Range(0, long.MaxValue)]
    public long PriceCents { get; set; }

    [Range(0, 1_000_000)]
    public int Quantity { get; set; }
}

public sealed record ErrorResponse(string Error);

[JsonSerializable(typeof(Item))]
[JsonSerializable(typeof(List<Item>))]
[JsonSerializable(typeof(CreateItem))]
[JsonSerializable(typeof(ErrorResponse))]
[JsonSerializable(typeof(HttpValidationProblemDetails))]
internal sealed partial class AppJsonContext : JsonSerializerContext;
