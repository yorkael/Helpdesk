using System.Net;
using Helpdesk.Application.Abstractions;
using Helpdesk.Application.Categories;
using Helpdesk.Domain.Entities;
using Helpdesk.Domain.Enums;
using Helpdesk.Tests.Persistence;
using Microsoft.Extensions.DependencyInjection;

namespace Helpdesk.Tests.Api;

/// <summary>Every response under /api carries Cache-Control: no-store, whoever writes it; other paths are left alone.</summary>
[Collection(PostgreSqlCollection.Name)]
public class NoStoreTests(PostgreSqlFixture fixture) : IAsyncLifetime
{
    private string _connectionString = null!;

    public async Task InitializeAsync() => _connectionString = await fixture.CreateMigratedDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    [Theory]
    [InlineData(HttpStatusCode.OK)]
    [InlineData(HttpStatusCode.Created)]
    [InlineData(HttpStatusCode.BadRequest)]
    [InlineData(HttpStatusCode.Unauthorized)]
    [InlineData(HttpStatusCode.Forbidden)]
    [InlineData(HttpStatusCode.NotFound)]
    [InlineData(HttpStatusCode.Conflict)]
    [InlineData(HttpStatusCode.TooManyRequests)]
    [InlineData(HttpStatusCode.InternalServerError)]
    public async Task Api_responses_are_not_stored_whatever_their_status(HttpStatusCode status)
    {
        // One write per user, so only the 429 case reaches the limit; the 500 comes from a repository that throws.
        await using var api = ApiScenario.Create(
            _connectionString,
            new Dictionary<string, string?>
            {
                ["RateLimiting:Writes:TokenLimit"] = "1",
                ["RateLimiting:Writes:TokensPerPeriod"] = "1"
            },
            status == HttpStatusCode.InternalServerError
                ? services => services.AddScoped<ICategoryRepository, ThrowingCategoryRepository>()
                : null);
        var client = await api.SaveUserAsync(UserRole.Client);
        var admin = await api.SaveUserAsync(UserRole.Admin);

        var response = status switch
        {
            HttpStatusCode.OK or HttpStatusCode.InternalServerError => await api.SendAsync(client, HttpMethod.Get, "/api/categories"),
            HttpStatusCode.Created => await api.CreateTicketAsync(client),
            HttpStatusCode.BadRequest => await api.SendAsync(client, HttpMethod.Post, "/api/tickets", new { title = "" }),
            HttpStatusCode.Unauthorized => await api.SendAsync(null, HttpMethod.Get, "/api/tickets"),
            HttpStatusCode.Forbidden => await api.SendAsync(client, HttpMethod.Get, "/api/agents"),
            HttpStatusCode.NotFound => await api.SendAsync(client, HttpMethod.Get, $"/api/tickets/{Guid.NewGuid()}"),
            HttpStatusCode.Conflict => await api.SendAsync(
                admin, HttpMethod.Put, $"/api/tickets/{await api.SaveTicketAsync(client)}/status", new { status = "Resolved" }),
            _ => await TwoWritesAsync(api, client)
        };

        Assert.Equal(status, response.StatusCode);
        Assert.Equal("no-store", response.Headers.CacheControl?.ToString());
    }

    // The fallback authorization policy also covers paths with no endpoint, so this one answers 401.
    [Fact]
    public async Task Paths_outside_the_api_are_left_alone()
    {
        await using var api = ApiScenario.Create(_connectionString);

        var response = await api.SendAsync(null, HttpMethod.Get, "/not-the-api");

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Null(response.Headers.CacheControl);
    }

    private static async Task<HttpResponseMessage> TwoWritesAsync(ApiScenario api, User client)
    {
        Assert.Equal(HttpStatusCode.Created, (await api.CreateTicketAsync(client)).StatusCode);
        return await api.CreateTicketAsync(client);
    }

    private sealed class ThrowingCategoryRepository : ICategoryRepository
    {
        public Task<bool> ExistsAsync(Guid id, CancellationToken cancellationToken) =>
            throw new InvalidOperationException("Simulated failure.");

        public Task<IReadOnlyList<CategoryResponse>> ListAsync(CancellationToken cancellationToken) =>
            throw new InvalidOperationException("Simulated failure.");
    }
}
