using System.Diagnostics;
using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Helpdesk.Application.Abstractions;
using Helpdesk.Application.Authentication;
using Helpdesk.Domain.Entities;
using Helpdesk.Domain.Enums;
using Helpdesk.Infrastructure.Authentication;
using Helpdesk.Tests.Application;
using Helpdesk.Tests.Persistence;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using Xunit.Abstractions;
using static Helpdesk.Tests.Api.ProblemAssertions;

namespace Helpdesk.Tests.Api;

[Collection(PostgreSqlCollection.Name)]
public class AuthEndpointsTests(PostgreSqlFixture fixture, ITestOutputHelper output) : IAsyncLifetime
{
    private const string Password = "correct horse battery";

    private string _connectionString = null!;
    private HelpdeskApiFactory _factory = null!;
    private HttpClient _client = null!;

    public async Task InitializeAsync()
    {
        _connectionString = await fixture.CreateMigratedDatabaseAsync();
        _factory = new HelpdeskApiFactory(_connectionString);
        _client = _factory.CreateClient();
    }

    public async Task DisposeAsync()
    {
        _client.Dispose();
        await _factory.DisposeAsync();
    }

    [Fact]
    public async Task Registered_client_logs_in_and_the_access_token_identifies_them_with_their_role()
    {
        var registerResponse = await RegisterAsync("Ana Ruiz", " Ana@Example.com ", Password);
        Assert.Equal(HttpStatusCode.Created, registerResponse.StatusCode);
        var registered = await registerResponse.Content.ReadFromJsonAsync<UserResponse>();
        Assert.Equal("ana@example.com", registered!.Email);
        Assert.Equal("Client", registered.Role);

        var tokens = await LoginAsync("ana@example.com", Password);
        var me = await GetMeAsync(tokens.AccessToken);

        Assert.Equal(HttpStatusCode.OK, me.StatusCode);
        Assert.Equal(registered, await me.Content.ReadFromJsonAsync<UserResponse>());
    }

