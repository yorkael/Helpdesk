using System.Net;
using System.Net.Http.Json;
using System.Text;
using Helpdesk.Api.Authentication;
using Helpdesk.Application.Abstractions;
using Helpdesk.Application.Authentication;
using Helpdesk.Domain.Entities;
using Helpdesk.Domain.Enums;
using Helpdesk.Tests.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using static Helpdesk.Tests.Api.ProblemAssertions;

namespace Helpdesk.Tests.Api;

/// <summary><c>Auth:PublicRegistrationEnabled</c>: what sign-up answers when it is off, and what it leaves alone.</summary>
[Collection(PostgreSqlCollection.Name)]
public class RegistrationSwitchTests(PostgreSqlFixture fixture) : IAsyncLifetime
{
    private const string Key = "Auth:PublicRegistrationEnabled";

    private string _connectionString = null!;

    public async Task InitializeAsync() => _connectionString = await fixture.CreateMigratedDatabaseAsync();

    public Task DisposeAsync() => Task.CompletedTask;

    // The filter runs before model binding, so even a body [ApiController] would reject with 400 gets the 404.
    [Theory]
    [InlineData("valid", """{"name": "Sam Client", "email": "sam@example.com", "password": "long enough"}""")]
    [InlineData("invalid values", """{"name": "", "email": "not an email", "password": "short"}""")]
    [InlineData("malformed json", """{"name": "Sam Client", "email": """)]
    public async Task Registration_turned_off_answers_404_whatever_the_body_and_creates_no_user(string kind, string body)
    {
        await using var factory = new HelpdeskApiFactory(_connectionString, new Dictionary<string, string?> { [Key] = "false" });
        using var client = factory.CreateClient();

        var response = await client.PostAsync("/api/auth/register", new StringContent(body, Encoding.UTF8, "application/json"));

        var problem = await AssertProblemAsync(response, HttpStatusCode.NotFound);
        Assert.Equal("Not Found", problem.GetProperty("title").GetString());
        await using var context = PostgreSqlFixture.CreateContext(_connectionString);
        Assert.False(await context.Users.AnyAsync(), $"A user was created for the {kind} body.");
    }

    // For comparison: with sign-up on, a malformed body is rejected by [ApiController] before the action.
    [Fact]
    public async Task Registration_turned_on_answers_400_to_a_malformed_body()
    {
        await using var factory = new HelpdeskApiFactory(_connectionString);
        using var client = factory.CreateClient();

        var response = await client.PostAsync(
            "/api/auth/register", new StringContent("""{"name": "Sam Client", "email": """, Encoding.UTF8, "application/json"));

        await AssertProblemAsync(response, HttpStatusCode.BadRequest);
    }

    // The tests' settings do not name the key, so this is the value from appsettings.json; the class agrees with it.
    [Fact]
    public async Task Registration_is_on_by_default()
    {
        await using var factory = new HelpdeskApiFactory(_connectionString);
        using var client = factory.CreateClient();

        var response = await client.PostAsJsonAsync(
            "/api/auth/register", new RegisterRequest("Sam Client", "sam@example.com", "long enough"));

        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        Assert.True(new PublicRegistrationOptions().PublicRegistrationEnabled);
    }

    // An empty value, as from an environment variable set to nothing, is not a boolean either.
    [Theory]
    [InlineData("maybe")]
    [InlineData("")]
    public async Task Api_does_not_start_with_a_registration_setting_that_is_not_a_boolean(string value)
    {
        await using var factory = new HelpdeskApiFactory(_connectionString, new Dictionary<string, string?> { [Key] = value });

        var exception = Assert.ThrowsAny<Exception>(() => factory.CreateClient());

        Assert.Contains("PublicRegistrationEnabled", exception.ToString());
    }

    [Fact]
    public async Task Sign_in_still_works_with_registration_turned_off()
    {
        await using var factory = new HelpdeskApiFactory(_connectionString, new Dictionary<string, string?> { [Key] = "false" });
        using var client = factory.CreateClient();
        var hasher = factory.Services.GetRequiredService<IPasswordHasher>();
        await using (var context = PostgreSqlFixture.CreateContext(_connectionString))
        {
            context.Users.Add(new User("Sam Client", "sam@example.com", hasher.Hash("long enough"), UserRole.Client));
            await context.SaveChangesAsync();
        }

        var response = await client.PostAsJsonAsync("/api/auth/login", new LoginRequest("sam@example.com", "long enough"));

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
    }
}
