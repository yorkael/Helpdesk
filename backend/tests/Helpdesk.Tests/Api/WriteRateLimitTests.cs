using System.Net;
using Helpdesk.Domain.Entities;
using Helpdesk.Domain.Enums;
using Helpdesk.Tests.Persistence;
using static Helpdesk.Tests.Api.ProblemAssertions;

namespace Helpdesk.Tests.Api;

/// <summary>The per-user limit on the endpoints that change data, over HTTP against a real database.</summary>
[Collection(PostgreSqlCollection.Name)]
public class WriteRateLimitTests(PostgreSqlFixture fixture) : IAsyncLifetime
{
    private string _connectionString = null!;

    public async Task InitializeAsync() => _connectionString = await fixture.CreateMigratedDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    // Each request counts once it is authorized, whatever it answers, so the third one is rejected. Two tokens a minute
    // come back one every 30 seconds, which is what Retry-After must say, not the whole minute of the lease.
    [Theory]
    [InlineData("create a ticket")]
    [InlineData("assign a ticket")]
    [InlineData("change a status")]
    [InlineData("add a comment")]
    public async Task Writes_beyond_the_limit_get_429_problem_with_retry_after(string write)
    {
        await using var api = ApiScenario.Create(_connectionString, Limit(tokens: 2, perPeriod: 2, periodSeconds: 60));
        var client = await api.SaveUserAsync(UserRole.Client);
        var admin = await api.SaveUserAsync(UserRole.Admin);
        var agent = await api.SaveUserAsync(UserRole.Agent);
        var ticketId = await api.SaveTicketAsync(client);
        Func<Task<HttpResponseMessage>> send = write switch
        {
            "create a ticket" => () => api.CreateTicketAsync(client),
            "assign a ticket" => () => api.SendAsync(admin, HttpMethod.Put, $"/api/tickets/{ticketId}/assignee", new { assigneeId = agent.Id }),
            "change a status" => () => api.SendAsync(admin, HttpMethod.Put, $"/api/tickets/{ticketId}/status", new { status = "Closed" }),
            _ => () => api.SendAsync(client, HttpMethod.Post, $"/api/tickets/{ticketId}/comments", new { content = "Any news?", isInternal = false })
        };

        Assert.NotEqual(HttpStatusCode.TooManyRequests, (await send()).StatusCode);
        Assert.NotEqual(HttpStatusCode.TooManyRequests, (await send()).StatusCode);
        var rejected = await send();

        var problem = await AssertProblemAsync(rejected, HttpStatusCode.TooManyRequests);
        Assert.Equal("30", Assert.Single(rejected.Headers.GetValues("Retry-After")));
        Assert.Equal("Too many changes in a short time. Try again in 30 seconds.", problem.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task The_limit_is_per_user()
    {
        await using var api = ApiScenario.Create(_connectionString, Limit(tokens: 1, perPeriod: 1, periodSeconds: 60));
        var first = await api.SaveUserAsync(UserRole.Client);
        var second = await api.SaveUserAsync(UserRole.Client);
        Assert.Equal(HttpStatusCode.Created, (await api.CreateTicketAsync(first)).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await api.CreateTicketAsync(first)).StatusCode);

        var response = await api.CreateTicketAsync(second);

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }

    [Fact]
    public async Task Reads_are_not_limited()
    {
        await using var api = ApiScenario.Create(_connectionString, Limit(tokens: 1, perPeriod: 1, periodSeconds: 60));
        var client = await api.SaveUserAsync(UserRole.Client);
        Assert.Equal(HttpStatusCode.Created, (await api.CreateTicketAsync(client)).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await api.CreateTicketAsync(client)).StatusCode);

        for (var read = 0; read < 5; read++)
        {
            Assert.Equal(HttpStatusCode.OK, (await api.SendAsync(client, HttpMethod.Get, "/api/tickets")).StatusCode);
        }
    }

    [Fact]
    public async Task A_rejected_write_changes_nothing()
    {
        await using var api = ApiScenario.Create(_connectionString, Limit(tokens: 1, perPeriod: 1, periodSeconds: 60));
        var client = await api.SaveUserAsync(UserRole.Client);
        Assert.Equal(HttpStatusCode.Created, (await api.CreateTicketAsync(client)).StatusCode);

        Assert.Equal(HttpStatusCode.TooManyRequests, (await api.CreateTicketAsync(client)).StatusCode);

        Assert.Equal(1, await api.TicketCountAsync());
    }

    // The limiter runs after authorization: a 401 or a 403 is answered first and takes nothing from the quota.
    [Theory]
    [InlineData("anonymous")]
    [InlineData("forbidden")]
    public async Task Requests_refused_by_authentication_or_authorization_use_no_quota(string refusal)
    {
        await using var api = ApiScenario.Create(_connectionString, Limit(tokens: 1, perPeriod: 1, periodSeconds: 60));
        var client = await api.SaveUserAsync(UserRole.Client);
        var ticketId = await api.SaveTicketAsync(client);
        var (caller, expected) = refusal == "anonymous" ? ((User?)null, HttpStatusCode.Unauthorized) : (client, HttpStatusCode.Forbidden);

        for (var attempt = 0; attempt < 3; attempt++)
        {
            var refused = await api.SendAsync(caller, HttpMethod.Put, $"/api/tickets/{ticketId}/status", new { status = "Closed" });
            Assert.Equal(expected, refused.StatusCode);
        }

        // With only one token, a write by the client after its own 403s, or by anyone after the 401s, must still pass.
        Assert.Equal(HttpStatusCode.Created, (await api.CreateTicketAsync(client)).StatusCode);
    }

    // One token, refilled every second: rejected right after the first write, accepted again once a period has passed.
    [Fact]
    public async Task Writes_are_accepted_again_after_the_replenishment_period()
    {
        await using var api = ApiScenario.Create(_connectionString, Limit(tokens: 1, perPeriod: 1, periodSeconds: 1));
        var client = await api.SaveUserAsync(UserRole.Client);
        Assert.Equal(HttpStatusCode.Created, (await api.CreateTicketAsync(client)).StatusCode);
        Assert.Equal(HttpStatusCode.TooManyRequests, (await api.CreateTicketAsync(client)).StatusCode);

        await Task.Delay(TimeSpan.FromMilliseconds(1500));

        Assert.Equal(HttpStatusCode.Created, (await api.CreateTicketAsync(client)).StatusCode);
    }

    [Theory]
    [InlineData("TokenLimit")]
    [InlineData("TokensPerPeriod")]
    [InlineData("ReplenishmentPeriodSeconds")]
    public async Task Api_does_not_start_with_a_write_limit_below_one(string setting)
    {
        var settings = Limit(tokens: 5, perPeriod: 5, periodSeconds: 60);
        settings[$"RateLimiting:Writes:{setting}"] = "0";
        await using var factory = new HelpdeskApiFactory(_connectionString, settings);

        var exception = Assert.ThrowsAny<Exception>(() => factory.CreateClient());

        Assert.Contains(setting, exception.ToString());
    }

    private static Dictionary<string, string?> Limit(int tokens, int perPeriod, int periodSeconds) => new()
    {
        ["RateLimiting:Writes:TokenLimit"] = tokens.ToString(),
        ["RateLimiting:Writes:TokensPerPeriod"] = perPeriod.ToString(),
        ["RateLimiting:Writes:ReplenishmentPeriodSeconds"] = periodSeconds.ToString()
    };
}