    [Fact]
    public async Task Refresh_rotates_the_tokens_and_reusing_a_used_one_ends_the_session()
    {
        await RegisterAsync("Ana Ruiz", "ana@example.com", Password);
        var login = await LoginAsync("ana@example.com", Password);

        var refreshed = await ReadTokensAsync(await RefreshAsync(login.RefreshToken));
        Assert.NotEqual(login.RefreshToken, refreshed.RefreshToken);
        Assert.Equal(HttpStatusCode.OK, (await GetMeAsync(refreshed.AccessToken)).StatusCode);
        var refreshedAgain = await ReadTokensAsync(await RefreshAsync(refreshed.RefreshToken));

        await AssertProblemAsync(await RefreshAsync(login.RefreshToken), HttpStatusCode.Unauthorized);
        await AssertProblemAsync(await RefreshAsync(refreshedAgain.RefreshToken), HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Retry_after_a_lost_refresh_response_keeps_this_session_and_the_others()
    {
        await RegisterAsync("Ana Ruiz", "ana@example.com", Password);
        var otherSession = await LoginAsync("ana@example.com", Password);
        var login = await LoginAsync("ana@example.com", Password);
        await RefreshAsync(login.RefreshToken);

        var retried = await ReadTokensAsync(await RefreshAsync(login.RefreshToken));

        Assert.Equal(HttpStatusCode.OK, (await GetMeAsync(retried.AccessToken)).StatusCode);
        await ReadTokensAsync(await RefreshAsync(retried.RefreshToken));
        await ReadTokensAsync(await RefreshAsync(otherSession.RefreshToken));
    }

    // A clock of whole seconds, so the rotation time read back from PostgreSQL, which keeps microseconds, compares
    // exactly (#26). 120 seconds is the grace period in TestConfiguration.
    [Theory]
    [InlineData(119, true)]
    [InlineData(120, false)]
    public async Task Retry_is_accepted_only_within_the_grace_period(int secondsAfterRotation, bool accepted)
    {
        var time = new FixedTimeProvider(DateTimeOffset.FromUnixTimeSeconds(DateTimeOffset.UtcNow.ToUnixTimeSeconds()));
        await using var factory = new HelpdeskApiFactory(
            _connectionString,
            configureServices: services => services.AddSingleton<TimeProvider>(time));
        using var client = factory.CreateClient();
        await RegisterAsync("Ana Ruiz", "ana@example.com", Password, client);
        var otherSession = await LoginAsync("ana@example.com", Password, client);
        var login = await LoginAsync("ana@example.com", Password, client);
        await ReadTokensAsync(await RefreshAsync(login.RefreshToken, client));
        time.Now = time.Now.AddSeconds(secondsAfterRotation);

        var retry = await RefreshAsync(login.RefreshToken, client);
        var otherSessionRefresh = await RefreshAsync(otherSession.RefreshToken, client);

        if (accepted)
        {
            await ReadTokensAsync(retry);
            await ReadTokensAsync(otherSessionRefresh);
        }
        else
        {
            await AssertProblemAsync(retry, HttpStatusCode.Unauthorized);
            await AssertProblemAsync(otherSessionRefresh, HttpStatusCode.Unauthorized);
        }
    }

    // Measured in #43 before the grace period: from 5 ms apart, the second request revoked every session. Each pair
    // now ends in one of two ways: the second loses the race to the database (401), or it arrives after the rotation
    // and replaces the unused successor (200). Either way exactly one successor stays active and no session of the
    // user is revoked, including those of the earlier attempts. The delays are spun, not slept, and the measured gap
    // between the two sends is written to the test output.
    [Theory]
    [InlineData(0)]
    [InlineData(5)]
    [InlineData(20)]
    [InlineData(100)]
    public async Task Two_refreshes_with_the_same_token_never_revoke_the_users_sessions(int delayMilliseconds)
    {
        const int Attempts = 10;
        var delay = TimeSpan.FromMilliseconds(delayMilliseconds);
        var issuer = _factory.Services.GetRequiredService<IRefreshTokenIssuer>();
        var otherSessionHashes = new List<string>();
        var outcomes = new List<string>();
        await RegisterAsync("Ana Ruiz", "ana@example.com", Password);

        for (var attempt = 1; attempt <= Attempts; attempt++)
        {
            otherSessionHashes.Add(issuer.Hash((await LoginAsync("ana@example.com", Password)).RefreshToken));
            var login = await LoginAsync("ana@example.com", Password);

            var firstSentAt = Stopwatch.GetTimestamp();
            var first = RefreshAsync(login.RefreshToken);
            while (Stopwatch.GetElapsedTime(firstSentAt) < delay)
            {
                Thread.SpinWait(20);
            }

            var gap = Stopwatch.GetElapsedTime(firstSentAt);
            var second = RefreshAsync(login.RefreshToken);
            var responses = await Task.WhenAll(first, second);

            Assert.All(responses, response =>
                Assert.Contains(response.StatusCode, new[] { HttpStatusCode.OK, HttpStatusCode.Unauthorized }));
            var issuedHashes = new List<string>();
            foreach (var response in responses.Where(response => response.StatusCode == HttpStatusCode.OK))
            {
                issuedHashes.Add(issuer.Hash((await ReadTokensAsync(response)).RefreshToken));
            }

            await using var context = PostgreSqlFixture.CreateContext(_connectionString);
            var activeHashes = await context.RefreshTokens
                .Where(token => token.RevokedAt == null)
                .Select(token => token.TokenHash)
                .ToListAsync();
            Assert.Single(issuedHashes, activeHashes.Contains);
            Assert.All(otherSessionHashes, hash => Assert.Contains(hash, activeHashes));
            Assert.Equal(2 * attempt, activeHashes.Count);

            var outcome = string.Join(" + ", responses.Select(response => (int)response.StatusCode).Order());
            outcomes.Add(outcome);
            output.WriteLine($"{delayMilliseconds} ms, attempt {attempt}: gap {gap.TotalMilliseconds:F2} ms, {outcome}");
        }

        foreach (var group in outcomes.GroupBy(outcome => outcome))
        {
            output.WriteLine($"{delayMilliseconds} ms: {group.Key} in {group.Count()} of {Attempts}");
        }
    }

    [Fact]
    public async Task Logout_returns_204_and_the_refresh_token_stops_working()
    {
        await RegisterAsync("Ana Ruiz", "ana@example.com", Password);
        var login = await LoginAsync("ana@example.com", Password);

        var logout = await _client.PostAsJsonAsync("/api/auth/logout", new RefreshTokenRequest(login.RefreshToken));

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        await AssertProblemAsync(await RefreshAsync(login.RefreshToken), HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Logout_returns_204_for_an_unknown_or_already_revoked_token()
    {
        await RegisterAsync("Ana Ruiz", "ana@example.com", Password);
        var login = await LoginAsync("ana@example.com", Password);
        await _client.PostAsJsonAsync("/api/auth/logout", new RefreshTokenRequest(login.RefreshToken));

        var again = await _client.PostAsJsonAsync("/api/auth/logout", new RefreshTokenRequest(login.RefreshToken));
        var unknown = await _client.PostAsJsonAsync("/api/auth/logout", new RefreshTokenRequest("never-issued"));

        Assert.Equal(HttpStatusCode.NoContent, again.StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, unknown.StatusCode);
    }

    [Fact]
    public async Task Logout_works_with_an_expired_access_token_because_its_credential_is_the_refresh_token()
    {
        await RegisterAsync("Ana Ruiz", "ana@example.com", Password);
        var login = await LoginAsync("ana@example.com", Password);
        var expiredAccessToken = _factory.Services.GetRequiredService<IAccessTokenIssuer>()
            .Issue(new User("Ana Ruiz", "ana@example.com", "hash", UserRole.Client), DateTimeOffset.UtcNow.AddMinutes(-16))
            .Value;
        await AssertProblemAsync(await GetMeAsync(expiredAccessToken), HttpStatusCode.Unauthorized);

        var request = new HttpRequestMessage(HttpMethod.Post, "/api/auth/logout")
        {
            Content = JsonContent.Create(new RefreshTokenRequest(login.RefreshToken))
        };
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", expiredAccessToken);
        var logout = await _client.SendAsync(request);

        Assert.Equal(HttpStatusCode.NoContent, logout.StatusCode);
        await AssertProblemAsync(await RefreshAsync(login.RefreshToken), HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Logout_without_a_token_is_a_validation_error()
    {
        var response = await _client.PostAsJsonAsync("/api/auth/logout", new { });

        var problem = await AssertProblemAsync(response, HttpStatusCode.BadRequest);
        Assert.True(problem.GetProperty("errors").TryGetProperty("refreshToken", out _));
    }

    [Fact]
    public async Task Refresh_without_a_token_is_a_validation_error()
    {
        var response = await _client.PostAsJsonAsync("/api/auth/refresh", new { });

        var problem = await AssertProblemAsync(response, HttpStatusCode.BadRequest);
        Assert.True(problem.GetProperty("errors").TryGetProperty("refreshToken", out _));
    }

    [Fact]
    public async Task Unknown_email_and_wrong_password_return_the_same_401_problem()
    {
        await RegisterAsync("Ana Ruiz", "ana@example.com", Password);

        var unknownEmail = await AssertProblemAsync(
            await PostLoginAsync("nobody@example.com", Password), HttpStatusCode.Unauthorized);
        var wrongPassword = await AssertProblemAsync(
            await PostLoginAsync("ana@example.com", "wrong password"), HttpStatusCode.Unauthorized);

        AssertSameProblem(unknownEmail, wrongPassword);
        Assert.Equal("Invalid email or password.", wrongPassword.GetProperty("detail").GetString());
    }

    [Fact]
    public async Task Inactive_user_cannot_log_in_or_refresh()
    {
        await RegisterAsync("Ana Ruiz", "ana@example.com", Password);
        var login = await LoginAsync("ana@example.com", Password);
        await using (var context = PostgreSqlFixture.CreateContext(_connectionString))
        {
            await context.Database.ExecuteSqlAsync($"UPDATE users SET is_active = false WHERE email = 'ana@example.com'");
        }

        var inactiveLogin = await AssertProblemAsync(
            await PostLoginAsync("ana@example.com", Password), HttpStatusCode.Unauthorized);
        var wrongPassword = await AssertProblemAsync(
            await PostLoginAsync("ana@example.com", "wrong password"), HttpStatusCode.Unauthorized);

        AssertSameProblem(inactiveLogin, wrongPassword);
        await AssertProblemAsync(await RefreshAsync(login.RefreshToken), HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Invalid_registration_returns_a_validation_problem_from_fluentvalidation()
    {
        var response = await RegisterAsync("Ana Ruiz", "not-an-email", "short");

        var errors = (await AssertProblemAsync(response, HttpStatusCode.BadRequest)).GetProperty("errors");
        Assert.True(errors.TryGetProperty("email", out _));
        Assert.True(errors.TryGetProperty("password", out _));
        Assert.False(errors.TryGetProperty("name", out _));
    }

    [Fact]
    public async Task Missing_fields_are_reported_once_each_by_fluentvalidation()
    {
        var response = await _client.PostAsJsonAsync("/api/auth/register", new { });

        var errors = (await AssertProblemAsync(response, HttpStatusCode.BadRequest)).GetProperty("errors");
        Assert.Equal(["email", "name", "password"], errors.EnumerateObject().Select(error => error.Name).Order());
    }

    [Fact]
    public async Task Malformed_json_returns_a_400_problem()
    {
        var response = await _client.PostAsync(
            "/api/auth/login",
            new StringContent("{ not json", Encoding.UTF8, "application/json"));

        await AssertProblemAsync(response, HttpStatusCode.BadRequest);
    }

    [Fact]
    public async Task Wrongly_typed_json_returns_a_400_problem_without_internal_type_names()
    {
        var response = await _client.PostAsJsonAsync("/api/auth/login", new { email = 123, password = Password });

        var problem = await AssertProblemAsync(response, HttpStatusCode.BadRequest);
        var error = Assert.Single(problem.GetProperty("errors").EnumerateObject());
        Assert.Equal("$.email", error.Name);
        Assert.Equal("The input was not valid.", Assert.Single(error.Value.EnumerateArray()).GetString());
        Assert.DoesNotContain("Helpdesk", problem.GetRawText());
    }

    [Fact]
    public async Task Registering_an_existing_email_returns_a_409_problem()
    {
        await RegisterAsync("Ana Ruiz", "ana@example.com", Password);

        var response = await RegisterAsync("Ana Again", "ANA@example.com", Password);

        await AssertProblemAsync(response, HttpStatusCode.Conflict);
    }

    [Fact]
    public async Task Me_without_a_token_is_rejected_by_the_fallback_policy()
    {
        var response = await _client.GetAsync("/api/auth/me");

        await AssertProblemAsync(response, HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Token_signed_with_another_key_is_rejected()
    {
        var forged = CreateToken(new SigningCredentials(
            new SymmetricSecurityKey(RandomNumberGenerator.GetBytes(32)), SecurityAlgorithms.HmacSha256));

        await AssertProblemAsync(await GetMeAsync(forged), HttpStatusCode.Unauthorized);
    }

    [Fact]
    public async Task Unsigned_token_is_rejected()
    {
        var unsigned = CreateToken(signingCredentials: null);

        await AssertProblemAsync(await GetMeAsync(unsigned), HttpStatusCode.Unauthorized);
    }

    // Signed with the API's own key, so the issuer or the audience is the only reason left to reject it.
    // The foreign values are literals: derived from the settings, a change there would move them too.
    [Theory]
    [InlineData(null, null, HttpStatusCode.OK)]
    [InlineData("untrusted-issuer", null, HttpStatusCode.Unauthorized)]
    [InlineData(null, "untrusted-audience", HttpStatusCode.Unauthorized)]
    public async Task Validly_signed_token_is_accepted_only_for_this_issuer_and_audience(
        string? issuer,
        string? audience,
        HttpStatusCode expected)
    {
        var options = _factory.Services.GetRequiredService<JwtOptions>();
        var token = CreateToken(new SigningCredentials(options.SigningKey, JwtOptions.SigningAlgorithm), issuer, audience);

        var response = await GetMeAsync(token);

        if (expected == HttpStatusCode.OK)
        {
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }
        else
        {
            await AssertProblemAsync(response, expected);
        }
    }

    // 40 seconds: past the API's 30-second clock skew, so a wider skew would let it through.
    [Fact]
    public async Task Token_expired_beyond_the_clock_skew_is_rejected()
    {
        var options = _factory.Services.GetRequiredService<JwtOptions>();
        var expired = CreateToken(
            new SigningCredentials(options.SigningKey, JwtOptions.SigningAlgorithm),
            expires: DateTime.UtcNow.AddSeconds(-40));

        await AssertProblemAsync(await GetMeAsync(expired), HttpStatusCode.Unauthorized);
    }

    private Task<HttpResponseMessage> RegisterAsync(string name, string email, string password, HttpClient? client = null) =>
        (client ?? _client).PostAsJsonAsync("/api/auth/register", new RegisterRequest(name, email, password));

    private Task<HttpResponseMessage> PostLoginAsync(string email, string password, HttpClient? client = null) =>
        (client ?? _client).PostAsJsonAsync("/api/auth/login", new LoginRequest(email, password));

    private async Task<AuthTokensResponse> LoginAsync(string email, string password, HttpClient? client = null) =>
        await ReadTokensAsync(await PostLoginAsync(email, password, client));

    private Task<HttpResponseMessage> RefreshAsync(string refreshToken, HttpClient? client = null) =>
        (client ?? _client).PostAsJsonAsync("/api/auth/refresh", new RefreshTokenRequest(refreshToken));

    private static async Task<AuthTokensResponse> ReadTokensAsync(HttpResponseMessage response)
    {
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<AuthTokensResponse>())!;
    }

    private Task<HttpResponseMessage> GetMeAsync(string accessToken)
    {
        var request = new HttpRequestMessage(HttpMethod.Get, "/api/auth/me");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        return _client.SendAsync(request);
    }

    /// <summary>
    /// A token with valid claims, and the API's issuer and audience and a valid lifetime unless others are given;
    /// each test varies only the part it checks.
    /// </summary>
    private string CreateToken(
        SigningCredentials? signingCredentials,
        string? issuer = null,
        string? audience = null,
        DateTime? expires = null)
    {
        var options = _factory.Services.GetRequiredService<JwtOptions>();
        var expiresAt = expires ?? DateTime.UtcNow.AddMinutes(5);

        // Issued a full lifetime earlier: left to the defaults, nbf would be now, after an expiry in the past,
        // and the token would be rejected for that instead of for having expired.
        var issuedAt = expiresAt - options.AccessTokenLifetime;
        return new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor
        {
            Issuer = issuer ?? options.Issuer,
            Audience = audience ?? options.Audience,
            IssuedAt = issuedAt,
            NotBefore = issuedAt,
            Expires = expiresAt,
            SigningCredentials = signingCredentials,
            Claims = new Dictionary<string, object>
            {
                [AccessTokenClaimTypes.Subject] = Guid.NewGuid().ToString(),
                [AccessTokenClaimTypes.Email] = "intruder@example.com",
                [AccessTokenClaimTypes.Name] = "Intruder",
                [AccessTokenClaimTypes.Role] = "Admin"
            }
        });
    }

    // traceId differs per request by design; every other member must match.
    private static void AssertSameProblem(JsonElement expected, JsonElement actual)
    {
        static Dictionary<string, string> WithoutTraceId(JsonElement problem) => problem.EnumerateObject()
            .Where(member => member.Name != "traceId")
            .ToDictionary(member => member.Name, member => member.Value.GetRawText());

        Assert.Equal(WithoutTraceId(expected), WithoutTraceId(actual));
    }
}
